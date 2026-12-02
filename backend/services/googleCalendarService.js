const axios = require('axios');
const crypto = require('crypto');
const Setting = require('../models/Setting');
const User = require('../models/User');
const Client = require('../models/Client');
const Lead = require('../models/Lead');
const GoogleCalendarConnection = require('../models/GoogleCalendarConnection');
const GoogleCalendarEventLink = require('../models/GoogleCalendarEventLink');
const sendEmail = require('../utils/sendEmail');
const { encryptSecret, decryptSecret } = require('../utils/securityHelpers');
const { notifyUsersRealtime, emitCalendarRefresh } = require('../utils/realtimeNotifier');

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_ENDPOINT = 'https://www.googleapis.com/oauth2/v2/userinfo';
const GOOGLE_CALENDAR_API = 'https://www.googleapis.com/calendar/v3';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const normalizeEmails = (input) => {
    const arr = Array.isArray(input)
        ? input
        : typeof input === 'string'
        ? input.split(/[\s,;]+/)
        : [];
    return Array.from(
        new Set(
            arr
                .map((e) => String(e || '').trim().toLowerCase())
                .filter((e) => EMAIL_RE.test(e))
        )
    );
};

const escapeHtml = (str) =>
    String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

const escapeIcsText = (str) =>
    String(str || '')
        .replace(/\\/g, '\\\\')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
        .replace(/\r?\n/g, '\\n');

const toIcsUtcDate = (dateInput) => {
    const d = new Date(dateInput);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
};

function getBackendBaseUrl(req) {
    if (process.env.BACKEND_URL) {
        return String(process.env.BACKEND_URL).replace(/\/$/, '');
    }
    if (req) {
        const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
        const host = req.headers['x-forwarded-host'] || req.get('host');
        if (host) return `${proto}://${host}`.replace(/\/$/, '');
    }
    return `http://localhost:${process.env.PORT || 5000}`;
}

function getFrontendBaseUrl(req) {
    if (process.env.FRONTEND_URL) {
        return String(process.env.FRONTEND_URL).replace(/\/$/, '');
    }
    const origin = req?.headers?.origin || req?.headers?.referer;
    if (origin) {
        try {
            return new URL(origin).origin;
        } catch {
            // fallback below
        }
    }
    return 'http://localhost:5173';
}

async function getGoogleOAuthConfig(req = null) {
    const settings = await Setting.findOne({ type: 'general' }).lean().catch(() => null);
    const gc = settings?.googleCalendar || {};

    const clientId = String(process.env.GOOGLE_CLIENT_ID || gc.clientId || '').trim();
    const rawStoredSecret = gc.clientSecret ? decryptSecret(gc.clientSecret) : '';
    const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || rawStoredSecret || '').trim();
    const redirectUri = String(
        process.env.GOOGLE_REDIRECT_URI ||
            gc.redirectUri ||
            `${getBackendBaseUrl(req)}/api/google-calendar/callback`
    ).trim();

    return {
        clientId,
        clientSecret,
        redirectUri,
        configured: Boolean(clientId && clientSecret),
        settings,
        gc
    };
}

function signOAuthState(payload) {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET is missing');
    const body = Buffer.from(JSON.stringify({ ...payload, ts: Date.now() })).toString('base64url');
    const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
    return `${body}.${sig}`;
}

function verifyOAuthState(stateToken) {
    const secret = process.env.JWT_SECRET;
    if (!secret || !stateToken || !String(stateToken).includes('.')) return null;
    const [body, sig] = String(stateToken).split('.');
    const expectedSig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    try {
        const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        // 15 minute OAuth window
        if (!parsed?.ts || Date.now() - parsed.ts > 15 * 60 * 1000) return null;
        return parsed;
    } catch {
        return null;
    }
}

async function buildAuthUrl({ userId, scope = 'user', req }) {
    const config = await getGoogleOAuthConfig(req);
    if (!config.configured) {
        throw new Error(
            'Google Calendar OAuth credentials (Client ID & Client Secret) are not configured yet. Configure them in Settings > Google Calendar or environment variables.'
        );
    }

    const frontendOrigin = getFrontendBaseUrl(req);
    const state = signOAuthState({ userId: String(userId), scope, frontendOrigin });
    const params = new URLSearchParams({
        client_id: config.clientId,
        redirect_uri: config.redirectUri,
        response_type: 'code',
        scope: [
            'https://www.googleapis.com/auth/calendar.events',
            'https://www.googleapis.com/auth/userinfo.email'
        ].join(' '),
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: 'true',
        state
    });

    return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
}

async function handleOAuthCallback({ code, state, req }) {
    const decoded = verifyOAuthState(state);
    if (!decoded?.userId) {
        throw new Error('Invalid or expired Google OAuth state token.');
    }

    const config = await getGoogleOAuthConfig(req);
    if (!config.configured) {
        throw new Error('Google Calendar OAuth credentials are missing.');
    }

    const tokenRes = await axios.post(
        GOOGLE_TOKEN_ENDPOINT,
        new URLSearchParams({
            code: String(code),
            client_id: config.clientId,
            client_secret: config.clientSecret,
            redirect_uri: config.redirectUri,
            grant_type: 'authorization_code'
        }).toString(),
        {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            timeout: 15000
        }
    );

    const { access_token, refresh_token, expires_in } = tokenRes.data || {};
    if (!access_token) {
        throw new Error('Google did not return an access token.');
    }

    let googleEmail = '';
    try {
        const userRes = await axios.get(GOOGLE_USERINFO_ENDPOINT, {
            headers: { Authorization: `Bearer ${access_token}` },
            timeout: 10000
        });
        googleEmail = String(userRes.data?.email || '').trim().toLowerCase();
    } catch {
        // optional
    }

    const expiryDate = new Date(Date.now() + (Number(expires_in) || 3600) * 1000);
    const existing = await GoogleCalendarConnection.findOne({
        scope: decoded.scope || 'user',
        ...(decoded.scope === 'workspace' ? {} : { userId: decoded.userId })
    });

    const encryptedAccess = encryptSecret(access_token);
    const encryptedRefresh = refresh_token
        ? encryptSecret(refresh_token)
        : existing?.refreshToken || '';

    const conn = await GoogleCalendarConnection.findOneAndUpdate(
        {
            scope: decoded.scope || 'user',
            ...(decoded.scope === 'workspace' ? {} : { userId: decoded.userId })
        },
        {
            scope: decoded.scope || 'user',
            userId: decoded.userId,
            googleEmail: googleEmail || existing?.googleEmail || '',
            calendarId: existing?.calendarId || 'primary',
            accessToken: encryptedAccess,
            refreshToken: encryptedRefresh,
            tokenExpiry: expiryDate,
            syncEnabled: true,
            connectedAt: new Date(),
            lastError: ''
        },
        { upsert: true, new: true }
    );

    // If an admin connected their personal calendar and no workspace calendar exists yet,
    // also auto-enable workspace master sync so every NEXCRM event gets synced.
    const actor = await User.findById(decoded.userId).select('role email').lean().catch(() => null);
    const isAdminActor = actor && ['admin', 'owner'].includes(String(actor.role || '').toLowerCase());
    if (isAdminActor) {
        if (decoded.scope !== 'workspace') {
            const existingWorkspace = await GoogleCalendarConnection.findOne({ scope: 'workspace' });
            if (!existingWorkspace) {
                await GoogleCalendarConnection.create({
                    scope: 'workspace',
                    userId: decoded.userId,
                    googleEmail: conn.googleEmail,
                    calendarId: 'primary',
                    accessToken: encryptedAccess,
                    refreshToken: encryptedRefresh,
                    tokenExpiry: expiryDate,
                    syncEnabled: true,
                    connectedAt: new Date(),
                    lastError: ''
                });
            }
        }
        await Setting.findOneAndUpdate(
            { type: 'general' },
            {
                $set: {
                    'googleCalendar.enabled': true,
                    updatedAt: new Date()
                },
                ...(googleEmail ? { $addToSet: { 'googleCalendar.notifyAdminEmails': googleEmail } } : {})
            },
            { upsert: true }
        );
    }

    return {
        connection: conn,
        frontendOrigin: decoded.frontendOrigin || getFrontendBaseUrl(req)
    };
}

async function getValidAccessToken(conn, config) {
    if (!conn || !conn.syncEnabled) return null;

    const currentAccess = conn.accessToken ? decryptSecret(conn.accessToken) : '';
    const refreshToken = conn.refreshToken ? decryptSecret(conn.refreshToken) : '';
    const expiresAt = conn.tokenExpiry ? new Date(conn.tokenExpiry).getTime() : 0;

    if (currentAccess && expiresAt > Date.now() + 120000) {
        return currentAccess;
    }

    if (!refreshToken || !config.configured) {
        return currentAccess || null;
    }

    try {
        const res = await axios.post(
            GOOGLE_TOKEN_ENDPOINT,
            new URLSearchParams({
                client_id: config.clientId,
                client_secret: config.clientSecret,
                refresh_token: refreshToken,
                grant_type: 'refresh_token'
            }).toString(),
            {
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                timeout: 15000
            }
        );

        const nextAccess = res.data?.access_token;
        if (!nextAccess) throw new Error('Refresh response missing access_token');

        conn.accessToken = encryptSecret(nextAccess);
        conn.tokenExpiry = new Date(Date.now() + (Number(res.data?.expires_in) || 3600) * 1000);
        conn.lastError = '';
        await conn.save();
        return nextAccess;
    } catch (err) {
        conn.lastError = err.response?.data?.error_description || err.response?.data?.error || err.message;
        await conn.save().catch(() => {});
        return null;
    }
}

function normalizeValidRange(startInput, endInput, defaultMinutes = 30) {
    const startDate = new Date(startInput);
    const validStart = Number.isNaN(startDate.getTime()) ? new Date() : startDate;
    let endDate = endInput ? new Date(endInput) : new Date(validStart.getTime() + defaultMinutes * 60000);
    if (Number.isNaN(endDate.getTime()) || endDate.getTime() <= validStart.getTime()) {
        endDate = new Date(validStart.getTime() + defaultMinutes * 60000);
    }
    return { startDate: validStart, endDate };
}

function buildGoogleEventBody({
    title,
    description,
    location,
    meetingLink,
    startAt,
    endAt,
    allDay = false,
    attendeeEmails = [],
    reminderMinutes = 15,
    timeZone = 'Asia/Kolkata',
    requestMeetLink = false,
    isCompleted = false
}) {
    const { startDate, endDate } = normalizeValidRange(startAt, endAt, 30);

    const descParts = [];
    if (isCompleted) descParts.push('Status: Completed');
    if (description) descParts.push(description);
    if (meetingLink) descParts.push(`Meeting Link: ${meetingLink}`);
    descParts.push('Synced automatically from NEXCRM');

    const uniqueReminders = [];
    const seenRem = new Set();
    const addRem = (method, mins) => {
        const clamped = Math.min(40320, Math.max(0, Math.round(Number(mins) || 0)));
        const key = `${method}:${clamped}`;
        if (!seenRem.has(key)) {
            seenRem.add(key);
            uniqueReminders.push({ method, minutes: clamped });
        }
    };

    const baseMins = Math.max(1, Number(reminderMinutes) || 15);
    addRem('email', baseMins);
    addRem('popup', baseMins);
    if (allDay || baseMins >= 120) {
        addRem('email', 1440);
        addRem('popup', 1440);
        addRem('popup', 60);
    } else {
        addRem('popup', 5);
    }

    const cleanSummary = String(title || '').replace(/^✓\s*\[Completed\]\s*/i, '').trim();
    const body = {
        summary: isCompleted ? `✓ [Completed] ${cleanSummary}` : cleanSummary,
        description: descParts.join('\n\n'),
        location: location || meetingLink || '',
        guestsCanSeeOtherGuests: true,
        ...(isCompleted ? { colorId: '2' } : {}),
        reminders: {
            useDefault: false,
            overrides: uniqueReminders.slice(0, 5)
        }
    };

    if (allDay) {
        const startYmd = startDate.toISOString().slice(0, 10);
        const endExclusive = new Date(endDate);
        endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
        body.start = { date: startYmd };
        body.end = { date: endExclusive.toISOString().slice(0, 10) };
    } else {
        body.start = { dateTime: startDate.toISOString(), timeZone };
        body.end = { dateTime: endDate.toISOString(), timeZone };
    }

    if (attendeeEmails.length > 0) {
        body.attendees = attendeeEmails.map((email) => ({ email }));
    }

    if (requestMeetLink && !meetingLink && !allDay) {
        body.conferenceData = {
            createRequest: {
                requestId: `nexcrm-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
                conferenceSolutionKey: { type: 'hangoutsMeet' }
            }
        };
    }

    return body;
}

async function pushEventToGoogleConnection({
    conn,
    config,
    existingGoogleEventId,
    eventPayload,
    requestMeetLink = false,
    sendUpdatesMode = 'all'
}) {
    const token = await getValidAccessToken(conn, config);
    if (!token) {
        return { synced: false, error: conn?.lastError || 'Missing or expired Google access token' };
    }

    const calendarId = encodeURIComponent(conn.calendarId || 'primary');
    const qs = `conferenceDataVersion=1&sendUpdates=${encodeURIComponent(sendUpdatesMode || 'all')}`;
    const headers = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
    };

    try {
        let response;
        if (existingGoogleEventId) {
            try {
                response = await axios.patch(
                    `${GOOGLE_CALENDAR_API}/calendars/${calendarId}/events/${encodeURIComponent(existingGoogleEventId)}?${qs}`,
                    eventPayload,
                    { headers, timeout: 15000 }
                );
            } catch (patchErr) {
                if (patchErr.response?.status === 404 || patchErr.response?.status === 410) {
                    response = await axios.post(
                        `${GOOGLE_CALENDAR_API}/calendars/${calendarId}/events?${qs}`,
                        eventPayload,
                        { headers, timeout: 15000 }
                    );
                } else {
                    throw patchErr;
                }
            }
        } else {
            response = await axios.post(
                `${GOOGLE_CALENDAR_API}/calendars/${calendarId}/events?${qs}`,
                eventPayload,
                { headers, timeout: 15000 }
            );
        }

        const data = response.data || {};
        conn.lastSyncedAt = new Date();
        conn.lastError = '';
        await conn.save().catch(() => {});

        return {
            synced: true,
            googleEventId: data.id || '',
            htmlLink: data.htmlLink || '',
            hangoutLink:
                data.hangoutLink ||
                data.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video')?.uri ||
                ''
        };
    } catch (err) {
        const msg = err.response?.data?.error?.message || err.message;
        conn.lastError = msg;
        await conn.save().catch(() => {});
        return { synced: false, error: msg };
    }
}

async function deleteEventFromGoogleConnection({ conn, config, googleEventId }) {
    if (!conn || !googleEventId) return;
    const token = await getValidAccessToken(conn, config);
    if (!token) return;

    const calendarId = encodeURIComponent(conn.calendarId || 'primary');
    try {
        await axios.delete(
            `${GOOGLE_CALENDAR_API}/calendars/${calendarId}/events/${encodeURIComponent(googleEventId)}?sendUpdates=all`,
            {
                headers: { Authorization: `Bearer ${token}` },
                timeout: 12000
            }
        );
    } catch {
        // Ignore 404/410 already deleted
    }
}

function mapKindToNotificationCategory(kind = '') {
    const k = String(kind || '').toLowerCase();
    if (k === 'calendar_event' || k === 'sales_meeting') return 'meetings';
    if (k === 'lead_followup') return 'followups';
    if (k === 'project_start' || k === 'project_end' || k === 'project_milestone') return 'projects';
    if (k === 'project_checkpoint' || k === 'task_due') return 'tasks';
    if (k === 'amc_start' || k === 'amc_end' || k === 'domain_expiry' || k === 'hosting_expiry' || k === 'invoice_due') {
        return 'billing_assets';
    }
    return '';
}

/**
 * Resolves all CRM user IDs and all email addresses that should receive
 * notifications and Google Calendar invites for an event/meeting/follow-up.
 */
async function resolveEventRecipients({
    kind = '',
    ownerId,
    attendeeIds = [],
    externalEmails = [],
    clientId = '',
    leadId = '',
    actorUserId = ''
}) {
    const emailSet = new Set(normalizeEmails(externalEmails));
    const notifyUserIdSet = new Set();

    if (ownerId && /^[a-f0-9]{24}$/i.test(String(ownerId))) {
        notifyUserIdSet.add(String(ownerId));
    }
    (attendeeIds || []).forEach((id) => {
        if (id && /^[a-f0-9]{24}$/i.test(String(id))) {
            notifyUserIdSet.add(String(id));
        }
    });

    // Fetch all admin/owner users so Admin gets notified of EVERY scheduled meeting/event
    const adminUsers = await User.find({ role: { $in: ['admin', 'owner'] } })
        .select('_id name email role')
        .lean()
        .catch(() => []);
    adminUsers.forEach((u) => {
        notifyUserIdSet.add(u._id.toString());
        if (u.email) emailSet.add(String(u.email).trim().toLowerCase());
    });

    // Workspace settings admin emails & connected Google email
    const [settings, workspaceConn] = await Promise.all([
        Setting.findOne({ type: 'general' }).select('googleCalendar').lean().catch(() => null),
        GoogleCalendarConnection.findOne({ scope: 'workspace' }).select('googleEmail').lean().catch(() => null)
    ]);

    normalizeEmails(settings?.googleCalendar?.notifyAdminEmails).forEach((e) => emailSet.add(e));
    if (workspaceConn?.googleEmail && EMAIL_RE.test(workspaceConn.googleEmail)) {
        emailSet.add(workspaceConn.googleEmail.toLowerCase());
    }

    // Global option: notify all staff employees who have an email ID saved
    if (settings?.googleCalendar?.notifyAllEmployeesWithEmail === true) {
        const staffWithEmail = await User.find({
            role: { $ne: 'client' },
            email: { $exists: true, $ne: '' }
        })
            .select('_id email')
            .lean()
            .catch(() => []);
        staffWithEmail.forEach((u) => {
            notifyUserIdSet.add(u._id.toString());
            if (u.email && EMAIL_RE.test(u.email)) {
                emailSet.add(String(u.email).trim().toLowerCase());
            }
        });
    }

    // Per-employee category routing rules configured by Admin in Settings
    const eventCategory = mapKindToNotificationCategory(kind);
    const employeeRules = Array.isArray(settings?.googleCalendar?.employeeNotificationRules)
        ? settings.googleCalendar.employeeNotificationRules
        : [];
    employeeRules.forEach((rule) => {
        const uid = String(rule?.userId || '').trim();
        if (!uid || !/^[a-f0-9]{24}$/i.test(uid)) return;
        const cats = Array.isArray(rule.categories) ? rule.categories : [];
        if (rule.notifyAll === true || (eventCategory && cats.includes(eventCategory))) {
            notifyUserIdSet.add(uid);
        }
    });

    // Fetch owner & attendee User docs
    const targetUserDocs = notifyUserIdSet.size
        ? await User.find({ _id: { $in: Array.from(notifyUserIdSet) } })
              .select('_id name email role')
              .lean()
              .catch(() => [])
        : [];
    targetUserDocs.forEach((u) => {
        if (u.email && EMAIL_RE.test(u.email)) {
            emailSet.add(String(u.email).trim().toLowerCase());
        }
    });

    // Match any entered external email back to CRM users so they get real-time in-app alerts too!
    const rawExternal = normalizeEmails(externalEmails);
    if (rawExternal.length > 0) {
        const matchedUsers = await User.find({ email: { $in: rawExternal } })
            .select('_id email name')
            .lean()
            .catch(() => []);
        matchedUsers.forEach((u) => {
            notifyUserIdSet.add(u._id.toString());
        });
    }

    // Linked Client email
    if (clientId && /^[a-f0-9]{24}$/i.test(String(clientId))) {
        const client = await Client.findById(clientId).select('email name company').lean().catch(() => null);
        if (client?.email && EMAIL_RE.test(client.email)) {
            emailSet.add(String(client.email).trim().toLowerCase());
        }
    }

    // Linked Lead email
    if (leadId && /^[a-f0-9]{24}$/i.test(String(leadId))) {
        const lead = await Lead.findById(leadId).select('email name company').lean().catch(() => null);
        if (lead?.email && EMAIL_RE.test(lead.email)) {
            emailSet.add(String(lead.email).trim().toLowerCase());
        }
    }

    // Don't suppress actor if they are admin/owner or explicitly added as guest/owner,
    // because user specifically asked: "मुझे मेल आईडी पर नोटिफिकेशन आ जाए और जिसकी भी मेल आईडी डाली गई है उसे भी".
    // Only filter invalid emails.
    const allEmails = Array.from(emailSet).filter((e) => EMAIL_RE.test(e));
    const allUserIds = Array.from(notifyUserIdSet);

    return {
        allEmails,
        allUserIds,
        actorUserId: actorUserId ? String(actorUserId) : ''
    };
}

function buildIcsInvite({
    uid,
    title,
    description,
    location,
    meetingLink,
    startAt,
    endAt,
    attendeeEmails = [],
    organizerEmail = '',
    method = 'REQUEST',
    reminderMinutes = 15
}) {
    const { startDate: validIcsStart, endDate: validIcsEnd } = normalizeValidRange(startAt, endAt, 30);
    const dtStamp = toIcsUtcDate(new Date());
    const dtStart = toIcsUtcDate(validIcsStart);
    const dtEnd = toIcsUtcDate(validIcsEnd);
    const fullDesc = [description, meetingLink ? `Meeting Link: ${meetingLink}` : ''].filter(Boolean).join('\n');

    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//NEXCRM//Calendar Sync//EN',
        `METHOD:${method}`,
        'CALSCALE:GREGORIAN',
        'BEGIN:VEVENT',
        `UID:${uid}@nexcrm.local`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART:${dtStart}`,
        `DTEND:${dtEnd}`,
        `SUMMARY:${escapeIcsText(title)}`,
        fullDesc ? `DESCRIPTION:${escapeIcsText(fullDesc)}` : null,
        (location || meetingLink) ? `LOCATION:${escapeIcsText(location || meetingLink)}` : null,
        organizerEmail ? `ORGANIZER:mailto:${organizerEmail}` : null,
        ...attendeeEmails.map((em) => `ATTENDEE;RSVP=TRUE:mailto:${em}`),
        `STATUS:${method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`,
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeIcsText(title)}`,
        `TRIGGER:-PT${Math.max(1, Number(reminderMinutes) || 15)}M`,
        'END:VALARM',
        'END:VEVENT',
        'END:VCALENDAR'
    ].filter(Boolean);

    return lines.join('\r\n');
}

function getKindReadableLabel(kind = '') {
    const k = String(kind || '').toLowerCase();
    const map = {
        calendar_event: 'Meeting / Event',
        sales_meeting: 'Sales Demo / Meeting',
        lead_followup: 'Lead Follow-up',
        project_start: 'Project Kickoff',
        project_end: 'Project Deadline',
        project_milestone: 'Project Milestone',
        project_checkpoint: 'Project Checkpoint',
        project_followup: 'Project Follow-up',
        task_due: 'Task Schedule',
        amc_start: 'AMC Contract Start',
        amc_end: 'AMC Renewal / Expiry',
        domain_expiry: 'Domain Expiry',
        hosting_expiry: 'Hosting Renewal',
        invoice_due: 'Invoice Due Date'
    };
    return map[k] || 'Schedule';
}

function getEmailActionTheme(action = 'created', reminderMinutes = 15) {
    const a = String(action || 'created').toLowerCase();
    switch (a) {
        case 'completed':
            return {
                subjectPrefix: 'Completed:',
                badgeText: 'COMPLETED',
                headline: 'Marked as Completed',
                intro: 'This scheduled item has been marked as completed. Here is the summary for your records.',
                headerBg: '#065f46',
                accentBg: '#ecfdf5',
                accentText: '#047857',
                accentBorder: '#a7f3d0',
                attachIcs: false,
                hideJoinButton: true
            };
        case 'cancelled':
            return {
                subjectPrefix: 'Cancelled:',
                badgeText: 'CANCELLED',
                headline: 'Schedule Cancelled',
                intro: 'This scheduled event has been cancelled and removed from the calendar. No further action is required.',
                headerBg: '#991b1b',
                accentBg: '#fef2f2',
                accentText: '#b91c1c',
                accentBorder: '#fecaca',
                attachIcs: true,
                hideJoinButton: true
            };
        case 'no_show':
            return {
                subjectPrefix: 'No-Show:',
                badgeText: 'MISSED / NO-SHOW',
                headline: 'Marked as No-Show',
                intro: 'This meeting was marked as a No-Show in NEXCRM. You can schedule a new follow-up time whenever ready.',
                headerBg: '#9f1239',
                accentBg: '#fff1f2',
                accentText: '#be123c',
                accentBorder: '#fecdd3',
                attachIcs: false,
                hideJoinButton: true
            };
        case 'rescheduled':
            return {
                subjectPrefix: 'Rescheduled:',
                badgeText: 'RESCHEDULED',
                headline: 'New Date & Time Set',
                intro: 'This schedule has been moved to a new date/time. Please review the updated slot below.',
                headerBg: '#92400e',
                accentBg: '#fffbeb',
                accentText: '#b45309',
                accentBorder: '#fde68a',
                attachIcs: true,
                hideJoinButton: false
            };
        case 'updated':
            return {
                subjectPrefix: 'Updated Details:',
                badgeText: 'UPDATED',
                headline: 'Schedule Details Updated',
                intro: 'Some details (such as notes, link, or attendees) for this schedule were updated.',
                headerBg: '#075985',
                accentBg: '#f0f9ff',
                accentText: '#0369a1',
                accentBorder: '#bae6fd',
                attachIcs: true,
                hideJoinButton: false
            };
        case 'reminder':
            return {
                subjectPrefix: `Reminder (${reminderMinutes || 15} min):`,
                badgeText: 'UPCOMING REMINDER',
                headline: `Starting in ~${reminderMinutes || 15} Minutes`,
                intro: 'Quick reminder so everyone stays prepared and joins on time.',
                headerBg: '#b45309',
                accentBg: '#fffbeb',
                accentText: '#b45309',
                accentBorder: '#fde68a',
                attachIcs: false,
                hideJoinButton: false
            };
        case 'start':
            return {
                subjectPrefix: 'Starting Now:',
                badgeText: 'LIVE NOW',
                headline: 'Schedule Starting Right Now',
                intro: 'This event or milestone window is starting now.',
                headerBg: '#0f766e',
                accentBg: '#f0fdfa',
                accentText: '#0f766e',
                accentBorder: '#99f6e4',
                attachIcs: false,
                hideJoinButton: false
            };
        case 'end':
            return {
                subjectPrefix: 'Ended / Deadline Reached:',
                badgeText: 'DEADLINE / END REACHED',
                headline: 'Scheduled End Time / Deadline Reached',
                intro: 'The scheduled end time or target deadline has been reached.',
                headerBg: '#5b21b6',
                accentBg: '#f5f3ff',
                accentText: '#6d28d9',
                accentBorder: '#ddd6fe',
                attachIcs: false,
                hideJoinButton: true
            };
        default:
            return {
                subjectPrefix: 'Scheduled:',
                badgeText: 'CONFIRMED',
                headline: 'New Schedule Confirmed',
                intro: 'A new schedule has been created in NEXCRM and synced to Google Calendar.',
                headerBg: '#1e3a8a',
                accentBg: '#eff6ff',
                accentText: '#1d4ed8',
                accentBorder: '#bfdbfe',
                attachIcs: true,
                hideJoinButton: false
            };
    }
}

async function sendCalendarNotificationEmails({
    emails = [],
    action = 'created', // 'created' | 'rescheduled' | 'updated' | 'completed' | 'cancelled' | 'no_show' | 'reminder' | 'start' | 'end'
    kind = 'calendar_event',
    title,
    description = '',
    startAt,
    endAt,
    allDay = false,
    location = '',
    meetingLink = '',
    googleCalendarLink = '',
    ownerName = '',
    clientName = '',
    participantSummary = '',
    uid = '',
    reminderMinutes = 15
}) {
    const validEmails = normalizeEmails(emails);
    if (validEmails.length === 0) return { sent: false, count: 0, recipients: [] };

    const settings = await Setting.findOne({ type: 'general' }).lean().catch(() => null);
    if (settings?.googleCalendar?.sendEmailNotifications === false) {
        return { sent: false, skipped: true, reason: 'disabled_in_settings', count: 0, recipients: [] };
    }

    if (!settings?.emailSettings?.host || !settings?.emailSettings?.user || !settings?.emailSettings?.pass) {
        return { sent: false, skipped: true, reason: 'smtp_not_configured', count: 0, recipients: [] };
    }

    const timeZone = settings?.companyProfile?.timezone || 'Asia/Kolkata';
    const companyName = settings?.companyProfile?.name || 'NEXCRM';
    const { startDate, endDate } = normalizeValidRange(startAt, endAt, 30);

    const dateFormatted = startDate.toLocaleDateString('en-IN', {
        timeZone,
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
    });
    const startTimeFormatted = startDate.toLocaleTimeString('en-IN', {
        timeZone,
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
    });
    const endTimeFormatted = endDate.toLocaleTimeString('en-IN', {
        timeZone,
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
    });
    const shortDateForSubject = startDate.toLocaleDateString('en-IN', {
        timeZone,
        day: 'numeric',
        month: 'short'
    });

    const theme = getEmailActionTheme(action, reminderMinutes);
    const kindLabel = getKindReadableLabel(kind);
    const cleanTitle = String(title || '').replace(/^✓\s*\[Completed\]\s*/i, '').trim();

    const detailRows = [
        { label: 'Category', value: kindLabel },
        { label: 'Date', value: dateFormatted },
        {
            label: 'Time',
            value: allDay
                ? 'Full Day'
                : `${startTimeFormatted} – ${endTimeFormatted} (${timeZone === 'Asia/Kolkata' ? 'IST' : timeZone})`
        },
        ownerName ? { label: 'Assigned / Host', value: ownerName } : null,
        clientName ? { label: 'Client / Lead', value: clientName } : null,
        location && location !== meetingLink ? { label: 'Location', value: location } : null,
        participantSummary ? { label: 'Recipients', value: participantSummary } : null,
        ['created', 'rescheduled', 'updated'].includes(String(action).toLowerCase())
            ? { label: 'Alert Before', value: `${Math.max(1, Number(reminderMinutes) || 15)} minutes before start` }
            : null
    ].filter(Boolean);

    const rowsHtml = detailRows
        .map(
            (row) => `
            <tr>
                <td style="padding: 9px 12px; border-bottom: 1px solid #f1f5f9; color: #64748b; font-size: 13px; width: 135px; vertical-align: top;">${escapeHtml(row.label)}</td>
                <td style="padding: 9px 12px; border-bottom: 1px solid #f1f5f9; color: #0f172a; font-size: 13px; font-weight: 600; vertical-align: top;">${escapeHtml(row.value)}</td>
            </tr>`
        )
        .join('');

    const html = `
        <div style="font-family: 'Segoe UI', Arial, Helvetica, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; background: #ffffff; box-shadow: 0 4px 16px rgba(15,23,42,0.06);">
            <div style="background: ${theme.headerBg}; color: #ffffff; padding: 22px 24px;">
                <div style="display: inline-block; background: rgba(255,255,255,0.18); color: #ffffff; font-size: 11px; font-weight: 700; letter-spacing: 0.8px; padding: 4px 10px; border-radius: 999px; text-transform: uppercase;">
                    ${escapeHtml(companyName)} · ${escapeHtml(theme.badgeText)}
                </div>
                <h2 style="margin: 10px 0 4px; font-size: 20px; line-height: 1.3; font-weight: 700;">${escapeHtml(theme.headline)}</h2>
                <p style="margin: 0; font-size: 13px; color: rgba(255,255,255,0.88); line-height: 1.45;">${escapeHtml(theme.intro)}</p>
            </div>

            <div style="padding: 22px 24px; color: #1e293b;">
                <div style="background: ${theme.accentBg}; border: 1px solid ${theme.accentBorder}; border-radius: 10px; padding: 14px 16px; margin-bottom: 18px;">
                    <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: ${theme.accentText}; margin-bottom: 4px;">
                        ${escapeHtml(kindLabel)}
                    </div>
                    <h3 style="margin: 0; font-size: 17px; color: #0f172a; line-height: 1.35;">${escapeHtml(cleanTitle)}</h3>
                </div>

                <table style="width: 100%; border-collapse: collapse; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; margin-bottom: 18px;">
                    ${rowsHtml}
                </table>

                ${
                    description
                        ? `<div style="background: #f8fafc; border-left: 4px solid ${theme.headerBg}; padding: 12px 14px; border-radius: 6px; margin-bottom: 18px;">
                               <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #64748b; margin-bottom: 4px;">Notes / Summary</div>
                               <div style="font-size: 13.5px; color: #334155; line-height: 1.55;">${escapeHtml(description).replace(/\n/g, '<br/>')}</div>
                           </div>`
                        : ''
                }

                <div style="margin-top: 18px;">
                    ${
                        meetingLink && !theme.hideJoinButton
                            ? `<a href="${escapeHtml(meetingLink)}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; padding: 11px 20px; border-radius: 8px; font-weight: 600; font-size: 13.5px; margin-right: 10px; margin-bottom: 8px;">Join Video Meeting</a>`
                            : ''
                    }
                    ${
                        googleCalendarLink && action !== 'cancelled'
                            ? `<a href="${escapeHtml(googleCalendarLink)}" style="display: inline-block; background: #0f172a; color: #ffffff; text-decoration: none; padding: 11px 18px; border-radius: 8px; font-weight: 600; font-size: 13.5px; margin-bottom: 8px;">View in Google Calendar</a>`
                            : ''
                    }
                </div>
            </div>

            <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 12px 24px; font-size: 11.5px; color: #64748b; line-height: 1.5;">
                Sent automatically by <strong>${escapeHtml(companyName)}</strong>.${theme.attachIcs ? ' A calendar file (<code>invite.ics</code>) is attached if you want to save or update it in your calendar app.' : ''}
            </div>
        </div>
    `;

    const icsMethod = action === 'cancelled' ? 'CANCEL' : 'REQUEST';
    const attachments = [];
    if (theme.attachIcs) {
        const icsContent = buildIcsInvite({
            uid: uid || `${Date.now()}`,
            title: cleanTitle,
            description,
            location,
            meetingLink,
            startAt: startDate,
            endAt: endDate,
            attendeeEmails: validEmails,
            organizerEmail: settings?.emailSettings?.user || '',
            method: icsMethod,
            reminderMinutes
        });
        attachments.push({
            filename: 'invite.ics',
            content: icsContent,
            contentType: `text/calendar; charset=utf-8; method=${icsMethod}`
        });
    }

    const subject =
        ['created', 'rescheduled', 'reminder', 'start'].includes(String(action).toLowerCase()) && !allDay
            ? `${theme.subjectPrefix} ${cleanTitle} (${shortDateForSubject}, ${startTimeFormatted})`
            : `${theme.subjectPrefix} ${cleanTitle}`;

    const plainText = [
        `${theme.badgeText}: ${theme.headline}`,
        `${cleanTitle} (${kindLabel})`,
        `Date: ${dateFormatted}`,
        `Time: ${allDay ? 'Full Day' : `${startTimeFormatted} – ${endTimeFormatted}`}`,
        ownerName ? `Assigned / Host: ${ownerName}` : null,
        clientName ? `Client / Lead: ${clientName}` : null,
        meetingLink && !theme.hideJoinButton ? `Meeting Link: ${meetingLink}` : null,
        googleCalendarLink && action !== 'cancelled' ? `Google Calendar: ${googleCalendarLink}` : null,
        description ? `Notes: ${description}` : null
    ]
        .filter(Boolean)
        .join('\n');

    const sentTo = [];
    const failedTo = [];

    for (const recipient of validEmails) {
        try {
            await sendEmail({
                to: recipient,
                subject,
                text: plainText,
                html,
                attachments
            });
            sentTo.push(recipient);
        } catch (err) {
            failedTo.push({ email: recipient, error: err.message });
        }
    }

    return {
        sent: sentTo.length > 0,
        count: sentTo.length,
        recipients: sentTo,
        failed: failedTo
    };
}

/**
 * Syncs a NEXCRM event / meeting / follow-up with connected Google Calendars
 * (Workspace master calendar + owner's personal calendar), emits real-time
 * Socket.IO notifications to CRM users & admins, and dispatches SMTP emails
 * + .ics invites to all entered guest emails and admin email(s).
 */
async function syncAndNotifyEvent({
    kind = 'calendar_event',
    action = 'created',      // 'created' | 'rescheduled' | 'updated' | 'completed' | 'cancelled' | 'no_show'
    recordId,
    slot = 'main',
    linkUrl = '/calendar',
    statusOverride = null,
    skipEmail = false,
    title,
    description = '',
    startAt,
    endAt,
    allDay = false,
    location = '',
    meetingLink = '',
    reminderMinutes = 15,
    ownerId = '',
    ownerName = '',
    clientId = '',
    clientName = '',
    leadId = '',
    attendeeIds = [],
    externalEmails = [],
    existingGoogleEventId = '',
    existingGoogleWorkspaceEventId = '',
    actorUser = null,
    generateMeetLink = false
}) {
    const normalizedAction =
        action === 'cancelled'
            ? 'cancelled'
            : statusOverride === 'completed' && action !== 'cancelled'
            ? 'completed'
            : statusOverride === 'cancelled'
            ? 'cancelled'
            : action;

    const config = await getGoogleOAuthConfig();
    const gcSettings = config.settings?.googleCalendar || {};
    const timeZone = config.settings?.companyProfile?.timezone || 'Asia/Kolkata';

    const { allEmails, allUserIds } = await resolveEventRecipients({
        kind,
        ownerId,
        attendeeIds,
        externalEmails,
        clientId,
        leadId,
        actorUserId: actorUser?._id
    });

    const entityIdStr = String(recordId || '');
    const existingLink = entityIdStr
        ? await GoogleCalendarEventLink.findOne({ entityType: kind, entityId: entityIdStr, slot }).catch(() => null)
        : null;

    let googleEventId = existingGoogleEventId || '';
    let googleWorkspaceEventId = existingGoogleWorkspaceEventId || existingLink?.googleWorkspaceEventId || '';
    let googleCalendarLink = existingLink?.googleCalendarLink || '';
    let resolvedMeetingLink = meetingLink || existingLink?.meetingLink || '';
    let googleSynced = false;
    let googleSyncError = '';

    const personalEventMap = new Map();
    (existingLink?.googlePersonalEvents || []).forEach((pe) => {
        if (pe?.userId && pe?.googleEventId) {
            personalEventMap.set(String(pe.userId), {
                userId: String(pe.userId),
                googleEmail: pe.googleEmail || '',
                googleEventId: pe.googleEventId
            });
        }
    });
    if (ownerId && googleEventId && !personalEventMap.has(String(ownerId))) {
        personalEventMap.set(String(ownerId), {
            userId: String(ownerId),
            googleEmail: '',
            googleEventId
        });
    }

    // 1. Google Calendar Sync (Workspace Master + ALL Connected Participant Calendars)
    const workspaceConn = await GoogleCalendarConnection.findOne({ scope: 'workspace', syncEnabled: true });
    const validUserObjectIds = allUserIds.filter((id) => /^[a-f0-9]{24}$/i.test(String(id)));
    const participantConnsRaw = validUserObjectIds.length
        ? await GoogleCalendarConnection.find({
              scope: 'user',
              userId: { $in: validUserObjectIds },
              syncEnabled: true
          }).catch(() => [])
        : [];
    const participantConns = Array.isArray(participantConnsRaw) ? participantConnsRaw : [];

    if (config.configured) {
        if (normalizedAction === 'cancelled') {
            if (workspaceConn && googleWorkspaceEventId) {
                await deleteEventFromGoogleConnection({
                    conn: workspaceConn,
                    config,
                    googleEventId: googleWorkspaceEventId
                });
            }
            const deletedEmails = new Set(
                workspaceConn?.googleEmail ? [workspaceConn.googleEmail.toLowerCase()] : []
            );
            for (const pConn of participantConns) {
                const pUid = String(pConn.userId || '');
                const pEntry = personalEventMap.get(pUid);
                const pGoogleId = pEntry?.googleEventId || (pUid === String(ownerId) ? googleEventId : '');
                const pEmail = String(pConn.googleEmail || '').toLowerCase();
                if (pGoogleId && (!pEmail || !deletedEmails.has(pEmail))) {
                    await deleteEventFromGoogleConnection({
                        conn: pConn,
                        config,
                        googleEventId: pGoogleId
                    });
                    if (pEmail) deletedEmails.add(pEmail);
                }
            }
        } else {
            const isClosedOutcome = normalizedAction === 'completed' || normalizedAction === 'no_show';
            const sendUpdatesMode = isClosedOutcome || skipEmail ? 'none' : 'all';
            const shouldRequestMeet =
                Boolean(generateMeetLink || gcSettings.autoCreateMeetLink) &&
                !isClosedOutcome &&
                !resolvedMeetingLink &&
                !['lead_followup', 'project_start', 'project_end', 'project_milestone', 'project_checkpoint', 'task_due', 'amc_start', 'amc_end', 'domain_expiry', 'hosting_expiry', 'invoice_due'].includes(kind) &&
                !allDay;

            const googlePayload = buildGoogleEventBody({
                title,
                description,
                location,
                meetingLink: resolvedMeetingLink,
                startAt,
                endAt,
                allDay,
                attendeeEmails: allEmails,
                reminderMinutes,
                timeZone,
                requestMeetLink: shouldRequestMeet,
                isCompleted: normalizedAction === 'completed'
            });

            const syncedGoogleEmails = new Set();

            if (workspaceConn) {
                const resWs = await pushEventToGoogleConnection({
                    conn: workspaceConn,
                    config,
                    existingGoogleEventId: googleWorkspaceEventId,
                    eventPayload: googlePayload,
                    requestMeetLink: shouldRequestMeet,
                    sendUpdatesMode
                });
                if (resWs.synced) {
                    googleWorkspaceEventId = resWs.googleEventId;
                    googleCalendarLink = resWs.htmlLink || googleCalendarLink;
                    if (!resolvedMeetingLink && resWs.hangoutLink) {
                        resolvedMeetingLink = resWs.hangoutLink;
                    }
                    if (workspaceConn.googleEmail) {
                        syncedGoogleEmails.add(workspaceConn.googleEmail.toLowerCase());
                    }
                    googleSynced = true;
                } else if (resWs.error) {
                    googleSyncError = resWs.error;
                }
            }

            // Sync to every connected participant's Google Calendar too (skipping duplicate Gmail addresses)
            for (const pConn of participantConns) {
                const pEmail = String(pConn.googleEmail || '').toLowerCase();
                const pUid = String(pConn.userId || '');
                if (pEmail && syncedGoogleEmails.has(pEmail)) {
                    if (pUid === String(ownerId) && googleWorkspaceEventId && !googleEventId) {
                        googleEventId = googleWorkspaceEventId;
                    }
                    continue;
                }

                const existingPersonalId =
                    personalEventMap.get(pUid)?.googleEventId ||
                    (pUid === String(ownerId) ? googleEventId : '');

                const payloadWithLink = resolvedMeetingLink
                    ? { ...googlePayload, conferenceData: undefined, location: location || resolvedMeetingLink }
                    : googlePayload;

                const resUser = await pushEventToGoogleConnection({
                    conn: pConn,
                    config,
                    existingGoogleEventId: existingPersonalId,
                    eventPayload: payloadWithLink,
                    requestMeetLink: shouldRequestMeet && !resolvedMeetingLink,
                    sendUpdatesMode
                });
                if (resUser.synced) {
                    personalEventMap.set(pUid, {
                        userId: pUid,
                        googleEmail: pConn.googleEmail || '',
                        googleEventId: resUser.googleEventId
                    });
                    if (pUid === String(ownerId)) {
                        googleEventId = resUser.googleEventId;
                    }
                    if (!googleCalendarLink && resUser.htmlLink) {
                        googleCalendarLink = resUser.htmlLink;
                    }
                    if (!resolvedMeetingLink && resUser.hangoutLink) {
                        resolvedMeetingLink = resUser.hangoutLink;
                    }
                    if (pEmail) syncedGoogleEmails.add(pEmail);
                    googleSynced = true;
                } else if (!googleSynced && resUser.error) {
                    googleSyncError = resUser.error;
                }
            }
        }
    }

    // Persist/update GoogleCalendarEventLink for unified Start & End notifications across all CRM modules
    if (entityIdStr && !entityIdStr.startsWith('test-')) {
        try {
            const nextStatus = statusOverride || (
                normalizedAction === 'cancelled'
                    ? 'cancelled'
                    : normalizedAction === 'completed'
                    ? 'completed'
                    : 'scheduled'
            );
            const parsedStart = new Date(startAt);
            const parsedEnd = endAt ? new Date(endAt) : new Date(parsedStart.getTime() + 30 * 60000);
            const startChanged = !existingLink || new Date(existingLink.startAt).getTime() !== parsedStart.getTime();
            const endChanged = !existingLink || new Date(existingLink.endAt).getTime() !== parsedEnd.getTime();

            const updateDoc = {
                $set: {
                    title,
                    description,
                    linkUrl,
                    startAt: parsedStart,
                    endAt: parsedEnd,
                    allDay: Boolean(allDay),
                    reminderMinutes: Math.max(1, Number(reminderMinutes) || 15),
                    status: nextStatus,
                    attendeeUserIds: allUserIds,
                    attendeeEmails: allEmails,
                    googleWorkspaceEventId,
                    googlePersonalEvents: Array.from(personalEventMap.values()),
                    googleCalendarLink,
                    meetingLink: resolvedMeetingLink,
                    lastSyncedAt: googleSynced ? new Date() : existingLink?.lastSyncedAt,
                    lastError: googleSyncError || '',
                    updatedAt: new Date()
                }
            };
            if (startChanged && parsedStart > new Date()) {
                updateDoc.$unset = { ...(updateDoc.$unset || {}), startNotifiedAt: 1 };
            }
            if (endChanged && parsedEnd > new Date()) {
                updateDoc.$unset = { ...(updateDoc.$unset || {}), endNotifiedAt: 1 };
            }

            await GoogleCalendarEventLink.findOneAndUpdate(
                { entityType: kind, entityId: entityIdStr, slot },
                updateDoc,
                { upsert: true, new: true }
            ).catch(() => {});
        } catch {
            // Non-blocking in isolated/mock environments
        }
    }

    if (googleSynced) {
        await GoogleCalendarConnection.updateMany(
            { _id: { $in: [workspaceConn?._id, ...participantConns.map((c) => c._id)].filter(Boolean) } },
            { $set: { lastError: '', lastSyncedAt: new Date() } }
        ).catch(() => {});
    }

    // 2. Real-time Socket.IO + MongoDB Notifications to CRM users & Admins
    let realtimeCount = 0;
    if (gcSettings.sendRealtimeNotifications !== false && !skipEmail) {
        const actorName = actorUser?.name || ownerName || 'Team';
        const timeStr = new Date(startAt).toLocaleString('en-IN', {
            timeZone,
            dateStyle: 'medium',
            timeStyle: 'short'
        });

        const notifTitle =
            normalizedAction === 'cancelled'
                ? `Cancelled: ${title}`
                : normalizedAction === 'completed'
                ? `Completed: ${title}`
                : normalizedAction === 'rescheduled'
                ? `Rescheduled: ${title}`
                : normalizedAction === 'no_show'
                ? `No-Show: ${title}`
                : normalizedAction === 'updated'
                ? `Updated: ${title}`
                : `New Schedule: ${title}`;

        const verb =
            normalizedAction === 'completed'
                ? 'marked completed'
                : normalizedAction === 'rescheduled'
                ? 'rescheduled'
                : normalizedAction === 'no_show'
                ? 'marked no-show'
                : normalizedAction;

        const notifMessage = `${actorName} ${verb} "${title}" (${timeStr})${clientName ? ` · ${clientName}` : ''}${resolvedMeetingLink && normalizedAction !== 'completed' && normalizedAction !== 'cancelled' ? ` · Meet ready` : ''}`;

        const created = await notifyUsersRealtime({
            userIds: allUserIds,
            title: notifTitle,
            message: notifMessage,
            type: normalizedAction === 'cancelled' || normalizedAction === 'completed' || normalizedAction === 'rescheduled' ? 'calendar_update' : 'calendar_invite',
            relatedId: entityIdStr,
            relatedType: kind,
            link: linkUrl || '/calendar',
            extraPayload: {
                kind,
                action: normalizedAction,
                recordId: entityIdStr,
                title,
                startAt
            }
        });
        realtimeCount = created.length;
        emitCalendarRefresh(allUserIds, { kind, action: normalizedAction, recordId: entityIdStr });
    }

    // 3. Email Notification + .ICS Invite (when relevant) to all resolved emails
    const emailResult = skipEmail
        ? { sent: false, skipped: true, reason: 'background_sync', count: 0, recipients: [] }
        : await sendCalendarNotificationEmails({
              emails: allEmails,
              action: normalizedAction,
              kind,
              title,
              description,
              startAt,
              endAt,
              allDay: Boolean(allDay),
              location,
              meetingLink: resolvedMeetingLink,
              googleCalendarLink,
              ownerName,
              clientName,
              uid: `${kind}-${entityIdStr}-${slot}`,
              reminderMinutes
          });

    return {
        googleSynced,
        googleEventId,
        googleWorkspaceEventId,
        googleCalendarLink,
        meetingLink: resolvedMeetingLink,
        googleSyncError,
        realtimeCount,
        emailResult,
        recipientEmails: allEmails
    };
}

module.exports = {
    normalizeEmails,
    getGoogleOAuthConfig,
    buildAuthUrl,
    handleOAuthCallback,
    resolveEventRecipients,
    sendCalendarNotificationEmails,
    syncAndNotifyEvent,
    getFrontendBaseUrl,
    getBackendBaseUrl
};

const express = require('express');
const router = express.Router();
const Setting = require('../models/Setting');
const GoogleCalendarConnection = require('../models/GoogleCalendarConnection');
const { protect, authorize } = require('../middleware/authMiddleware');
const {
    getGoogleOAuthConfig,
    buildAuthUrl,
    handleOAuthCallback,
    syncAndNotifyEvent,
    getFrontendBaseUrl
} = require('../services/googleCalendarService');
const { syncAllUpcomingCrmToGoogle } = require('../services/crmCalendarSync');

const isAdminUser = (user) => ['admin', 'owner'].includes(String(user?.role || '').toLowerCase());

// ── GET /api/google-calendar/status — Check personal & workspace connection status
router.get('/status', protect, async (req, res) => {
    try {
        const config = await getGoogleOAuthConfig(req);
        const uid = req.user._id;

        const [personalConn, workspaceConn] = await Promise.all([
            GoogleCalendarConnection.findOne({ scope: 'user', userId: uid })
                .select('googleEmail calendarId syncEnabled connectedAt lastSyncedAt lastError')
                .lean(),
            GoogleCalendarConnection.findOne({ scope: 'workspace' })
                .select('googleEmail calendarId syncEnabled connectedAt lastSyncedAt lastError')
                .lean()
        ]);

        const gc = config.gc || {};

        res.json({
            oauthConfigured: config.configured,
            redirectUri: config.redirectUri,
            personal: personalConn
                ? {
                      connected: true,
                      googleEmail: personalConn.googleEmail,
                      calendarId: personalConn.calendarId,
                      syncEnabled: personalConn.syncEnabled,
                      connectedAt: personalConn.connectedAt,
                      lastSyncedAt: personalConn.lastSyncedAt,
                      lastError: personalConn.lastError
                  }
                : { connected: false },
            workspace: workspaceConn
                ? {
                      connected: true,
                      googleEmail: workspaceConn.googleEmail,
                      calendarId: workspaceConn.calendarId,
                      syncEnabled: workspaceConn.syncEnabled,
                      connectedAt: workspaceConn.connectedAt,
                      lastSyncedAt: workspaceConn.lastSyncedAt,
                      lastError: workspaceConn.lastError
                  }
                : { connected: false },
            preferences: {
                enabled: Boolean(gc.enabled),
                autoCreateMeetLink: gc.autoCreateMeetLink !== false,
                syncFollowUps: gc.syncFollowUps !== false,
                syncSalesMeetings: gc.syncSalesMeetings !== false,
                syncProjects: gc.syncProjects !== false,
                syncTasks: gc.syncTasks !== false,
                syncBillingAndAssets: gc.syncBillingAndAssets !== false,
                sendStartAndEndAlerts: gc.sendStartAndEndAlerts !== false,
                sendEmailNotifications: gc.sendEmailNotifications !== false,
                sendRealtimeNotifications: gc.sendRealtimeNotifications !== false,
                notifyAdminEmails: Array.isArray(gc.notifyAdminEmails) ? gc.notifyAdminEmails : []
            }
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// ── GET /api/google-calendar/auth-url — Generate Google OAuth2 URL
router.get('/auth-url', protect, async (req, res) => {
    try {
        const requestedScope = req.query.scope === 'workspace' ? 'workspace' : 'user';
        if (requestedScope === 'workspace' && !isAdminUser(req.user)) {
            return res.status(403).json({ message: 'Only Admin/Owner can connect the Workspace Google Calendar.' });
        }
        const url = await buildAuthUrl({
            userId: req.user._id,
            scope: requestedScope,
            req
        });
        res.json({ url });
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

// ── GET /api/google-calendar/callback — OAuth2 Redirect Target
router.get('/callback', async (req, res) => {
    const frontendBase = getFrontendBaseUrl(req);
    const { code, state, error } = req.query;

    if (error) {
        return res.redirect(`${frontendBase}/calendar?googleCalendarError=${encodeURIComponent(String(error))}`);
    }
    if (!code || !state) {
        return res.redirect(`${frontendBase}/calendar?googleCalendarError=${encodeURIComponent('Missing Google authorization code')}`);
    }

    try {
        const result = await handleOAuthCallback({ code, state, req });
        const redirectTarget = result.frontendOrigin || frontendBase;
        return res.redirect(
            `${redirectTarget}/calendar?googleCalendarConnected=1&email=${encodeURIComponent(result.connection?.googleEmail || '')}`
        );
    } catch (err) {
        console.error('[GoogleCalendar OAuth Callback Error]', err.response?.data || err.message);
        const msg = err.response?.data?.error_description || err.message || 'OAuth failed';
        return res.redirect(`${frontendBase}/calendar?googleCalendarError=${encodeURIComponent(msg)}`);
    }
});

// ── POST /api/google-calendar/disconnect — Disconnect personal or workspace calendar
router.post('/disconnect', protect, async (req, res) => {
    try {
        const scope = req.body?.scope === 'workspace' ? 'workspace' : 'user';
        if (scope === 'workspace') {
            if (!isAdminUser(req.user)) {
                return res.status(403).json({ message: 'Admin/Owner access required.' });
            }
            await GoogleCalendarConnection.deleteMany({ scope: 'workspace' });
        } else {
            await GoogleCalendarConnection.deleteMany({ scope: 'user', userId: req.user._id });
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// ── POST /api/google-calendar/sync-all — Backfill ALL upcoming CRM events, projects, tasks, AMCs, domains, hosting, invoices
router.post('/sync-all', protect, authorize('admin', 'owner'), async (req, res) => {
    try {
        const config = await getGoogleOAuthConfig(req);
        if (!config.configured) {
            return res.status(400).json({ message: 'Google OAuth credentials are not configured.' });
        }

        const result = await syncAllUpcomingCrmToGoogle(req.user);
        const syncedCount = typeof result === 'number' ? result : result.syncedCount;
        const failedCount = typeof result === 'number' ? 0 : result.failedCount;
        const lastError = typeof result === 'number' ? '' : result.lastError;
        res.json({
            success: syncedCount > 0 || failedCount === 0,
            syncedCount,
            failedCount,
            lastError
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// ── POST /api/google-calendar/test — Send a test sync & alert check
router.post('/test', protect, authorize('admin', 'owner'), async (req, res) => {
    try {
        const testStart = new Date(Date.now() + 60 * 60000);
        const testEnd = new Date(testStart.getTime() + 30 * 60000);
        const targetEmail = req.body?.testEmail || req.user.email;

        const result = await syncAndNotifyEvent({
            kind: 'calendar_event',
            action: 'created',
            recordId: `test-${Date.now()}`,
            title: 'NEXCRM Google Calendar Integration Test',
            description: 'Verification event created from NEXCRM Settings to confirm Google Calendar sync, Email delivery, and Real-time notifications.',
            startAt: testStart,
            endAt: testEnd,
            location: 'Online',
            ownerId: req.user._id.toString(),
            ownerName: req.user.name,
            externalEmails: targetEmail ? [targetEmail] : [],
            actorUser: req.user,
            generateMeetLink: true
        });

        res.json({
            success: true,
            ...result
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

module.exports = router;

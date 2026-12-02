const express = require('express');
const router = express.Router();
const CalendarEvent = require('../models/CalendarEvent');
const SalesMeeting = require('../models/SalesMeeting');
const Lead = require('../models/Lead');
const Notification = require('../models/Notification');
const Client = require('../models/Client');
const User = require('../models/User');
const { protect } = require('../middleware/authMiddleware');
const {
    normalizeEmails,
    syncAndNotifyEvent,
    resolveEventRecipients,
    sendCalendarNotificationEmails
} = require('../services/googleCalendarService');
const { notifyUsersRealtime } = require('../utils/realtimeNotifier');

function userId(req) {
    return req.user._id.toString();
}

function isAdmin(req) {
    return ['owner', 'admin'].includes(req.user.role);
}

function getTargetUserId(req) {
    if (isAdmin(req)) {
        if (req.query.userId && req.query.userId !== 'all' && req.query.userId !== 'me') {
            return req.query.userId;
        }
        if (req.query.scope === 'me' || req.query.userId === 'me') {
            return userId(req);
        }
        // When scope === 'all' or default for admin:
        return null; // All team
    }
    // Regular employee only sees own events
    return userId(req);
}

// ── GET / - List calendar events & follow-ups in date range ──────────────────
router.get('/', protect, async (req, res) => {
    try {
        const { start, end, category = 'all' } = req.query;
        const targetUserId = getTargetUserId(req);
        const startDate = start ? new Date(start) : null;
        const endDate = end ? new Date(end) : null;

        const results = [];

        // 1. Fetch Meetings (CalendarEvent + SalesMeeting)
        if (category === 'all' || category === 'meeting' || category === 'meetings') {
            // A. CalendarEvent
            const ceFilter = { status: { $ne: 'cancelled' } };
            if (startDate || endDate) {
                ceFilter.startAt = {};
                if (startDate) ceFilter.startAt.$gte = startDate;
                if (endDate) ceFilter.startAt.$lte = endDate;
            }
            if (targetUserId) {
                ceFilter.$or = [
                    { ownerId: targetUserId },
                    { attendeeIds: targetUserId },
                    { createdBy: targetUserId }
                ];
            }
            const calEvents = await CalendarEvent.find(ceFilter).sort({ startAt: 1 }).limit(500).lean();
            calEvents.forEach(e => {
                results.push({
                    ...e,
                    id: e._id.toString(),
                    category: 'meeting',
                    isMeeting: true,
                    isFollowUp: false,
                    color: e.color || '#3A6FF8'
                });
            });

            // B. SalesMeeting
            try {
                const smFilter = { status: { $ne: 'cancelled' } };
                if (startDate || endDate) {
                    smFilter.scheduledAt = {};
                    if (startDate) smFilter.scheduledAt.$gte = startDate;
                    if (endDate) smFilter.scheduledAt.$lte = endDate;
                }
                if (targetUserId) {
                    smFilter.$or = [
                        { ownerId: targetUserId },
                        { createdBy: targetUserId }
                    ];
                }
                const salesMeetings = await SalesMeeting.find(smFilter).sort({ scheduledAt: 1 }).limit(500).lean();
                salesMeetings.forEach(sm => {
                    results.push({
                        _id: `sm-${sm._id}`,
                        id: `sm-${sm._id}`,
                        meetingId: sm._id,
                        title: sm.title || `Demo with ${sm.leadName}`,
                        description: sm.notes || '',
                        startAt: sm.scheduledAt,
                        endAt: sm.endedAt || new Date(new Date(sm.scheduledAt).getTime() + (sm.durationMinutes || 30) * 60000),
                        allDay: false,
                        type: 'demo',
                        category: 'meeting',
                        isMeeting: true,
                        isFollowUp: false,
                        status: sm.status,
                        ownerId: sm.ownerId ? sm.ownerId.toString() : '',
                        ownerName: sm.ownerName || 'Sales Agent',
                        createdBy: sm.createdBy ? sm.createdBy.toString() : '',
                        leadId: sm.leadId ? sm.leadId.toString() : '',
                        clientName: sm.company || sm.leadName || '',
                        phone: sm.phone || '',
                        color: '#6366F1'
                    });
                });
            } catch (err) { }
        }

        // 2. Fetch Lead Follow-ups (Lead.reminder)
        if (category === 'all' || category === 'followup' || category === 'followups') {
            const leadFilter = {
                'reminder.date': { $exists: true, $ne: null }
            };
            if (startDate || endDate) {
                leadFilter['reminder.date'] = {};
                if (startDate) leadFilter['reminder.date'].$gte = startDate;
                if (endDate) leadFilter['reminder.date'].$lte = endDate;
            }
            if (targetUserId) {
                leadFilter.$or = [
                    { assignedTo: targetUserId },
                    { createdBy: targetUserId }
                ];
            }
            const leads = await Lead.find(leadFilter)
                .select('name company phone reminder assignedTo assignedToName createdBy createdByName stage lastFollowUpOutcome lastNote')
                .lean();

            const now = new Date();
            leads.forEach(l => {
                const rDate = new Date(l.reminder.date);
                const isOverdue = !l.reminder.completed && rDate < now;
                results.push({
                    _id: `fu-${l._id}`,
                    id: `fu-${l._id}`,
                    leadId: l._id.toString(),
                    title: `Follow-up: ${l.company || l.name}`,
                    description: l.lastNote || (l.lastFollowUpOutcome ? `Outcome: ${l.lastFollowUpOutcome}` : ''),
                    startAt: rDate,
                    endAt: new Date(rDate.getTime() + 30 * 60000),
                    allDay: false,
                    type: 'followup',
                    category: 'followup',
                    isFollowUp: true,
                    isMeeting: false,
                    status: l.reminder.completed ? 'completed' : (isOverdue ? 'overdue' : 'scheduled'),
                    ownerId: l.assignedTo || (l.createdBy ? l.createdBy.toString() : ''),
                    ownerName: l.assignedToName || l.createdByName || 'Sales Team',
                    clientName: l.company || l.name,
                    phone: l.phone || '',
                    stage: l.stage || 'new',
                    lastFollowUpOutcome: l.lastFollowUpOutcome || '',
                    lastNote: l.lastNote || '',
                    color: l.reminder.completed ? '#64748B' : (isOverdue ? '#EF4444' : '#10B981')
                });
            });
        }

        // Sort all by chronological order
        results.sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
        res.json(results);
    } catch (err) {
        console.error('Calendar Fetch Error:', err);
        res.status(500).json({ message: err.message });
    }
});

// ── GET /upcoming — Upcoming meetings and follow-ups ────────────────────────
router.get('/upcoming', protect, async (req, res) => {
    try {
        const limit = Math.min(Number(req.query.limit) || 8, 30);
        const now = new Date();
        const targetUserId = getTargetUserId(req);

        const ceFilter = {
            status: 'scheduled',
            startAt: { $gte: new Date(now.getTime() - 30 * 60000) }
        };
        if (targetUserId) {
            ceFilter.$or = [{ ownerId: targetUserId }, { attendeeIds: targetUserId }, { createdBy: targetUserId }];
        }
        const events = await CalendarEvent.find(ceFilter).sort({ startAt: 1 }).limit(limit).lean();

        // Also fetch upcoming lead followups
        const leadFilter = {
            'reminder.date': { $gte: new Date(now.getTime() - 30 * 60000) },
            'reminder.completed': { $ne: true }
        };
        if (targetUserId) {
            leadFilter.$or = [{ assignedTo: targetUserId }, { createdBy: targetUserId }];
        }
        const leads = await Lead.find(leadFilter).sort({ 'reminder.date': 1 }).limit(limit).lean();

        const combined = [
            ...events.map(e => ({ ...e, category: 'meeting' })),
            ...leads.map(l => ({
                _id: `fu-${l._id}`,
                id: `fu-${l._id}`,
                leadId: l._id.toString(),
                title: `Follow-up: ${l.company || l.name}`,
                startAt: l.reminder.date,
                endAt: new Date(new Date(l.reminder.date).getTime() + 30 * 60000),
                type: 'followup',
                category: 'followup',
                status: 'scheduled',
                ownerName: l.assignedToName || l.createdByName || 'Sales Team',
                clientName: l.company || l.name,
                phone: l.phone || ''
            }))
        ].sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime()).slice(0, limit);

        res.json(combined);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// ── GET /options — Employees & Current Working Clients for scheduling selectors
router.get('/options', protect, async (req, res) => {
    try {
        if (req.user?.role === 'client') {
            return res.status(403).json({ message: 'Not authorized' });
        }
        const [employees, clients] = await Promise.all([
            User.find({ role: { $ne: 'client' } })
                .select('_id name email role designation department')
                .sort({ name: 1 })
                .lean(),
            Client.find({ status: { $ne: 'inactive' } })
                .select('_id name company email phone status')
                .sort({ company: 1, name: 1 })
                .lean()
        ]);
        res.json({ employees, clients });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// ── GET /reminders/due — Due reminders polling ──────────────────────────────
router.get('/reminders/due', protect, async (req, res) => {
    try {
        const uid = userId(req);
        const now = new Date();
        const windowEnd = new Date(now.getTime() + 2 * 60000);

        const candidates = await CalendarEvent.find({
            status: 'scheduled',
            reminderSentAt: { $exists: false },
            $or: [{ ownerId: uid }, { attendeeIds: uid }]
        }).limit(100);

        const due = [];
        for (const ev of candidates) {
            const remindAt = new Date(ev.startAt.getTime() - (Number(ev.reminderMinutes) || 15) * 60000);
            if (remindAt <= windowEnd && remindAt >= new Date(now.getTime() - 5 * 60000)) {
                due.push(ev);
                ev.reminderSentAt = now;
                await ev.save();
                try {
                    const { allUserIds, allEmails } = await resolveEventRecipients({
                        kind: ['call', 'reminder'].includes(ev.type) ? 'lead_followup' : 'calendar_event',
                        ownerId: ev.ownerId,
                        attendeeIds: ev.attendeeIds || [],
                        externalEmails: ev.externalEmails || [],
                        clientId: ev.clientId,
                        leadId: ev.leadId
                    });
                    await notifyUsersRealtime({
                        userIds: allUserIds,
                        title: `Reminder: ${ev.title}`,
                        message: `${ev.clientName ? `Client: ${ev.clientName} · ` : ''}${new Date(ev.startAt).toLocaleString()}`,
                        type: 'calendar_reminder',
                        relatedId: ev._id.toString(),
                        relatedType: 'calendar_event',
                        link: '/calendar'
                    });
                    await sendCalendarNotificationEmails({
                        emails: allEmails,
                        action: 'reminder',
                        kind: ['call', 'reminder'].includes(ev.type) ? 'lead_followup' : 'calendar_event',
                        title: ev.title,
                        description: ev.description || ev.notes || '',
                        startAt: ev.startAt,
                        endAt: ev.endAt,
                        allDay: Boolean(ev.allDay),
                        location: ev.location || '',
                        meetingLink: ev.meetingLink || '',
                        googleCalendarLink: ev.googleCalendarLink || '',
                        ownerName: ev.ownerName || '',
                        clientName: ev.clientName || '',
                        uid: `calendar_event-${ev._id.toString()}`,
                        reminderMinutes: ev.reminderMinutes || 15
                    });
                } catch { /* ignore */ }
            }
        }
        res.json({ due });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// ── GET /:id — Get single event or follow-up ────────────────────────────────
router.get('/:id', protect, async (req, res) => {
    try {
        const id = req.params.id;
        if (id.startsWith('fu-')) {
            const leadId = id.replace('fu-', '');
            const lead = await Lead.findById(leadId).lean();
            if (!lead) return res.status(404).json({ message: 'Lead not found' });
            return res.json({
                _id: `fu-${lead._id}`,
                id: `fu-${lead._id}`,
                leadId: lead._id.toString(),
                title: `Follow-up: ${lead.company || lead.name}`,
                startAt: lead.reminder?.date,
                category: 'followup',
                type: 'followup',
                clientName: lead.company || lead.name,
                ownerName: lead.assignedToName || 'Sales Team',
                status: lead.reminder?.completed ? 'completed' : 'scheduled'
            });
        }

        const ev = await CalendarEvent.findById(id);
        if (!ev) return res.status(404).json({ message: 'Not found' });
        const uid = userId(req);
        const canSee = isAdmin(req) || ev.ownerId === uid || (ev.attendeeIds || []).includes(uid) || ev.createdBy === uid;
        if (!canSee) return res.status(403).json({ message: 'Not authorized' });
        res.json(ev);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// ── POST / — Create calendar event or schedule follow-up ────────────────────
router.post('/', protect, async (req, res) => {
    try {
        const body = req.body || {};
        if (!body.title || !body.startAt) {
            return res.status(400).json({ message: 'title and startAt are required' });
        }
        const startAt = new Date(body.startAt);
        let endAt = body.endAt ? new Date(body.endAt) : new Date(startAt.getTime() + (body.durationMinutes || 30) * 60000);
        if (Number.isNaN(endAt.getTime()) || endAt.getTime() <= startAt.getTime()) {
            endAt = new Date(startAt.getTime() + (body.durationMinutes || 30) * 60000);
        }

        const rawClientMode = body.clientMode || (body.clientId ? 'existing' : 'none');
        const clientMode = ['none', 'existing', 'new'].includes(rawClientMode) ? rawClientMode : 'none';
        const effectiveClientId = clientMode === 'existing' ? String(body.clientId || '') : '';

        let clientName = body.clientName || '';
        if (effectiveClientId && !clientName) {
            const c = await Client.findById(effectiveClientId).select('name company').lean();
            if (c) clientName = c.company || c.name || '';
        }

        const rawAttendeeIds = Array.isArray(body.attendeeIds)
            ? body.attendeeIds
            : Array.isArray(body.notifyUserIds)
            ? body.notifyUserIds
            : [];
        const cleanAttendeeIds = Array.from(new Set(rawAttendeeIds.map((x) => String(x || '').trim()).filter(Boolean)));

        let attendeeNames = body.attendeeNames || [];
        if (cleanAttendeeIds.length && !attendeeNames.length) {
            const users = await User.find({ _id: { $in: cleanAttendeeIds } }).select('name');
            attendeeNames = users.map(u => u.name);
        }

        // Admin can assign owner to any user
        const ownerId = (isAdmin(req) && body.ownerId) ? body.ownerId : userId(req);
        let ownerName = body.ownerName || req.user.name;
        if (ownerId !== userId(req)) {
            const ou = await User.findById(ownerId).select('name');
            if (ou) ownerName = ou.name;
        }

        // If follow-up with leadId, also update lead reminder
        if ((body.type === 'followup' || body.category === 'followup') && body.leadId) {
            try {
                const lead = await Lead.findById(body.leadId);
                if (lead) {
                    lead.reminder = {
                        date: startAt,
                        tone: 'default',
                        completed: false
                    };
                    if (isAdmin(req) && body.ownerId) {
                        lead.assignedTo = ownerId;
                        lead.assignedToName = ownerName;
                    }
                    await lead.save();
                }
            } catch (lErr) { }
        }

        const normalizedExternalEmails = normalizeEmails(body.externalEmails || body.guestEmails || []);
        const event = await CalendarEvent.create({
            title: body.title,
            description: body.description || '',
            startAt,
            endAt,
            allDay: !!body.allDay,
            type: body.type || 'meeting',
            status: 'scheduled',
            ownerId,
            ownerName,
            createdBy: userId(req),
            createdByName: req.user.name,
            attendeeIds: cleanAttendeeIds,
            attendeeNames,
            externalEmails: normalizedExternalEmails,
            clientMode,
            clientId: effectiveClientId,
            clientName,
            leadId: body.leadId || '',
            leadName: body.leadName || '',
            projectId: body.projectId || '',
            projectName: body.projectName || '',
            location: body.location || '',
            meetingLink: body.meetingLink || '',
            color: body.color || (body.type === 'followup' ? '#10B981' : '#3A6FF8'),
            reminderMinutes: body.reminderMinutes != null ? Number(body.reminderMinutes) : 15,
            notes: body.notes || ''
        });

        // Sync to Google Calendar, dispatch real-time notifications & send SMTP emails + .ics
        let deliverySummary = null;
        try {
            deliverySummary = await syncAndNotifyEvent({
                kind: 'calendar_event',
                action: 'created',
                recordId: event._id.toString(),
                title: event.title,
                description: event.description || event.notes || '',
                startAt: event.startAt,
                endAt: event.endAt,
                allDay: Boolean(event.allDay),
                location: event.location || '',
                meetingLink: event.meetingLink || '',
                reminderMinutes: event.reminderMinutes || 15,
                ownerId: event.ownerId,
                ownerName: event.ownerName,
                clientId: event.clientId,
                clientName: event.clientName,
                leadId: event.leadId,
                attendeeIds: event.attendeeIds || [],
                externalEmails: normalizedExternalEmails,
                actorUser: req.user,
                generateMeetLink: Boolean(body.generateMeetLink)
            });

            let needsSave = false;
            if (deliverySummary.googleEventId) {
                event.googleEventId = deliverySummary.googleEventId;
                needsSave = true;
            }
            if (deliverySummary.googleWorkspaceEventId) {
                event.googleWorkspaceEventId = deliverySummary.googleWorkspaceEventId;
                needsSave = true;
            }
            if (deliverySummary.googleCalendarLink) {
                event.googleCalendarLink = deliverySummary.googleCalendarLink;
                needsSave = true;
            }
            if (!event.meetingLink && deliverySummary.meetingLink) {
                event.meetingLink = deliverySummary.meetingLink;
                needsSave = true;
            }
            if (deliverySummary.googleSynced) {
                event.googleSyncedAt = new Date();
                event.googleSyncError = '';
                needsSave = true;
            } else if (deliverySummary.googleSyncError) {
                event.googleSyncError = deliverySummary.googleSyncError;
                needsSave = true;
            }
            if (deliverySummary.emailResult?.sent) {
                event.emailNotifiedAt = new Date();
                needsSave = true;
            }
            if (needsSave) {
                await event.save();
            }
        } catch (syncErr) {
            console.error('[Calendar POST sync/notify]', syncErr.message);
        }

        const out = event.toObject();
        out._deliverySummary = deliverySummary;
        res.status(201).json(out);
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

// ── PUT /:id — Update or complete meeting / follow-up ────────────────────────
router.put('/:id', protect, async (req, res) => {
    try {
        const id = req.params.id;

        // Follow-up on a Lead
        if (id.startsWith('fu-')) {
            const leadId = id.replace('fu-', '');
            const lead = await Lead.findById(leadId);
            if (!lead) return res.status(404).json({ message: 'Lead not found' });

            const uid = userId(req);
            const canEdit = isAdmin(req) || String(lead.assignedTo || '') === uid || String(lead.createdBy || '') === uid;
            if (!canEdit) return res.status(403).json({ message: 'Not authorized to edit this follow-up' });

            if (!lead.reminder) {
                lead.reminder = { completed: false, tone: 'default' };
            }

            const prevFuDate = lead.reminder?.date ? new Date(lead.reminder.date).getTime() : 0;

            if (req.body.status === 'completed') {
                lead.reminder.completed = true;
            } else if (req.body.status === 'scheduled') {
                lead.reminder.completed = false;
            }

            if (req.body.startAt) {
                lead.reminder.date = new Date(req.body.startAt);
                lead.reminder.completed = false;
            }

            if (req.body.ownerId && isAdmin(req)) {
                lead.assignedTo = req.body.ownerId;
                if (req.body.ownerName) lead.assignedToName = req.body.ownerName;
            }

            if (req.body.notes || req.body.lastNote) {
                lead.lastNote = req.body.notes || req.body.lastNote;
            }
            if (req.body.lastFollowUpOutcome) {
                lead.lastFollowUpOutcome = req.body.lastFollowUpOutcome;
            }

            await lead.save();

            const fuIsCompleted = Boolean(req.body.status === 'completed' || lead.reminder?.completed);
            const fuTimeChanged = Boolean(
                req.body.startAt && lead.reminder?.date && new Date(lead.reminder.date).getTime() !== prevFuDate
            );
            const fuAction = fuIsCompleted ? 'completed' : fuTimeChanged ? 'rescheduled' : 'updated';

            if (lead.reminder?.date && (req.body.startAt || req.body.status === 'scheduled' || req.body.status === 'completed')) {
                try {
                    const syncRes = await syncAndNotifyEvent({
                        kind: 'lead_followup',
                        action: fuAction,
                        statusOverride: fuIsCompleted ? 'completed' : 'scheduled',
                        recordId: lead._id.toString(),
                        title: `Follow-up: ${lead.company || lead.name}`,
                        description: lead.lastNote || '',
                        startAt: lead.reminder.date,
                        endAt: new Date(new Date(lead.reminder.date).getTime() + 30 * 60000),
                        ownerId: lead.assignedTo || '',
                        ownerName: lead.assignedToName || '',
                        clientName: lead.company || lead.name,
                        leadId: lead._id.toString(),
                        externalEmails: req.body.externalEmails || [],
                        existingGoogleEventId: lead.reminder.googleReminderEventId || '',
                        existingGoogleWorkspaceEventId: lead.reminder.googleWorkspaceEventId || '',
                        actorUser: req.user
                    });
                    if (syncRes.googleSynced) {
                        lead.reminder.googleReminderEventId = syncRes.googleEventId || lead.reminder.googleReminderEventId;
                        lead.reminder.googleWorkspaceEventId = syncRes.googleWorkspaceEventId || lead.reminder.googleWorkspaceEventId;
                        lead.reminder.googleCalendarLink = syncRes.googleCalendarLink || lead.reminder.googleCalendarLink;
                        await lead.save();
                    }
                } catch (sErr) { console.error('[Calendar fu- PUT sync]', sErr.message); }
            }

            return res.json({ message: 'Follow-up updated successfully', leadId: lead._id });
        }

        // SalesMeeting
        if (id.startsWith('sm-')) {
            const smId = id.replace('sm-', '');
            const sm = await SalesMeeting.findById(smId);
            if (!sm) return res.status(404).json({ message: 'Meeting not found' });
            const prevScheduledAt = sm.scheduledAt ? new Date(sm.scheduledAt).getTime() : 0;
            if (req.body.status) sm.status = req.body.status;
            if (req.body.startAt) sm.scheduledAt = new Date(req.body.startAt);
            if (req.body.notes) sm.notes = req.body.notes;
            if (req.body.externalEmails) sm.guestEmails = normalizeEmails(req.body.externalEmails);
            await sm.save();

            try {
                const smTimeChanged = Boolean(req.body.startAt && sm.scheduledAt && new Date(sm.scheduledAt).getTime() !== prevScheduledAt);
                const actionType =
                    sm.status === 'cancelled'
                        ? 'cancelled'
                        : sm.status === 'completed'
                        ? 'completed'
                        : sm.status === 'no_show'
                        ? 'no_show'
                        : sm.status === 'rescheduled' || smTimeChanged
                        ? 'rescheduled'
                        : 'updated';
                const syncRes = await syncAndNotifyEvent({
                    kind: 'sales_meeting',
                    action: actionType,
                    statusOverride: sm.status === 'completed' ? 'completed' : sm.status === 'cancelled' ? 'cancelled' : 'scheduled',
                    recordId: sm._id.toString(),
                    title: sm.title,
                    description: sm.notes || '',
                    startAt: sm.scheduledAt,
                    endAt: sm.endedAt || new Date(new Date(sm.scheduledAt).getTime() + (sm.durationMinutes || 30) * 60000),
                    meetingLink: sm.meetingLink || '',
                    ownerId: sm.ownerId ? sm.ownerId.toString() : '',
                    ownerName: sm.ownerName,
                    clientName: sm.company || sm.leadName || '',
                    leadId: sm.leadId ? sm.leadId.toString() : '',
                    externalEmails: sm.guestEmails || [],
                    existingGoogleEventId: sm.googleEventId || '',
                    existingGoogleWorkspaceEventId: sm.googleWorkspaceEventId || '',
                    actorUser: req.user
                });
                if (syncRes.googleSynced) {
                    sm.googleEventId = syncRes.googleEventId || sm.googleEventId;
                    sm.googleWorkspaceEventId = syncRes.googleWorkspaceEventId || sm.googleWorkspaceEventId;
                    sm.googleCalendarLink = syncRes.googleCalendarLink || sm.googleCalendarLink;
                    if (!sm.meetingLink && syncRes.meetingLink) sm.meetingLink = syncRes.meetingLink;
                    sm.googleSyncedAt = new Date();
                    await sm.save();
                }
            } catch (sErr) { console.error('[Calendar sm- PUT sync]', sErr.message); }

            return res.json(sm);
        }

        // CalendarEvent
        const ev = await CalendarEvent.findById(id);
        if (!ev) return res.status(404).json({ message: 'Not found' });
        const uid = userId(req);
        const canEdit = isAdmin(req) || ev.ownerId === uid || ev.createdBy === uid;
        if (!canEdit) return res.status(403).json({ message: 'Not authorized' });

        const allowed = [
            'title', 'description', 'startAt', 'endAt', 'allDay', 'type', 'status',
            'attendeeIds', 'attendeeNames', 'externalEmails', 'clientMode', 'clientId', 'clientName', 'leadId', 'leadName',
            'projectId', 'projectName', 'location', 'meetingLink', 'color',
            'reminderMinutes', 'notes', 'ownerId', 'ownerName'
        ];
        const patch = {};
        allowed.forEach(k => {
            if (req.body[k] !== undefined) patch[k] = req.body[k];
        });
        if (patch.clientMode === 'new' || patch.clientMode === 'none') {
            patch.clientId = '';
        }
        if (patch.clientId && !patch.clientName) {
            const c = await Client.findById(patch.clientId).select('name company').lean();
            if (c) patch.clientName = c.company || c.name || '';
        }
        if (Array.isArray(patch.attendeeIds)) {
            patch.attendeeIds = Array.from(new Set(patch.attendeeIds.map((x) => String(x || '').trim()).filter(Boolean)));
            if (!req.body.attendeeNames) {
                const uDocs = await User.find({ _id: { $in: patch.attendeeIds } }).select('name').lean();
                patch.attendeeNames = uDocs.map(u => u.name);
            }
        }
        if (patch.externalEmails !== undefined) {
            patch.externalEmails = normalizeEmails(patch.externalEmails);
        }
        const prevStartMs = ev.startAt ? new Date(ev.startAt).getTime() : 0;
        const prevEndMs = ev.endAt ? new Date(ev.endAt).getTime() : 0;
        if (patch.startAt) patch.startAt = new Date(patch.startAt);
        if (patch.endAt) patch.endAt = new Date(patch.endAt);
        const nextStart = patch.startAt || ev.startAt;
        const nextEnd = patch.endAt || ev.endAt;
        if (nextStart && (!nextEnd || nextEnd.getTime() <= nextStart.getTime())) {
            patch.endAt = new Date(nextStart.getTime() + 30 * 60000);
        }
        patch.updatedAt = new Date();
        Object.assign(ev, patch);
        if (req.body.startAt || req.body.reminderMinutes != null) {
            ev.reminderSentAt = undefined;
            ev.markModified('reminderSentAt');
        }
        await ev.save();

        try {
            const startChanged = Boolean(ev.startAt && new Date(ev.startAt).getTime() !== prevStartMs);
            const endChanged = Boolean(ev.endAt && new Date(ev.endAt).getTime() !== prevEndMs);
            const actionType =
                ev.status === 'cancelled'
                    ? 'cancelled'
                    : ev.status === 'completed'
                    ? 'completed'
                    : ev.status === 'no_show'
                    ? 'no_show'
                    : startChanged || endChanged
                    ? 'rescheduled'
                    : 'updated';
            const syncRes = await syncAndNotifyEvent({
                kind: 'calendar_event',
                action: actionType,
                statusOverride: ev.status === 'completed' ? 'completed' : ev.status === 'cancelled' ? 'cancelled' : 'scheduled',
                recordId: ev._id.toString(),
                title: ev.title,
                description: ev.description || ev.notes || '',
                startAt: ev.startAt,
                endAt: ev.endAt,
                allDay: Boolean(ev.allDay),
                location: ev.location || '',
                meetingLink: ev.meetingLink || '',
                reminderMinutes: ev.reminderMinutes || 15,
                ownerId: ev.ownerId,
                ownerName: ev.ownerName,
                clientId: ev.clientId,
                clientName: ev.clientName,
                leadId: ev.leadId,
                attendeeIds: ev.attendeeIds || [],
                externalEmails: ev.externalEmails || [],
                existingGoogleEventId: ev.googleEventId || '',
                existingGoogleWorkspaceEventId: ev.googleWorkspaceEventId || '',
                actorUser: req.user,
                generateMeetLink: Boolean(req.body.generateMeetLink)
            });
            if (syncRes.googleSynced) {
                ev.googleEventId = syncRes.googleEventId || ev.googleEventId;
                ev.googleWorkspaceEventId = syncRes.googleWorkspaceEventId || ev.googleWorkspaceEventId;
                ev.googleCalendarLink = syncRes.googleCalendarLink || ev.googleCalendarLink;
                if (!ev.meetingLink && syncRes.meetingLink) ev.meetingLink = syncRes.meetingLink;
                ev.googleSyncedAt = new Date();
                ev.googleSyncError = '';
                await ev.save();
            }
        } catch (syncErr) {
            console.error('[Calendar PUT sync]', syncErr.message);
        }

        res.json(ev);
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

// ── DELETE /:id — Cancel meeting or follow-up ────────────────────────────────
router.delete('/:id', protect, async (req, res) => {
    try {
        const id = req.params.id;

        // Cancel Lead follow-up
        if (id.startsWith('fu-')) {
            const leadId = id.replace('fu-', '');
            const lead = await Lead.findById(leadId);
            if (!lead) return res.status(404).json({ message: 'Lead not found' });
            const uid = userId(req);
            const canEdit = isAdmin(req) || String(lead.assignedTo || '') === uid || String(lead.createdBy || '') === uid;
            if (!canEdit) return res.status(403).json({ message: 'Not authorized' });

            const prevDate = lead.reminder?.date;
            if (lead.reminder) {
                lead.reminder.date = null;
                lead.reminder.completed = true;
            }
            await lead.save();

            if (prevDate && (lead.reminder?.googleReminderEventId || lead.reminder?.googleWorkspaceEventId)) {
                try {
                    await syncAndNotifyEvent({
                        kind: 'lead_followup',
                        action: 'cancelled',
                        recordId: lead._id.toString(),
                        title: `Follow-up: ${lead.company || lead.name}`,
                        startAt: prevDate,
                        ownerId: lead.assignedTo || '',
                        ownerName: lead.assignedToName || '',
                        clientName: lead.company || lead.name,
                        leadId: lead._id.toString(),
                        existingGoogleEventId: lead.reminder?.googleReminderEventId || '',
                        existingGoogleWorkspaceEventId: lead.reminder?.googleWorkspaceEventId || '',
                        actorUser: req.user
                    });
                } catch { /* ignore */ }
            }

            return res.json({ message: 'Follow-up cancelled' });
        }

        // Cancel SalesMeeting
        if (id.startsWith('sm-')) {
            const smId = id.replace('sm-', '');
            const sm = await SalesMeeting.findById(smId);
            if (!sm) return res.status(404).json({ message: 'Meeting not found' });
            sm.status = 'cancelled';
            await sm.save();

            try {
                await syncAndNotifyEvent({
                    kind: 'sales_meeting',
                    action: 'cancelled',
                    recordId: sm._id.toString(),
                    title: sm.title,
                    startAt: sm.scheduledAt,
                    ownerId: sm.ownerId ? sm.ownerId.toString() : '',
                    ownerName: sm.ownerName,
                    clientName: sm.company || sm.leadName || '',
                    leadId: sm.leadId ? sm.leadId.toString() : '',
                    externalEmails: sm.guestEmails || [],
                    existingGoogleEventId: sm.googleEventId || '',
                    existingGoogleWorkspaceEventId: sm.googleWorkspaceEventId || '',
                    actorUser: req.user
                });
            } catch { /* ignore */ }

            return res.json({ message: 'Meeting cancelled' });
        }

        // Cancel CalendarEvent
        const ev = await CalendarEvent.findById(id);
        if (!ev) return res.status(404).json({ message: 'Not found' });
        const uid = userId(req);
        const canEdit = isAdmin(req) || ev.ownerId === uid || ev.createdBy === uid;
        if (!canEdit) return res.status(403).json({ message: 'Not authorized' });
        ev.status = 'cancelled';
        ev.updatedAt = new Date();
        await ev.save();

        try {
            await syncAndNotifyEvent({
                kind: 'calendar_event',
                action: 'cancelled',
                recordId: ev._id.toString(),
                title: ev.title,
                description: ev.description || ev.notes || '',
                startAt: ev.startAt,
                endAt: ev.endAt,
                ownerId: ev.ownerId,
                ownerName: ev.ownerName,
                clientId: ev.clientId,
                clientName: ev.clientName,
                leadId: ev.leadId,
                attendeeIds: ev.attendeeIds || [],
                externalEmails: ev.externalEmails || [],
                existingGoogleEventId: ev.googleEventId || '',
                existingGoogleWorkspaceEventId: ev.googleWorkspaceEventId || '',
                actorUser: req.user
            });
        } catch { /* ignore */ }

        res.json({ message: 'Cancelled', event: ev });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

module.exports = router;

const Lead = require('../models/Lead');
const CalendarEvent = require('../models/CalendarEvent');
const SalesMeeting = require('../models/SalesMeeting');
const GoogleCalendarEventLink = require('../models/GoogleCalendarEventLink');
const Setting = require('../models/Setting');
const { notifyUsersRealtime } = require('../utils/realtimeNotifier');
const {
    resolveEventRecipients,
    sendCalendarNotificationEmails
} = require('./googleCalendarService');

/**
 * Checks upcoming pre-start reminders AND exact Start / End notifications
 * across Calendar Events, Sales Meetings, Lead Follow-ups, Projects, Tasks,
 * Checkpoints, AMCs, Domains, Hosting, and Invoices every 60 seconds.
 */
async function runReminderTick(now = new Date()) {
    const pastWindow = new Date(now.getTime() - 5 * 60000);
    const windowHorizon = new Date(now.getTime() + 1445 * 60000);

    // 1. CalendarEvent pre-event reminders
    const calendarCandidates = await CalendarEvent.find({
        status: 'scheduled',
        reminderSentAt: { $exists: false },
        startAt: { $gte: pastWindow, $lte: windowHorizon }
    }).limit(100);

    for (const ev of calendarCandidates) {
        const remindBefore = Number(ev.reminderMinutes) || 15;
        const triggerAt = new Date(ev.startAt.getTime() - remindBefore * 60000);
        if (now >= triggerAt) {
            const claimed = await CalendarEvent.findOneAndUpdate(
                { _id: ev._id, reminderSentAt: { $exists: false } },
                { $set: { reminderSentAt: now } },
                { new: true }
            );
            if (!claimed) continue;

            const evKind = ['call', 'reminder'].includes(claimed.type) ? 'lead_followup' : 'calendar_event';
            const { allUserIds, allEmails } = await resolveEventRecipients({
                kind: evKind,
                ownerId: claimed.ownerId,
                attendeeIds: claimed.attendeeIds || [],
                externalEmails: claimed.externalEmails || [],
                clientId: claimed.clientId,
                leadId: claimed.leadId
            });

            await notifyUsersRealtime({
                userIds: allUserIds,
                title: `Reminder: ${claimed.title}`,
                message: `${claimed.clientName ? `Client: ${claimed.clientName} · ` : ''}Starts at ${new Date(claimed.startAt).toLocaleString()}`,
                type: 'calendar_reminder',
                relatedId: claimed._id.toString(),
                relatedType: 'calendar_event',
                link: '/calendar'
            });

            await sendCalendarNotificationEmails({
                emails: allEmails,
                action: 'reminder',
                kind: evKind,
                title: claimed.title,
                description: claimed.description || claimed.notes || '',
                startAt: claimed.startAt,
                endAt: claimed.endAt,
                allDay: Boolean(claimed.allDay),
                location: claimed.location || '',
                meetingLink: claimed.meetingLink || '',
                googleCalendarLink: claimed.googleCalendarLink || '',
                ownerName: claimed.ownerName || '',
                clientName: claimed.clientName || '',
                uid: `calendar_event-${claimed._id.toString()}`,
                reminderMinutes: remindBefore
            }).catch(() => {});
        }
    }

    // 2. SalesMeeting pre-meeting reminders (15 minutes prior)
    const smCandidates = await SalesMeeting.find({
        status: 'scheduled',
        reminderSentAt: { $exists: false },
        scheduledAt: { $gte: pastWindow, $lte: new Date(now.getTime() + 20 * 60000) }
    }).limit(100);

    for (const sm of smCandidates) {
        const triggerAt = new Date(sm.scheduledAt.getTime() - 15 * 60000);
        if (now >= triggerAt) {
            const claimed = await SalesMeeting.findOneAndUpdate(
                { _id: sm._id, reminderSentAt: { $exists: false } },
                { $set: { reminderSentAt: now } },
                { new: true }
            );
            if (!claimed) continue;

            const { allUserIds, allEmails } = await resolveEventRecipients({
                kind: 'sales_meeting',
                ownerId: claimed.ownerId ? claimed.ownerId.toString() : '',
                externalEmails: claimed.guestEmails || [],
                leadId: claimed.leadId ? claimed.leadId.toString() : ''
            });

            await notifyUsersRealtime({
                userIds: allUserIds,
                title: `Meeting Reminder: ${claimed.title}`,
                message: `${claimed.company || claimed.leadName || 'Lead'} · ${new Date(claimed.scheduledAt).toLocaleString()}`,
                type: 'calendar_reminder',
                relatedId: claimed._id.toString(),
                relatedType: 'sales_meeting',
                link: '/calendar'
            });

            await sendCalendarNotificationEmails({
                emails: allEmails,
                action: 'reminder',
                kind: 'sales_meeting',
                title: claimed.title,
                description: claimed.notes || '',
                startAt: claimed.scheduledAt,
                endAt: claimed.endedAt || new Date(claimed.scheduledAt.getTime() + (claimed.durationMinutes || 30) * 60000),
                meetingLink: claimed.meetingLink || '',
                googleCalendarLink: claimed.googleCalendarLink || '',
                ownerName: claimed.ownerName || '',
                clientName: claimed.company || claimed.leadName || '',
                uid: `sales_meeting-${claimed._id.toString()}`,
                reminderMinutes: 15
            }).catch(() => {});
        }
    }

    // 3. Lead Follow-up reminders (1h, 20m, 0m)
    const leads = await Lead.find({
        'reminder.date': { $exists: true, $ne: null },
        'reminder.completed': false
    });

    for (const lead of leads) {
        const reminderDate = new Date(lead.reminder.date);
        const diffMs = reminderDate - now;
        const diffMinutes = Math.round(diffMs / 60000);

        if (!lead.reminder.sentReminders) {
            lead.reminder.sentReminders = [];
        }

        let notify = false;
        let title = '';
        let message = '';
        let tag = '';

        if (diffMinutes >= 50 && diffMinutes <= 60 && !lead.reminder.sentReminders.includes('1h')) {
            title = 'Lead Follow-up in 1 Hour';
            message = `You have a scheduled follow-up with ${lead.company} (${lead.name}) in about 1 hour.`;
            tag = '1h';
            notify = true;
        } else if (diffMinutes >= 15 && diffMinutes <= 25 && !lead.reminder.sentReminders.includes('20m')) {
            title = 'Lead Follow-up in 20 Mins';
            message = `Urgent: Scheduled follow-up with ${lead.company} (${lead.name}) is in 20 minutes.`;
            tag = '20m';
            notify = true;
        } else if (diffMinutes <= 0 && !lead.reminder.sentReminders.includes('0m')) {
            title = 'Lead Follow-up Now';
            message = `It is time for your follow-up with ${lead.company} (${lead.name}).`;
            tag = '0m';
            notify = true;
        }

        if (notify) {
            const { allUserIds, allEmails } = await resolveEventRecipients({
                kind: 'lead_followup',
                ownerId: lead.assignedTo ? lead.assignedTo.toString() : '',
                leadId: lead._id.toString()
            });

            await notifyUsersRealtime({
                userIds: allUserIds,
                title,
                message,
                type: 'reminder',
                relatedId: lead._id.toString(),
                relatedType: 'lead_followup',
                link: '/calendar'
            });

            await sendCalendarNotificationEmails({
                emails: allEmails,
                action: 'reminder',
                kind: 'lead_followup',
                title: `Follow-up: ${lead.company || lead.name}`,
                description: lead.lastNote || message,
                startAt: reminderDate,
                endAt: new Date(reminderDate.getTime() + 30 * 60000),
                ownerName: lead.assignedToName || '',
                clientName: lead.company || lead.name,
                uid: `lead_followup-${lead._id.toString()}`,
                reminderMinutes: tag === '1h' ? 60 : tag === '20m' ? 20 : 1
            }).catch(() => {});

            lead.reminder.sentReminders.push(tag);
            await lead.save();
        }
    }

    // 4. Unified Start & End Notifications across ALL tracked CRM items (A to Z)
    const settings = await Setting.findOne({ type: 'general' }).select('googleCalendar').lean().catch(() => null);
    if (settings?.googleCalendar?.sendStartAndEndAlerts === false) {
        return;
    }

    const startLower = new Date(now.getTime() - 10 * 60000);
    const startUpper = new Date(now.getTime() + 5 * 60000);
    const startingLinks = await GoogleCalendarEventLink.find({
        status: 'scheduled',
        startNotifiedAt: { $exists: false },
        startAt: { $gte: startLower, $lte: startUpper }
    }).limit(100);

    for (const item of startingLinks) {
        const claimed = await GoogleCalendarEventLink.findOneAndUpdate(
            { _id: item._id, startNotifiedAt: { $exists: false } },
            { $set: { startNotifiedAt: now } },
            { new: true }
        );
        if (!claimed) continue;

        await notifyUsersRealtime({
            userIds: claimed.attendeeUserIds || [],
            title: `Started: ${claimed.title}`,
            message: `${claimed.title} is starting now (${new Date(claimed.startAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}).`,
            type: 'calendar_reminder',
            relatedId: claimed.entityId,
            relatedType: claimed.entityType,
            link: claimed.linkUrl || '/calendar'
        });

        await sendCalendarNotificationEmails({
            emails: claimed.attendeeEmails || [],
            action: 'start',
            kind: claimed.entityType || 'calendar_event',
            title: claimed.title,
            description: claimed.description || '',
            startAt: claimed.startAt,
            endAt: claimed.endAt,
            allDay: Boolean(claimed.allDay),
            meetingLink: claimed.meetingLink || '',
            googleCalendarLink: claimed.googleCalendarLink || '',
            uid: `${claimed.entityType}-${claimed.entityId}-${claimed.slot}`,
            reminderMinutes: claimed.reminderMinutes || 15
        }).catch(() => {});
    }

    const endLower = new Date(now.getTime() - 15 * 60000);
    const endingLinks = await GoogleCalendarEventLink.find({
        status: 'scheduled',
        endNotifiedAt: { $exists: false },
        endAt: { $gte: endLower, $lte: now }
    }).limit(100);

    for (const item of endingLinks) {
        const claimed = await GoogleCalendarEventLink.findOneAndUpdate(
            { _id: item._id, endNotifiedAt: { $exists: false } },
            { $set: { endNotifiedAt: now } },
            { new: true }
        );
        if (!claimed) continue;

        await notifyUsersRealtime({
            userIds: claimed.attendeeUserIds || [],
            title: `Ended / Deadline Reached: ${claimed.title}`,
            message: `${claimed.title} reached its scheduled end/deadline (${new Date(claimed.endAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}).`,
            type: 'calendar_update',
            relatedId: claimed.entityId,
            relatedType: claimed.entityType,
            link: claimed.linkUrl || '/calendar'
        });

        await sendCalendarNotificationEmails({
            emails: claimed.attendeeEmails || [],
            action: 'end',
            kind: claimed.entityType || 'calendar_event',
            title: claimed.title,
            description: claimed.description || '',
            startAt: claimed.startAt,
            endAt: claimed.endAt,
            allDay: Boolean(claimed.allDay),
            meetingLink: claimed.meetingLink || '',
            googleCalendarLink: claimed.googleCalendarLink || '',
            uid: `${claimed.entityType}-${claimed.entityId}-${claimed.slot}`,
            reminderMinutes: claimed.reminderMinutes || 15
        }).catch(() => {});
    }
}

function startReminderScheduler() {
    setInterval(async () => {
        try {
            await runReminderTick(new Date());
        } catch (err) {
            console.error('[Reminder Scheduler] Check Loop Error:', err);
        }
    }, 60000);

    console.log('[Reminder Scheduler] Background worker initialized (polling interval: 60s).');
}

module.exports = {
    runReminderTick,
    startReminderScheduler
};

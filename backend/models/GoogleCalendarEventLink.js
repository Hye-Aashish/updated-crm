const mongoose = require('mongoose');

const googlePersonalEventSchema = new mongoose.Schema(
    {
        userId: { type: String, required: true },
        googleEmail: { type: String, default: '' },
        googleEventId: { type: String, required: true }
    },
    { _id: false }
);

const googleCalendarEventLinkSchema = new mongoose.Schema({
    entityType: {
        type: String,
        required: true,
        enum: [
            'calendar_event',
            'sales_meeting',
            'lead_followup',
            'project_start',
            'project_end',
            'project_milestone',
            'project_checkpoint',
            'project_followup',
            'task_due',
            'amc_start',
            'amc_end',
            'domain_expiry',
            'hosting_expiry',
            'invoice_due'
        ],
        index: true
    },
    entityId: { type: String, required: true, index: true },
    slot: { type: String, default: 'main' }, // 'main' | 'start' | 'end' | milestone sub-id

    title: { type: String, required: true },
    description: { type: String, default: '' },
    linkUrl: { type: String, default: '/calendar' },
    startAt: { type: Date, required: true, index: true },
    endAt: { type: Date, required: true, index: true },
    allDay: { type: Boolean, default: false },
    reminderMinutes: { type: Number, default: 30 },
    status: {
        type: String,
        enum: ['scheduled', 'completed', 'cancelled'],
        default: 'scheduled',
        index: true
    },

    attendeeUserIds: [{ type: String }],
    attendeeEmails: [{ type: String, trim: true, lowercase: true }],

    googleWorkspaceEventId: { type: String, default: '' },
    googlePersonalEvents: [googlePersonalEventSchema],
    googleCalendarLink: { type: String, default: '' },
    meetingLink: { type: String, default: '' },

    startNotifiedAt: { type: Date },
    endNotifiedAt: { type: Date },
    lastSyncedAt: { type: Date },
    lastError: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now }
});

googleCalendarEventLinkSchema.index({ entityType: 1, entityId: 1, slot: 1 }, { unique: true });
googleCalendarEventLinkSchema.index({ status: 1, startAt: 1 });
googleCalendarEventLinkSchema.index({ status: 1, endAt: 1 });

module.exports = mongoose.model('GoogleCalendarEventLink', googleCalendarEventLinkSchema);

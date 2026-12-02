const mongoose = require('mongoose');

const googleCalendarConnectionSchema = new mongoose.Schema({
    scope: {
        type: String,
        enum: ['workspace', 'user'],
        default: 'user',
        index: true
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        index: true
    },
    googleEmail: { type: String, trim: true, lowercase: true, default: '' },
    calendarId: { type: String, default: 'primary' },
    accessToken: { type: String, default: '' },  // Encrypted via AES-256-GCM
    refreshToken: { type: String, default: '' }, // Encrypted via AES-256-GCM
    tokenExpiry: { type: Date },
    syncEnabled: { type: Boolean, default: true },
    connectedAt: { type: Date, default: Date.now },
    lastSyncedAt: { type: Date },
    lastError: { type: String, default: '' }
});

googleCalendarConnectionSchema.index({ scope: 1, userId: 1 });

module.exports = mongoose.model('GoogleCalendarConnection', googleCalendarConnectionSchema);

const Notification = require('../models/Notification');

let ioInstance = null;

function setIo(io) {
    ioInstance = io;
}

function getIo() {
    return ioInstance;
}

/**
 * Joins an authenticated socket into its personal user room (`user_<id>`)
 * and role room (`role_admin` for admin/owner) so real-time notifications
 * reach every active browser tab immediately.
 */
function registerUserNotificationSocket(io) {
    setIo(io);
    const jwt = require('jsonwebtoken');
    const User = require('../models/User');

    io.on('connection', async (socket) => {
        try {
            const token = socket.handshake.auth?.token || socket.handshake.query?.token;
            if (!token || !process.env.JWT_SECRET) return;
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            if (!decoded?.id) return;
            const dbUser = await User.findById(decoded.id).select('_id role name email').lean();
            if (!dbUser) return;

            const uid = dbUser._id.toString();
            socket.join(`user_${uid}`);
            if (dbUser.role === 'admin' || dbUser.role === 'owner') {
                socket.join('role_admin');
            }
            socket.data.authUserId = uid;
        } catch {
            // Invalid or expired socket token — ignore unauthenticated room join
        }
    });
}

/**
 * Creates persistent DB notifications for a list of user IDs (deduped)
 * and immediately emits `notification_received` via Socket.IO in real time.
 */
async function notifyUsersRealtime({
    userIds = [],
    title,
    message,
    type = 'system',
    relatedId = '',
    relatedType = '',
    link = '',
    eventName = 'notification_received',
    extraPayload = null
}) {
    const uniqueIds = Array.from(
        new Set(
            (userIds || [])
                .map((id) => (id ? String(id).trim() : ''))
                .filter((id) => /^[a-f0-9]{24}$/i.test(id))
        )
    );

    if (uniqueIds.length === 0) return [];

    const created = [];
    for (const uid of uniqueIds) {
        try {
            const doc = await Notification.create({
                userId: uid,
                title,
                message,
                type,
                relatedId: relatedId ? String(relatedId) : undefined,
                relatedType: relatedType ? String(relatedType) : undefined,
                link: link || undefined
            });
            created.push(doc);

            if (ioInstance) {
                const payload = {
                    id: doc._id.toString(),
                    _id: doc._id.toString(),
                    userId: uid,
                    title: doc.title,
                    message: doc.message,
                    type: doc.type,
                    relatedId: doc.relatedId,
                    relatedType: doc.relatedType,
                    link: doc.link,
                    read: doc.read,
                    createdAt: doc.createdAt
                };
                ioInstance.to(`user_${uid}`).emit(eventName, payload);
                if (extraPayload) {
                    ioInstance.to(`user_${uid}`).emit('calendar_event_updated', extraPayload);
                }
            }
        } catch (err) {
            console.error('[RealtimeNotifier] Failed for user', uid, err.message);
        }
    }
    return created;
}

/**
 * Broadcasts a lightweight calendar refresh signal to all admins and specified users.
 */
function emitCalendarRefresh(userIds = [], payload = {}) {
    if (!ioInstance) return;
    const uniqueIds = Array.from(
        new Set((userIds || []).map((id) => (id ? String(id).trim() : '')).filter(Boolean))
    );
    uniqueIds.forEach((uid) => {
        ioInstance.to(`user_${uid}`).emit('calendar_event_updated', payload);
    });
    ioInstance.to('role_admin').emit('calendar_event_updated', payload);
}

module.exports = {
    setIo,
    getIo,
    registerUserNotificationSocket,
    notifyUsersRealtime,
    emitCalendarRefresh
};

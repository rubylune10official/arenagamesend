const { Server } = require('socket.io');
const db = require('../database');

function initSocket(server) {
    const io = new Server(server, {
        cors: { origin: '*', methods: ['GET', 'POST'] },
        pingInterval: 10000,
        pingTimeout: 5000,
    });

    const activeSockets = new Map();

    // Helper: Checks if the user currently has the app open AND is inside this exact chat
    io.isUserActivelyViewing = function (conversationId, userId) {
        const room = io.sockets.adapter.rooms.get(`conversation_${conversationId}`);
        if (!room) return false;

        for (const socketId of room) {
            const s = io.sockets.sockets.get(socketId);
            if (s && s.sessionType === 'user' && s.sessionId === parseInt(userId) && s.isAppForeground === true) {
                return true;
            }
        }
        return false;
    };

    io.on('connection', (socket) => {
        socket.isAppForeground = true;

        // 1. Session Registration
        socket.on('register_session', ({ type, id }) => {
            const parsedId = parseInt(id);
            socket.sessionType = type;
            socket.sessionId = parsedId;
            socket.isAppForeground = true;
            activeSockets.set(socket.id, { type, id: parsedId });

            const now = Date.now();
            if (type === 'user') {
                db.prepare('UPDATE users SET last_active = CURRENT_TIMESTAMP, last_seen = ? WHERE id = ?').run(now, parsedId);
            } else if (type === 'admin') {
                db.prepare('UPDATE admin_profiles SET last_seen = ? WHERE id = ?').run(now, parsedId);
            }

            io.emit('presence_update', { type, id: parsedId, status: 'online', last_seen: now });
        });

        // 2. App Foreground / Background State (Sent from Flutter lifecycle)
        socket.on('app_state', ({ is_foreground }) => {
            socket.isAppForeground = !!is_foreground;
        });

        // 3. Join & Leave Conversation Rooms
        socket.on('join_conversation', ({ conversation_id }) => {
            const room = `conversation_${conversation_id}`;
            socket.join(room);

            const now = Date.now();
            const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(conversation_id);
            if (conv) {
                const senderTypeToMark = socket.sessionType === 'user' ? 'admin' : 'user';
                db.prepare(`
          UPDATE messages SET delivered_at = COALESCE(delivered_at, ?) 
          WHERE conversation_id = ? AND sender_type = ? AND delivered_at IS NULL
        `).run(now, conversation_id, senderTypeToMark);

                io.to(room).emit('messages_delivered', { conversation_id, delivered_at: now });
            }
        });

        socket.on('leave_conversation', ({ conversation_id }) => {
            socket.leave(`conversation_${conversation_id}`);
        });

        // 4. Read Receipts
        socket.on('mark_seen', ({ conversation_id, message_ids }) => {
            const now = Date.now();
            if (Array.isArray(message_ids) && message_ids.length > 0) {
                const placeholders = message_ids.map(() => '?').join(',');
                db.prepare(`UPDATE messages SET seen_at = ? WHERE id IN (${placeholders})`).run(now, ...message_ids);
            } else {
                const senderType = socket.sessionType === 'user' ? 'admin' : 'user';
                db.prepare(`
          UPDATE messages SET seen_at = ? 
          WHERE conversation_id = ? AND sender_type = ? AND seen_at IS NULL
        `).run(now, conversation_id, senderType);
            }

            io.to(`conversation_${conversation_id}`).emit('messages_seen', { conversation_id, seen_at: now });
        });

        // 5. Typing Indicator
        socket.on('typing', ({ conversation_id, is_typing }) => {
            socket.to(`conversation_${conversation_id}`).emit('user_typing', {
                conversation_id,
                sender_type: socket.sessionType,
                sender_id: socket.sessionId,
                is_typing: !!is_typing
            });
        });

        // 6. Disconnect
        socket.on('disconnect', () => {
            const meta = activeSockets.get(socket.id);
            if (meta) {
                const now = Date.now();
                if (meta.type === 'user') {
                    db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now, meta.id);
                } else if (meta.type === 'admin') {
                    db.prepare('UPDATE admin_profiles SET last_seen = ? WHERE id = ?').run(now, meta.id);
                }
                io.emit('presence_update', { type: meta.type, id: meta.id, status: 'offline', last_seen: now });
                activeSockets.delete(socket.id);
            }
        });
    });

    return io;
}

module.exports = { initSocket };
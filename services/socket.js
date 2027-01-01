const { Server } = require('socket.io');
const db = require('../database');

function initSocket(server) {
  const io = new Server(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
    transports: ['polling', 'websocket'],
    pingInterval: 10000,
    pingTimeout: 5000,
  });

  const activeSockets = new Map();     // socketId -> { type, id }
  const onlineAdmins = new Map();      // profileId -> Set<socketId>
  const adminHeartbeats = new Map();   // profileId -> timestampMs
  const typingStates = new Map();      // conversationId -> { sender_type, expires_at }

  io.isAdminOnline = function (profileId) {
    const pid = parseInt(profileId);
    const sockets = onlineAdmins.get(pid);
    if (sockets && sockets.size > 0) return true;
    const lastBeat = adminHeartbeats.get(pid) || 0;
    return (Date.now() - lastBeat) < 20000; // Online if active within last 20s
  };

  io.isAdminTyping = function (conversationId) {
    const state = typingStates.get(parseInt(conversationId));
    if (!state) return false;
    if (Date.now() > state.expires_at) {
      typingStates.delete(parseInt(conversationId));
      return false;
    }
    return state.sender_type === 'admin';
  };

  io.clearTyping = function (conversationId) {
    typingStates.delete(parseInt(conversationId));
  };

  io.on('connection', (socket) => {
    socket.isAppForeground = true;

    // 1. Session Registration
    socket.on('register_session', ({ type, id }) => {
      const parsedId = parseInt(id);

      // If admin switches personas on the same socket, mark old persona offline
      if (socket.sessionType === 'admin' && socket.sessionId && socket.sessionId !== parsedId) {
        const prevSet = onlineAdmins.get(socket.sessionId);
        if (prevSet) {
          prevSet.delete(socket.id);
          if (prevSet.size === 0) {
            onlineAdmins.delete(socket.sessionId);
            adminHeartbeats.delete(socket.sessionId);
            const now = Date.now();
            db.prepare('UPDATE admin_profiles SET last_seen = ? WHERE id = ?').run(now, socket.sessionId);
            io.emit('presence_update', { type: 'admin', id: socket.sessionId, status: 'offline', last_seen: now });
          }
        }
      }

      socket.sessionType = type;
      socket.sessionId = parsedId;
      socket.isAppForeground = true;
      activeSockets.set(socket.id, { type, id: parsedId });

      const now = Date.now();
      if (type === 'user') {
        socket.join(`user_${parsedId}`);
        db.prepare('UPDATE users SET last_active = CURRENT_TIMESTAMP, last_seen = ? WHERE id = ?').run(now, parsedId);
      } else if (type === 'admin') {
        socket.join('admin_panel');
        if (!onlineAdmins.has(parsedId)) onlineAdmins.set(parsedId, new Set());
        onlineAdmins.get(parsedId).add(socket.id);
        adminHeartbeats.set(parsedId, now);
        db.prepare('UPDATE admin_profiles SET last_seen = ? WHERE id = ?').run(now, parsedId);
      }

      io.emit('presence_update', { type, id: parsedId, status: 'online', last_seen: now });
    });

    // Admin Heartbeat keeps persona reliably marked Online
    socket.on('admin_heartbeat', ({ profile_id }) => {
      const pid = parseInt(profile_id);
      if (!pid) return;
      const now = Date.now();
      adminHeartbeats.set(pid, now);
      if (!onlineAdmins.has(pid)) onlineAdmins.set(pid, new Set());
      onlineAdmins.get(pid).add(socket.id);
    });

    socket.on('app_state', ({ is_foreground }) => {
      socket.isAppForeground = !!is_foreground;
    });

    // 2. Join & Leave Conversation Rooms
    socket.on('join_conversation', ({ conversation_id }) => {
      const cid = parseInt(conversation_id);
      const room = `conversation_${cid}`;
      socket.join(room);

      const now = Date.now();
      const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(cid);
      if (conv) {
        const senderTypeToMark = socket.sessionType === 'user' ? 'admin' : 'user';
        db.prepare(`
          UPDATE messages SET delivered_at = COALESCE(delivered_at, ?) 
          WHERE conversation_id = ? AND sender_type = ? AND delivered_at IS NULL
        `).run(now, cid, senderTypeToMark);

        io.to(room).emit('messages_delivered', { conversation_id: cid, delivered_at: now });

        // Immediately push Persona's current Online/Offline status to the user opening the chat
        if (socket.sessionType === 'user') {
          const persona = db.prepare('SELECT last_seen FROM admin_profiles WHERE id = ?').get(conv.admin_profile_id);
          const isOnline = io.isAdminOnline(conv.admin_profile_id);
          socket.emit('presence_update', {
            type: 'admin',
            id: conv.admin_profile_id,
            status: isOnline ? 'online' : 'offline',
            last_seen: persona ? persona.last_seen : now
          });
        }
      }
    });

    socket.on('leave_conversation', ({ conversation_id }) => {
      socket.leave(`conversation_${conversation_id}`);
    });

    // 3. Group Rooms
    socket.on('join_group', ({ group_id }) => socket.join(`group_${group_id}`));
    socket.on('leave_group', ({ group_id }) => socket.leave(`group_${group_id}`));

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

      io.to(`conversation_${conversation_id}`).emit('messages_seen', { conversation_id: parseInt(conversation_id), seen_at: now });
    });

    // 5. Typing Indicator (Delivered to both room and user personal socket)
    socket.on('typing', ({ conversation_id, is_typing }) => {
      const cid = parseInt(conversation_id);
      const typing = !!is_typing;

      if (typing) {
        typingStates.set(cid, { sender_type: socket.sessionType, expires_at: Date.now() + 4000 });
      } else {
        typingStates.delete(cid);
      }

      const payload = {
        conversation_id: cid,
        sender_type: socket.sessionType,
        sender_id: socket.sessionId,
        is_typing: typing
      };

      const conv = db.prepare('SELECT app_user_id FROM conversations WHERE id = ?').get(cid);
      if (socket.sessionType === 'admin' && conv) {
        socket.to(`conversation_${cid}`).to(`user_${conv.app_user_id}`).emit('user_typing', payload);
      } else {
        socket.to(`conversation_${cid}`).to('admin_panel').emit('user_typing', payload);
      }
    });

    // 6. Disconnect
    socket.on('disconnect', () => {
      const meta = activeSockets.get(socket.id);
      if (meta) {
        const now = Date.now();
        if (meta.type === 'user') {
          db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now, meta.id);
          io.emit('presence_update', { type: 'user', id: meta.id, status: 'offline', last_seen: now });
        } else if (meta.type === 'admin') {
          const set = onlineAdmins.get(meta.id);
          if (set) {
            set.delete(socket.id);
            if (set.size === 0) {
              onlineAdmins.delete(meta.id);
              adminHeartbeats.delete(meta.id);
              db.prepare('UPDATE admin_profiles SET last_seen = ? WHERE id = ?').run(now, meta.id);
              io.emit('presence_update', { type: 'admin', id: meta.id, status: 'offline', last_seen: now });
            }
          }
        }
        activeSockets.delete(socket.id);
      }
    });
  });

  return io;
}

module.exports = { initSocket };

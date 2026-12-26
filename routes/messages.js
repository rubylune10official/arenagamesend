const express = require('express');
const router = express.Router();
const db = require('../database');
const { uploadAudio } = require('../middleware/upload');
const { sendNotificationToUser } = require('../services/notificationService');

// Helper: Dispatch Instagram-style notification when Admin Persona sends a message
function notifyUserIfAway(io, conv, senderId, messageType, messageText) {
    const isViewing = io && typeof io.isUserActivelyViewing === 'function'
        ? io.isUserActivelyViewing(conv.id, conv.app_user_id)
        : false;

    if (isViewing) return; // User is currently looking inside this chat screen

    const persona = db.prepare('SELECT display_name FROM admin_profiles WHERE id = ?').get(senderId);
    const personaName = persona ? persona.display_name : 'Arena Chat';

    let notifBody = messageText && messageText.trim() ? messageText.trim() : 'Sent you a message';
    if (messageType === 'photo') notifBody = 'Sent you a photo 📷';
    else if (messageType === 'video') notifBody = 'Sent you a video 🎥';
    else if (messageType === 'audio') notifBody = 'Sent a voice message 🎤';
    else if (messageType === 'td_card') notifBody = 'Started Truth or Dare 🎲';

    sendNotificationToUser(conv.app_user_id, personaName, notifBody, {
        type: 'chat_message',
        conversation_id: conv.id,
        admin_profile_id: senderId,
        profile_name: personaName,
    });
}

// 1. Send Text / Photo / Video / T&D Card Message
router.post('/send', (req, res) => {
    const { conversation_id, sender_type, sender_id, message_type, message_text, media_id, td_payload } = req.body;

    if (!conversation_id || !sender_type || !sender_id) {
        return res.status(400).json({ error: 'conversation_id, sender_type, and sender_id are required' });
    }

    const conv = db.prepare("SELECT * FROM conversations WHERE id = ?").get(conversation_id);
    if (!conv) return res.status(404).json({ error: 'Conversation does not exist.' });

    const now = Date.now();
    const expiresAt = now + (24 * 60 * 60 * 1000);
    const type = message_type || 'text';

    const insert = db.prepare(`
    INSERT INTO messages (conversation_id, sender_type, sender_id, message_type, message_text, media_id, td_payload, sent_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
        conversation_id,
        sender_type,
        sender_id,
        type,
        message_text || null,
        media_id || null,
        td_payload ? (typeof td_payload === 'string' ? td_payload : JSON.stringify(td_payload)) : null,
        now,
        expiresAt
    );

    db.prepare("UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(conversation_id);

    const message = {
        id: insert.lastInsertRowid,
        conversation_id: parseInt(conversation_id),
        sender_type,
        sender_id: parseInt(sender_id),
        message_type: type,
        message_text: message_text || null,
        media_id: media_id || null,
        audio_url: '',
        td_payload: td_payload || null,
        sent_at: now,
        expires_at: expiresAt
    };

    const io = req.app.get('io');
    if (io) io.to(`conversation_${conversation_id}`).emit('new_message', message);

    if (sender_type === 'admin') {
        notifyUserIfAway(io, conv, sender_id, type, message_text);
    }

    return res.status(201).json(message);
});

// 2. Send Voice / Audio Message
router.post('/send-audio', uploadAudio, (req, res) => {
    const { conversation_id, sender_type, sender_id } = req.body;
    if (!req.file) return res.status(400).json({ error: 'Audio file is required.' });
    if (!conversation_id || !sender_type || !sender_id) {
        return res.status(400).json({ error: 'conversation_id, sender_type, and sender_id are required.' });
    }

    const conv = db.prepare("SELECT * FROM conversations WHERE id = ?").get(conversation_id);
    if (!conv) return res.status(404).json({ error: 'Conversation does not exist.' });

    const audioUrl = `/uploads/audio/${req.file.filename}`;
    const now = Date.now();
    const expiresAt = now + (24 * 60 * 60 * 1000);

    try {
        const insert = db.prepare(`
      INSERT INTO messages (conversation_id, sender_type, sender_id, message_type, message_text, audio_url, sent_at, expires_at)
      VALUES (?, ?, ?, 'audio', 'Voice message', ?, ?, ?)
    `).run(conversation_id, sender_type, sender_id, audioUrl, now, expiresAt);

        db.prepare("UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(conversation_id);

        const message = {
            id: insert.lastInsertRowid,
            conversation_id: parseInt(conversation_id),
            sender_type,
            sender_id: parseInt(sender_id),
            message_type: 'audio',
            message_text: 'Voice message',
            audio_url: audioUrl,
            sent_at: now,
            expires_at: expiresAt
        };

        const io = req.app.get('io');
        if (io) io.to(`conversation_${conversation_id}`).emit('new_message', message);

        if (sender_type === 'admin') {
            notifyUserIfAway(io, conv, sender_id, 'audio', 'Voice message');
        }

        return res.status(201).json(message);
    } catch (err) {
        console.error('[Send Audio Error]', err);
        return res.status(500).json({ error: 'Failed to save audio message: ' + err.message });
    }
});

// 3. Fetch Conversations for Persona
router.get('/conversations', (req, res) => {
    const profileId = parseInt(req.query.profile_id);
    if (!profileId) return res.status(400).json({ error: 'profile_id is required' });
    const now = Date.now();

    try {
        const conversations = db.prepare(`
      SELECT 
        c.id AS id,
        u.id AS user_id,
        u.username AS username,
        u.status AS user_status,
        (SELECT m.message_text FROM messages m 
         WHERE m.conversation_id = c.id AND m.expires_at > ? 
         ORDER BY m.sent_at DESC LIMIT 1) AS last_message,
        (SELECT m.sent_at FROM messages m 
         WHERE m.conversation_id = c.id AND m.expires_at > ? 
         ORDER BY m.sent_at DESC LIMIT 1) AS last_message_time,
        (SELECT COUNT(m.id) FROM messages m 
         WHERE m.conversation_id = c.id AND m.sender_type = 'user' AND m.seen_at IS NULL AND m.expires_at > ?) AS unread_count
      FROM conversations c
      JOIN users u ON c.app_user_id = u.id
      WHERE c.admin_profile_id = ?
      ORDER BY unread_count DESC, c.updated_at DESC
    `).all(now, now, now, profileId);

        return res.json(conversations);
    } catch (err) {
        return res.status(500).json({ error: err.message });
    }
});

// 4. Fetch Active Messages (Auto-unlocks media for Premium Users)
router.get('/:conversation_id', (req, res) => {
    const { conversation_id } = req.params;
    const now = Date.now();

    try {
        const userRow = db.prepare(`
      SELECT u.is_premium, u.premium_expires_at 
      FROM conversations c 
      JOIN users u ON c.app_user_id = u.id 
      WHERE c.id = ?
    `).get(conversation_id);

        const isUserPremium = userRow && userRow.is_premium === 1 && userRow.premium_expires_at > now;

        const messages = db.prepare(`
      SELECT 
        m.id, m.conversation_id, m.sender_type, m.sender_id,
        m.message_type, m.message_text, m.media_id, m.audio_url,
        m.td_payload, m.sent_at, m.delivered_at, m.seen_at, m.expires_at,
        COALESCE(NULLIF(med.file_url, ''), med.file_path, '') AS file_url,
        COALESCE(NULLIF(med.file_path, ''), med.file_url, '') AS file_path,
        COALESCE(NULLIF(med.thumbnail_url, ''), med.blurred_preview_url, '') AS thumbnail_url,
        COALESCE(NULLIF(med.blurred_preview_url, ''), med.thumbnail_url, '') AS blurred_preview_url,
        med.required_ads, med.media_type AS actual_media_type,
        mu.completed_ads, mu.unlock_status
      FROM messages m
      LEFT JOIN media med ON m.media_id = med.id
      LEFT JOIN media_unlocks mu ON med.id = mu.media_id
      WHERE m.conversation_id = ? AND m.expires_at > ?
      ORDER BY m.sent_at ASC
    `).all(conversation_id, now);

        // Premium users get all media unlocked with 0 ads
        if (isUserPremium) {
            messages.forEach(m => {
                if (m.media_id) {
                    m.required_ads = 0;
                    m.unlock_status = 'unlocked';
                }
            });
        }

        return res.json(messages);
    } catch (err) {
        return res.status(500).json({ error: err.message });
    }
});

// 5. Mark Read
router.put('/:conversation_id/read', (req, res) => {
    const { conversation_id } = req.params;
    const { reader_type } = req.body;
    const now = Date.now();
    const targetSenderType = reader_type === 'user' ? 'admin' : 'user';

    db.prepare(`
    UPDATE messages SET seen_at = ? 
    WHERE conversation_id = ? AND sender_type = ? AND seen_at IS NULL
  `).run(now, conversation_id, targetSenderType);

    const io = req.app.get('io');
    if (io) io.to(`conversation_${conversation_id}`).emit('messages_marked_seen', { conversation_id: parseInt(conversation_id), seen_at: now });

    return res.json({ success: true, seen_at: now });
});

module.exports = router;
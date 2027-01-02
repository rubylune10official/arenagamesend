const express = require('express');
const router = express.Router();
const db = require('../database');
const { uploadAudio } = require('../middleware/upload');
const { sendNotificationToUser } = require('../services/notificationService');
const { triggerPersonaAutoReply } = require('../services/autoReplyService');

function dispatchPersonaPushNotification(conv, senderId, messageType, messageText) {
  const persona = db.prepare('SELECT display_name, profile_picture FROM admin_profiles WHERE id = ?').get(senderId);
  const personaName = persona ? persona.display_name : 'Arena Chat';

  let notifBody = messageText && messageText.trim() ? messageText.trim() : 'Sent you a message';
  if (messageType === 'photo') notifBody = 'Sent you a photo 📷';
  else if (messageType === 'video') notifBody = 'Sent you a video 🎥';
  else if (messageType === 'audio') notifBody = 'Sent a voice message 🎤';

  sendNotificationToUser(conv.app_user_id, personaName, notifBody, {
    type: 'chat_message',
    conversation_id: conv.id,
    admin_profile_id: senderId,
    profile_name: personaName,
    image_url: persona ? persona.profile_picture : '',
  });
}

// 1. Send Text / Photo / Video Message
router.post('/send', (req, res) => {
  const { conversation_id, sender_type, sender_id, message_type, message_text, media_id } = req.body;

  if (!conversation_id || !sender_type || !sender_id) {
    return res.status(400).json({ error: 'conversation_id, sender_type, and sender_id are required' });
  }

  const conv = db.prepare("SELECT * FROM conversations WHERE id = ?").get(conversation_id);
  if (!conv) return res.status(404).json({ error: 'Conversation does not exist.' });

  const now = Date.now();
  const expiresAt = now + (24 * 60 * 60 * 1000);
  const type = message_type || 'text';

  const insert = db.prepare(`
    INSERT INTO messages (conversation_id, sender_type, sender_id, message_type, message_text, media_id, sent_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    conversation_id,
    sender_type,
    sender_id,
    type,
    message_text || null,
    media_id || null,
    now,
    expiresAt
  );

  db.prepare("UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(conversation_id);

  // Enrich payload with media fields so real-time bubbles render immediately
  let mediaExtras = {};
  if (media_id) {
    const med = db.prepare('SELECT * FROM media WHERE id = ?').get(media_id);
    const unlock = db.prepare('SELECT * FROM media_unlocks WHERE media_id = ? AND user_id = ?').get(media_id, conv.app_user_id);
    const userRow = db.prepare('SELECT is_premium, premium_expires_at FROM users WHERE id = ?').get(conv.app_user_id);
    const isPremium = userRow && userRow.is_premium === 1 && userRow.premium_expires_at > now;

    if (med) {
      mediaExtras = {
        file_url: med.file_url || med.file_path || '',
        file_path: med.file_path || med.file_url || '',
        thumbnail_url: med.thumbnail_url || med.blurred_preview_url || '',
        blurred_preview_url: med.blurred_preview_url || med.thumbnail_url || '',
        required_ads: isPremium ? 0 : (med.required_ads || 0),
        actual_media_type: med.media_type,
        completed_ads: unlock ? unlock.completed_ads : 0,
        unlock_status: isPremium || med.required_ads === 0 ? 'unlocked' : (unlock ? unlock.unlock_status : 'locked')
      };
    }
  }

  const message = {
    id: insert.lastInsertRowid,
    conversation_id: parseInt(conversation_id),
    sender_type,
    sender_id: parseInt(sender_id),
    message_type: type,
    message_text: message_text || null,
    media_id: media_id || null,
    audio_url: '',
    sent_at: now,
    expires_at: expiresAt,
    ...mediaExtras
  };

  const io = req.app.get('io');
  if (io) {
    if (sender_type === 'admin' && typeof io.clearTyping === 'function') {
      io.clearTyping(conversation_id);
    }
    io.to(`conversation_${conversation_id}`)
      .to(`user_${conv.app_user_id}`)
      .to('admin_panel')
      .emit('new_message', message);
  }

  if (sender_type === 'admin') {
    dispatchPersonaPushNotification(conv, sender_id, type, message_text);
  } else if (sender_type === 'user') {
    triggerPersonaAutoReply(io, conv);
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
    if (io) {
      if (sender_type === 'admin' && typeof io.clearTyping === 'function') {
        io.clearTyping(conversation_id);
      }
      io.to(`conversation_${conversation_id}`)
        .to(`user_${conv.app_user_id}`)
        .to('admin_panel')
        .emit('new_message', message);
    }

    if (sender_type === 'admin') {
      dispatchPersonaPushNotification(conv, sender_id, 'audio', 'Voice message');
    } else if (sender_type === 'user') {
      triggerPersonaAutoReply(io, conv);
    }

    return res.status(201).json(message);
  } catch (err) {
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

// 4A. Real-Time Sync Endpoint (Typing, Online Status, Seen & New Messages)
router.get('/:conversation_id/sync', (req, res) => {
  const conversation_id = parseInt(req.params.conversation_id);
  const after_id = parseInt(req.query.after_id) || 0;
  const now = Date.now();

  try {
    const conv = db.prepare(`
      SELECT c.*, u.is_premium, u.premium_expires_at, p.last_seen AS persona_last_seen
      FROM conversations c
      JOIN users u ON c.app_user_id = u.id
      JOIN admin_profiles p ON c.admin_profile_id = p.id
      WHERE c.id = ?
    `).get(conversation_id);

    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    const isUserPremium = conv.is_premium === 1 && conv.premium_expires_at > now;

    const newMessages = db.prepare(`
      SELECT 
        m.id, m.conversation_id, m.sender_type, m.sender_id,
        m.message_type, m.message_text, m.media_id, m.audio_url,
        m.sent_at, m.delivered_at, m.seen_at, m.expires_at,
        COALESCE(NULLIF(med.file_url, ''), med.file_path, '') AS file_url,
        COALESCE(NULLIF(med.file_path, ''), med.file_url, '') AS file_path,
        COALESCE(NULLIF(med.thumbnail_url, ''), med.blurred_preview_url, '') AS thumbnail_url,
        COALESCE(NULLIF(med.blurred_preview_url, ''), med.thumbnail_url, '') AS blurred_preview_url,
        med.required_ads, med.media_type AS actual_media_type,
        mu.completed_ads, mu.unlock_status
      FROM messages m
      LEFT JOIN media med ON m.media_id = med.id
      LEFT JOIN media_unlocks mu ON med.id = mu.media_id
      WHERE m.conversation_id = ? AND m.id > ? AND m.expires_at > ?
      ORDER BY m.sent_at ASC
    `).all(conversation_id, after_id, now);

    if (isUserPremium) {
      newMessages.forEach(m => {
        if (m.media_id) {
          m.required_ads = 0;
          m.unlock_status = 'unlocked';
        }
      });
    }

    const seenIds = db.prepare(`
      SELECT id FROM messages 
      WHERE conversation_id = ? AND sender_type = 'user' AND seen_at IS NOT NULL AND expires_at > ?
    `).all(conversation_id, now).map(r => r.id);

    const io = req.app.get('io');
    const partnerOnline = io && typeof io.isAdminOnline === 'function' ? io.isAdminOnline(conv.admin_profile_id) : false;
    const partnerTyping = io && typeof io.isAdminTyping === 'function' ? io.isAdminTyping(conversation_id) : false;

    return res.json({
      messages: newMessages,
      partner_online: partnerOnline,
      partner_last_seen: conv.persona_last_seen || 0,
      partner_typing: partnerTyping,
      seen_ids: seenIds
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 4B. Fetch Active Messages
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
        m.sent_at, m.delivered_at, m.seen_at, m.expires_at,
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

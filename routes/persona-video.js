const express = require('express');
const router = express.Router();
const db = require('../database');
const { verifyAdmin } = require('../middleware/auth');
const { sendNotificationToUser } = require('../services/notificationService');

// 1. Get Personas with Total Chat Users Count
router.get('/personas-stats', verifyAdmin, (req, res) => {
  try {
    const personas = db.prepare(`
      SELECT p.id, p.display_name, p.username, p.profile_picture, p.status,
        (SELECT COUNT(*) FROM conversations c WHERE c.admin_profile_id = p.id) AS total_chat_users
      FROM admin_profiles p
      WHERE p.status = 'active'
      ORDER BY p.id ASC
    `).all();
    return res.json(personas);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 2. Broadcast Video to ALL Users Who Ever Chatted With Selected Persona(s)
router.post('/broadcast', verifyAdmin, (req, res) => {
  const { persona_ids, video_url, caption, required_ads } = req.body;

  if (!Array.isArray(persona_ids) || persona_ids.length === 0) {
    return res.status(400).json({ error: 'Please select at least one persona.' });
  }
  if (!video_url || !video_url.trim()) {
    return res.status(400).json({ error: 'Video link URL is required.' });
  }

  const adsCount = Math.min(Math.max(parseInt(required_ads) || 0, 0), 10);
  const placeholders = persona_ids.map(() => '?').join(',');
  const cleanUrl = video_url.trim();
  const now = Date.now();
  const expiresAt = now + (24 * 60 * 60 * 1000);

  try {
    // Find all conversations for selected personas
    const conversations = db.prepare(`
      SELECT c.id AS conv_id, c.app_user_id, c.admin_profile_id, p.display_name AS persona_name,
             u.is_premium, u.premium_expires_at
      FROM conversations c
      JOIN admin_profiles p ON c.admin_profile_id = p.id
      JOIN users u ON c.app_user_id = u.id
      WHERE c.admin_profile_id IN (${placeholders}) AND u.status = 'active'
    `).all(...persona_ids);

    if (conversations.length === 0) {
      return res.json({ success: true, sent_count: 0, message: 'No users have chatted with the selected persona(s) yet.' });
    }

    const io = req.app.get('io');
    const dispatchedPayloads = [];

    const tx = db.transaction(() => {
      const insertMedia = db.prepare(`
        INSERT INTO media (conversation_id, sender_profile_id, recipient_user_id, media_type, file_path, file_url, blurred_preview_url, thumbnail_url, required_ads)
        VALUES (?, ?, ?, 'video', ?, ?, '/uploads/video_placeholder.png', '/uploads/video_placeholder.png', ?)
      `);
      const insertUnlock = db.prepare(`
        INSERT INTO media_unlocks (media_id, user_id, completed_ads, unlock_status)
        VALUES (?, ?, 0, ?)
      `);
      const insertMsg = db.prepare(`
        INSERT INTO messages (conversation_id, sender_type, sender_id, message_type, message_text, media_id, sent_at, expires_at)
        VALUES (?, 'admin', ?, 'video', ?, ?, ?, ?)
      `);
      const updateConv = db.prepare("UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?");

      for (const conv of conversations) {
        const isPremium = conv.is_premium === 1 && conv.premium_expires_at > now;
        const effectiveAds = isPremium ? 0 : adsCount;
        const msgText = caption && caption.trim()
          ? caption.trim()
          : (effectiveAds > 0 ? `Locked Video (${effectiveAds} Ads to unlock)` : 'Sent you a video');

        const mRes = insertMedia.run(conv.conv_id, conv.admin_profile_id, conv.app_user_id, cleanUrl, cleanUrl, adsCount);
        const mediaId = mRes.lastInsertRowid;

        insertUnlock.run(mediaId, conv.app_user_id, effectiveAds === 0 ? 'unlocked' : 'locked');
        const msgRes = insertMsg.run(conv.conv_id, conv.admin_profile_id, msgText, mediaId, now, expiresAt);
        updateConv.run(conv.conv_id);

        dispatchedPayloads.push({
          conv,
          message: {
            id: msgRes.lastInsertRowid,
            conversation_id: conv.conv_id,
            sender_type: 'admin',
            sender_id: conv.admin_profile_id,
            message_type: 'video',
            actual_media_type: 'video',
            message_text: msgText,
            media_id: mediaId,
            file_url: cleanUrl,
            file_path: cleanUrl,
            required_ads: effectiveAds,
            unlock_status: effectiveAds === 0 ? 'unlocked' : 'locked',
            completed_ads: 0,
            sent_at: now,
            expires_at: expiresAt
          }
        });
      }
    });

    tx();

    // Emit Socket.IO events & send FCM notifications
    for (const item of dispatchedPayloads) {
      if (io) {
        io.to(`conversation_${item.conv.conv_id}`).emit('new_message', item.message);
      }

      const isViewing = io && typeof io.isUserActivelyViewing === 'function'
        ? io.isUserActivelyViewing(item.conv.conv_id, item.conv.app_user_id)
        : false;

      if (!isViewing) {
        sendNotificationToUser(item.conv.app_user_id, item.conv.persona_name, 'Sent you an exclusive video 🎥', {
          type: 'chat_message',
          conversation_id: item.conv.conv_id,
          admin_profile_id: item.conv.admin_profile_id,
          profile_name: item.conv.persona_name
        });
      }
    }

    return res.json({
      success: true,
      sent_count: dispatchedPayloads.length,
      message: `Video sent to ${dispatchedPayloads.length} user chats!`
    });
  } catch (err) {
    console.error('[Persona Video Broadcast Error]', err);
    return res.status(500).json({ error: 'Broadcast failed: ' + err.message });
  }
});

module.exports = router;

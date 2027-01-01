const db = require('../database');
const { sendNotificationToUser } = require('./notificationService');

/**
 * Triggers automatic video/photo reply when a mobile user messages an enabled persona
 */
function triggerPersonaAutoReply(io, conversation) {
  if (!conversation || !conversation.admin_profile_id) return;

  const persona = db.prepare(`
    SELECT id, display_name, auto_reply_enabled, auto_reply_folder_id 
    FROM admin_profiles 
    WHERE id = ? AND status = 'active'
  `).get(conversation.admin_profile_id);

  if (!persona) {
    console.log(`[AutoReply] Skipped: Persona #${conversation.admin_profile_id} not found or inactive.`);
    return;
  }

  if (Number(persona.auto_reply_enabled) !== 1 || !persona.auto_reply_folder_id) {
    console.log(`[AutoReply] Skipped for ${persona.display_name}: enabled=${persona.auto_reply_enabled}, folder=${persona.auto_reply_folder_id}`);
    return;
  }

  const folderItems = db.prepare(`
    SELECT * FROM folder_items WHERE folder_id = ?
  `).all(persona.auto_reply_folder_id);

  if (folderItems.length === 0) {
    console.log(`[AutoReply] Skipped: Folder #${persona.auto_reply_folder_id} is empty.`);
    return;
  }

  // Smart selection: Prefer items not already sent in this active conversation
  const now = Date.now();
  const sentUrls = db.prepare(`
    SELECT DISTINCT COALESCE(NULLIF(med.file_url, ''), med.file_path) AS url
    FROM messages m
    JOIN media med ON m.media_id = med.id
    WHERE m.conversation_id = ? AND m.expires_at > ?
  `).all(conversation.id, now).map(r => r.url);

  const unseenItems = folderItems.filter(item => !sentUrls.includes(item.file_url));
  const pool = unseenItems.length > 0 ? unseenItems : folderItems;
  const chosenItem = pool[Math.floor(Math.random() * pool.length)];

  // Dispatch after a brief 1.2s natural delay
  setTimeout(() => {
    try {
      const sendTime = Date.now();
      const expiresAt = sendTime + (24 * 60 * 60 * 1000);
      const isVideo = chosenItem.item_type === 'video';

      // Check user's premium status
      const userRow = db.prepare('SELECT is_premium, premium_expires_at FROM users WHERE id = ?').get(conversation.app_user_id);
      const isPremium = userRow && userRow.is_premium === 1 && userRow.premium_expires_at > sendTime;
      const effectiveAds = isPremium ? 0 : (chosenItem.required_ads || 0);

      const previewUrl = isVideo
        ? (chosenItem.thumbnail_url || '/uploads/video_placeholder.png')
        : chosenItem.file_url;

      // 1. Insert Media record
      const insertMedia = db.prepare(`
        INSERT INTO media (conversation_id, sender_profile_id, recipient_user_id, media_type, file_path, file_url, blurred_preview_url, thumbnail_url, required_ads)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        conversation.id,
        persona.id,
        conversation.app_user_id,
        chosenItem.item_type,
        chosenItem.file_url,
        chosenItem.file_url,
        previewUrl,
        previewUrl,
        chosenItem.required_ads || 0
      );

      const mediaId = insertMedia.lastInsertRowid;

      // 2. Initialize Media Unlock Ledger
      db.prepare(`
        INSERT INTO media_unlocks (media_id, user_id, completed_ads, unlock_status)
        VALUES (?, ?, 0, ?)
      `).run(mediaId, conversation.app_user_id, effectiveAds === 0 ? 'unlocked' : 'locked');

      // 3. Insert Message record
      const msgText = chosenItem.title && chosenItem.title.trim()
        ? chosenItem.title.trim()
        : (effectiveAds > 0
            ? `Locked ${isVideo ? 'Video' : 'Photo'} (${effectiveAds} Ads to unlock)`
            : (isVideo ? 'Sent a video' : 'Sent a photo'));

      const insertMsg = db.prepare(`
        INSERT INTO messages (conversation_id, sender_type, sender_id, message_type, message_text, media_id, sent_at, expires_at)
        VALUES (?, 'admin', ?, ?, ?, ?, ?, ?)
      `).run(conversation.id, persona.id, chosenItem.item_type, msgText, mediaId, sendTime, expiresAt);

      db.prepare("UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(conversation.id);

      const messagePayload = {
        id: insertMsg.lastInsertRowid,
        conversation_id: conversation.id,
        sender_type: 'admin',
        sender_id: persona.id,
        message_type: chosenItem.item_type,
        actual_media_type: chosenItem.item_type,
        message_text: msgText,
        media_id: mediaId,
        file_url: chosenItem.file_url,
        file_path: chosenItem.file_url,
        thumbnail_url: previewUrl,
        blurred_preview_url: previewUrl,
        required_ads: effectiveAds,
        unlock_status: effectiveAds === 0 ? 'unlocked' : 'locked',
        completed_ads: 0,
        sent_at: sendTime,
        expires_at: expiresAt
      };

      // 4. Broadcast via Socket.IO to chat room, user room, and admin panel
      if (io) {
        io.to(`conversation_${conversation.id}`)
          .to(`user_${conversation.app_user_id}`)
          .to('admin_panel')
          .emit('new_message', messagePayload);
      }

      console.log(`[AutoReply] ${persona.display_name} sent ${chosenItem.item_type} (Media #${mediaId}) to User #${conversation.app_user_id}`);

      // 5. Send Push Notification
      const notifBody = isVideo ? 'Sent you a video 🎥' : 'Sent you a photo 📷';
      sendNotificationToUser(conversation.app_user_id, persona.display_name, notifBody, {
        type: 'chat_message',
        conversation_id: conversation.id,
        admin_profile_id: persona.id,
        profile_name: persona.display_name
      });
    } catch (err) {
      console.error('[AutoReply Error]', err);
    }
  }, 1200);
}

module.exports = { triggerPersonaAutoReply };

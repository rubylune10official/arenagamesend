const db = require('../database');
const { sendNotificationToUser } = require('./notificationService');

/**
 * Triggers sequential auto-reply (Text, Photo, or Video) when a mobile user messages an enabled persona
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

  // Fetch all folder items in exact creation order (#1, #2, #3...)
  const folderItems = db.prepare(`
    SELECT * FROM folder_items WHERE folder_id = ? ORDER BY id ASC
  `).all(persona.auto_reply_folder_id);

  if (folderItems.length === 0) {
    console.log(`[AutoReply] Skipped: Folder #${persona.auto_reply_folder_id} is empty.`);
    return;
  }

  // Check which items from this folder were already sent to this conversation
  const sentItemIds = new Set(
    db.prepare('SELECT folder_item_id FROM auto_reply_logs WHERE conversation_id = ?')
      .all(conversation.id)
      .map(r => r.folder_item_id)
  );

  // Pick the next unsent item in order
  let chosenItem = folderItems.find(item => !sentItemIds.has(item.id));

  // If all items in the folder have already been sent, reset logs for this conversation and start from #1
  if (!chosenItem) {
    db.prepare('DELETE FROM auto_reply_logs WHERE conversation_id = ?').run(conversation.id);
    chosenItem = folderItems[0];
  }

  setTimeout(() => {
    try {
      const sendTime = Date.now();
      const expiresAt = sendTime + (24 * 60 * 60 * 1000);

      // Record that this folder item was sent
      db.prepare('INSERT INTO auto_reply_logs (conversation_id, folder_item_id, sent_at) VALUES (?, ?, ?)')
        .run(conversation.id, chosenItem.id, sendTime);

      // CASE 1: TEXT MESSAGE ITEM
      if (chosenItem.item_type === 'text') {
        const msgText = chosenItem.title || 'Hi!';
        const insertMsg = db.prepare(`
          INSERT INTO messages (conversation_id, sender_type, sender_id, message_type, message_text, sent_at, expires_at)
          VALUES (?, 'admin', ?, 'text', ?, ?, ?)
        `).run(conversation.id, persona.id, msgText, sendTime, expiresAt);

        db.prepare("UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(conversation.id);

        const messagePayload = {
          id: insertMsg.lastInsertRowid,
          conversation_id: conversation.id,
          sender_type: 'admin',
          sender_id: persona.id,
          message_type: 'text',
          message_text: msgText,
          media_id: null,
          audio_url: '',
          sent_at: sendTime,
          expires_at: expiresAt
        };

        if (io) {
          io.to(`conversation_${conversation.id}`)
            .to(`user_${conversation.app_user_id}`)
            .to('admin_panel')
            .emit('new_message', messagePayload);
        }

        console.log(`[AutoReply] ${persona.display_name} sent TEXT "${msgText}" to User #${conversation.app_user_id}`);

        sendNotificationToUser(conversation.app_user_id, persona.display_name, msgText, {
          type: 'chat_message',
          conversation_id: conversation.id,
          admin_profile_id: persona.id,
          profile_name: persona.display_name
        });
        return;
      }

      // CASE 2: PHOTO OR VIDEO ITEM
      const isVideo = chosenItem.item_type === 'video';
      const userRow = db.prepare('SELECT is_premium, premium_expires_at FROM users WHERE id = ?').get(conversation.app_user_id);
      const isPremium = userRow && userRow.is_premium === 1 && userRow.premium_expires_at > sendTime;
      const effectiveAds = isPremium ? 0 : (chosenItem.required_ads || 0);

      const previewUrl = isVideo
        ? (chosenItem.thumbnail_url || '/uploads/video_placeholder.png')
        : chosenItem.file_url;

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

      db.prepare(`
        INSERT INTO media_unlocks (media_id, user_id, completed_ads, unlock_status)
        VALUES (?, ?, 0, ?)
      `).run(mediaId, conversation.app_user_id, effectiveAds === 0 ? 'unlocked' : 'locked');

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

      if (io) {
        io.to(`conversation_${conversation.id}`)
          .to(`user_${conversation.app_user_id}`)
          .to('admin_panel')
          .emit('new_message', messagePayload);
      }

      console.log(`[AutoReply] ${persona.display_name} sent ${chosenItem.item_type} (Media #${mediaId}) to User #${conversation.app_user_id}`);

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

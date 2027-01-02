const admin = require('firebase-admin');
const path = require('path');
const fs = require('fs');
const db = require('../database');

const serviceAccountPath = path.resolve(__dirname, '..', process.env.FIREBASE_SERVICE_ACCOUNT || 'firebase-admin.json');

if (fs.existsSync(serviceAccountPath) && !admin.apps.length) {
  try {
    admin.initializeApp({
      credential: admin.credential.cert(require(serviceAccountPath)),
    });
    console.log('[Firebase] Admin SDK initialized successfully.');
  } catch (err) {
    console.error('[Firebase Init Error]', err.message);
  }
}

/**
 * Resolves a relative image path (/uploads/...) into a valid public HTTPS URL for FCM
 */
function resolvePublicImageUrl(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return encodeURI(trimmed);
  }

  const baseUrl = (process.env.PUBLIC_BASE_URL || 'https://api.rubylune.com').replace(/\/+$/, '');
  const cleanPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return encodeURI(`${baseUrl}${cleanPath}`);
}

/**
 * Sends a push notification with Persona / Channel / Group image (falls back to App Icon if none)
 */
async function sendNotificationToUser(userId, title, body, payloadData = {}) {
  const user = db.prepare('SELECT id, username, fcm_token FROM users WHERE id = ?').get(userId);

  db.prepare(`
    INSERT INTO notifications (user_id, notification_type, title, body, reference_id, is_read)
    VALUES (?, ?, ?, ?, ?, 0)
  `).run(
    userId,
    payloadData.type || 'chat_message',
    title,
    body,
    payloadData.conversation_id ? String(payloadData.conversation_id) : null
  );

  if (!user || !user.fcm_token || !user.fcm_token.trim()) {
    console.warn(`[FCM Skipped] User #${userId} has no FCM token saved.`);
    return false;
  }

  if (!admin.apps.length) {
    console.warn('[FCM Skipped] Firebase Admin SDK not initialized.');
    return false;
  }

  const publicImageUrl = resolvePublicImageUrl(payloadData.image_url);

  // Firebase requires every `data` value to be a String
  const stringData = {
    click_action: 'FLUTTER_NOTIFICATION_CLICK',
    avatar_url: publicImageUrl || '',
  };
  for (const [key, value] of Object.entries(payloadData)) {
    if (value !== undefined && value !== null && key !== 'image_url') {
      stringData[key] = String(value);
    }
  }

  try {
    const messagePayload = {
      token: user.fcm_token.trim(),
      notification: {
        title,
        body,
        ...(publicImageUrl ? { imageUrl: publicImageUrl } : {}),
      },
      android: {
        priority: 'high',
        notification: {
          sound: 'default',
          priority: 'max',
          ...(publicImageUrl ? { imageUrl: publicImageUrl } : {}),
        },
      },
      apns: {
        payload: {
          aps: {
            sound: 'default',
            badge: 1,
            ...(publicImageUrl ? { 'mutable-content': 1 } : {}),
          },
        },
        ...(publicImageUrl ? { fcmOptions: { imageUrl: publicImageUrl } } : {}),
      },
      data: stringData,
    };

    const msgId = await admin.messaging().send(messagePayload);
    console.log(`[FCM Sent] To User #${userId} (${user.username}) -> ${msgId}`);
    return true;
  } catch (error) {
    console.error(`[FCM Error] User #${userId}:`, error.message);
    return false;
  }
}

async function broadcastNotificationToAll(title, body, payloadData = {}) {
  const usersWithTokens = db.prepare(`
    SELECT id, fcm_token 
    FROM users 
    WHERE fcm_token IS NOT NULL AND TRIM(fcm_token) != '' AND status = 'active'
  `).all();

  if (usersWithTokens.length === 0) {
    return { successCount: 0, total: 0, message: 'No registered devices with FCM tokens found.' };
  }

  const insertStmt = db.prepare(`
    INSERT INTO notifications (user_id, notification_type, title, body, reference_id, is_read)
    VALUES (?, 'broadcast', ?, ?, ?, 0)
  `);

  db.transaction(() => {
    for (const u of usersWithTokens) {
      insertStmt.run(u.id, title, body, null);
    }
  })();

  if (!admin.apps.length) {
    return { successCount: 0, total: usersWithTokens.length, warning: 'Firebase Admin SDK not loaded.' };
  }

  const publicImageUrl = resolvePublicImageUrl(payloadData.image_url);
  const tokens = usersWithTokens.map(u => u.fcm_token.trim());
  let successCount = 0;

  for (let i = 0; i < tokens.length; i += 500) {
    const batch = tokens.slice(i, i + 500);
    try {
      const response = await admin.messaging().sendEachForMulticast({
        tokens: batch,
        notification: {
          title,
          body,
          ...(publicImageUrl ? { imageUrl: publicImageUrl } : {}),
        },
        android: {
          priority: 'high',
          notification: {
            sound: 'default',
            priority: 'max',
            ...(publicImageUrl ? { imageUrl: publicImageUrl } : {}),
          },
        },
        data: {
          type: 'admin_broadcast',
          avatar_url: publicImageUrl || '',
          click_action: 'FLUTTER_NOTIFICATION_CLICK',
        },
      });
      successCount += response.successCount;
    } catch (err) {
      console.error('[FCM Multicast Error]', err.message);
    }
  }

  return { successCount, total: tokens.length };
}

module.exports = {
  sendNotificationToUser,
  broadcastNotificationToAll,
};

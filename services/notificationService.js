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
 * Sends an Instagram-style push notification to a single user
 */
async function sendNotificationToUser(userId, title, body, payloadData = {}) {
    const user = db.prepare('SELECT fcm_token FROM users WHERE id = ?').get(userId);

    // Save to SQLite notification history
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

    if (!user || !user.fcm_token || !admin.apps.length) return false;

    // CRITICAL: Firebase FCM rejects non-string values in `data`
    const stringData = { click_action: 'FLUTTER_NOTIFICATION_CLICK' };
    for (const [key, value] of Object.entries(payloadData)) {
        if (value !== undefined && value !== null) {
            stringData[key] = String(value);
        }
    }

    try {
        await admin.messaging().send({
            token: user.fcm_token,
            notification: { title, body },
            android: {
                priority: 'high',
                notification: {
                    sound: 'default',
                    defaultSound: true,
                    defaultVibrateTimings: true,
                    priority: 'max',
                    tag: stringData.conversation_id ? `chat_${stringData.conversation_id}` : undefined,
                },
            },
            apns: {
                payload: {
                    aps: {
                        sound: 'default',
                        badge: 1,
                    },
                },
            },
            data: stringData,
        });
        return true;
    } catch (error) {
        console.error(`[FCM Error] Failed sending to user ${userId}:`, error.message);
        return false;
    }
}

/**
 * Broadcasts push notification to ALL users with active FCM tokens
 */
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

    const tokens = usersWithTokens.map(u => u.fcm_token);
    let successCount = 0;

    for (let i = 0; i < tokens.length; i += 500) {
        const batch = tokens.slice(i, i + 500);
        try {
            const response = await admin.messaging().sendEachForMulticast({
                tokens: batch,
                notification: { title, body },
                android: { priority: 'high', notification: { sound: 'default', priority: 'max' } },
                data: { type: 'admin_broadcast', click_action: 'FLUTTER_NOTIFICATION_CLICK' },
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
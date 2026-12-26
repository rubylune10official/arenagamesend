const express = require('express');
const router = express.Router();
const db = require('../database');
const { verifyAdmin } = require('../middleware/auth');
const { broadcastNotificationToAll, sendNotificationToUser } = require('../services/notificationService');

// 1. Mobile App: Register or Update FCM Token
router.post('/save-token', (req, res) => {
    const { user_id, fcm_token } = req.body;
    if (!user_id || !fcm_token) {
        return res.status(400).json({ error: 'user_id and fcm_token are required' });
    }

    try {
        db.prepare('UPDATE users SET fcm_token = ?, last_active = CURRENT_TIMESTAMP WHERE id = ?').run(fcm_token, user_id);
        return res.json({ success: true, message: 'FCM token updated successfully.' });
    } catch (err) {
        return res.status(500).json({ error: err.message });
    }
});

// 2. Admin: Get statistics on users with notification permissions
router.get('/stats', verifyAdmin, (req, res) => {
    try {
        const totalUsers = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
        const tokenUsers = db.prepare("SELECT COUNT(*) AS count FROM users WHERE fcm_token IS NOT NULL AND TRIM(fcm_token) != ''").get().count;
        const sentHistory = db.prepare(`
      SELECT n.*, u.username 
      FROM notifications n 
      LEFT JOIN users u ON n.user_id = u.id 
      ORDER BY n.created_at DESC LIMIT 50
    `).all();

        return res.json({
            total_users: totalUsers,
            notification_enabled_users: tokenUsers,
            history: sentHistory
        });
    } catch (err) {
        return res.status(500).json({ error: err.message });
    }
});

// 3. Admin: Broadcast notification to ALL active users
router.post('/broadcast', verifyAdmin, async (req, res) => {
    const { title, body } = req.body;
    if (!title || !body) {
        return res.status(400).json({ error: 'Title and body are required.' });
    }

    try {
        const result = await broadcastNotificationToAll(title.trim(), body.trim(), { type: 'admin_broadcast' });

        // Also notify active WebSockets
        const io = req.app.get('io');
        if (io) {
            io.emit('channel_notification', { title, body });
        }

        return res.json({ success: true, ...result });
    } catch (err) {
        return res.status(500).json({ error: err.message });
    }
});

module.exports = router;
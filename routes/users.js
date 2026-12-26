const express = require('express');
const router = express.Router();
const db = require('../database');
const { verifyAdmin } = require('../middleware/auth');

// Helper: Auto-expire outdated premium plans
function syncExpiredPremiums() {
  const now = Date.now();
  db.prepare(`
    UPDATE users 
    SET is_premium = 0, premium_plan = NULL, premium_expires_at = 0 
    WHERE is_premium = 1 AND premium_expires_at <= ?
  `).run(now);
}

// 1. Admin: Get all users with live premium status
router.get('/', (req, res) => {
  syncExpiredPremiums();
  const { search } = req.query;

  let query = `
    SELECT u.id, u.username, u.status, u.is_premium, u.premium_plan, u.premium_expires_at,
           u.created_at, u.last_active,
      (SELECT COUNT(*) FROM conversations WHERE app_user_id = u.id) AS active_conversations
    FROM users u
  `;
  const params = [];

  if (search) {
    query += ` WHERE u.username LIKE ?`;
    params.push(`%${search}%`);
  }
  query += ` ORDER BY u.id DESC`;

  try {
    const users = db.prepare(query).all(...params);
    return res.json(users);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 2. Mobile App: Fetch current user's live premium status
router.get('/:id/status', (req, res) => {
  syncExpiredPremiums();
  const user = db.prepare(`
    SELECT id, username, status, is_premium, premium_plan, premium_expires_at 
    FROM users WHERE id = ?
  `).get(req.params.id);

  if (!user) return res.status(404).json({ error: 'User not found' });
  return res.json(user);
});

// 3. Admin: Turn Premium ON (1 Week, 1 Month, 1 Year) or OFF
router.put('/:id/premium', verifyAdmin, (req, res) => {
  const userId = parseInt(req.params.id);
  const { action, plan } = req.body; // action: 'activate' | 'deactivate', plan: '1_week' | '1_month' | '1_year'

  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'User not found' });

  let isPremium = 0;
  let premiumPlan = null;
  let expiresAt = 0;

  if (action === 'activate') {
    const now = Date.now();
    const durations = {
      '1_day': 1 * 24 * 60 * 60 * 1000,
      '1_week': 7 * 24 * 60 * 60 * 1000,
      '1_month': 30 * 24 * 60 * 60 * 1000,
      '1_year': 365 * 24 * 60 * 60 * 1000
    };
    const ms = durations[plan] || durations['1_month'];
    isPremium = 1;
    premiumPlan = plan || '1_month';
    expiresAt = now + ms;
  }

  db.prepare(`
    UPDATE users 
    SET is_premium = ?, premium_plan = ?, premium_expires_at = ? 
    WHERE id = ?
  `).run(isPremium, premiumPlan, expiresAt, userId);

  // Notify mobile client in real-time via Socket.IO so ads hide instantly
  const io = req.app.get('io');
  if (io) {
    io.emit('premium_status_updated', {
      user_id: userId,
      is_premium: isPremium === 1,
      premium_plan: premiumPlan,
      premium_expires_at: expiresAt
    });
  }

  return res.json({
    success: true,
    user_id: userId,
    is_premium: isPremium,
    premium_plan: premiumPlan,
    premium_expires_at: expiresAt
  });
});

// 4. Admin: Block / Unblock User
router.put('/:id/toggle-block', verifyAdmin, (req, res) => {
  const user = db.prepare('SELECT status FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const newStatus = user.status === 'active' ? 'blocked' : 'active';
  db.prepare('UPDATE users SET status = ? WHERE id = ?').run(newStatus, req.params.id);

  return res.json({ id: req.params.id, status: newStatus });
});

module.exports = router;
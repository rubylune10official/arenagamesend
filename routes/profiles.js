const express = require('express');
const router = express.Router();
const db = require('../database');
const { verifyAdmin } = require('../middleware/auth');
const { uploadAvatar } = require('../middleware/upload');

// 1. Get all active personas with unread counts, conversation IDs & Auto-Reply settings
router.get('/', (req, res) => {
  const currentUserId = parseInt(req.query.current_user_id) || 0;
  const now = Date.now();

  try {
    const profiles = db.prepare(`
      SELECT 
        p.id,
        p.display_name,
        p.username,
        p.profile_picture,
        p.bio,
        p.status,
        p.last_seen,
        p.auto_reply_enabled,
        p.auto_reply_folder_id,
        mf.name AS auto_reply_folder_name,
        (SELECT c.id FROM conversations c 
         WHERE c.admin_profile_id = p.id AND c.app_user_id = ? LIMIT 1) AS conversation_id,
        (SELECT m.message_text FROM messages m 
         JOIN conversations c ON m.conversation_id = c.id 
         WHERE c.admin_profile_id = p.id AND c.app_user_id = ? AND m.expires_at > ?
         ORDER BY m.sent_at DESC LIMIT 1) AS last_message,
        (SELECT m.sent_at FROM messages m 
         JOIN conversations c ON m.conversation_id = c.id 
         WHERE c.admin_profile_id = p.id AND c.app_user_id = ? AND m.expires_at > ?
         ORDER BY m.sent_at DESC LIMIT 1) AS last_message_time,
        (SELECT COUNT(m.id) FROM messages m 
         JOIN conversations c ON m.conversation_id = c.id 
         WHERE c.admin_profile_id = p.id AND c.app_user_id = ? AND m.sender_type = 'admin' AND m.seen_at IS NULL AND m.expires_at > ?) AS unread_count
      FROM admin_profiles p
      LEFT JOIN media_folders mf ON p.auto_reply_folder_id = mf.id
      WHERE p.status = 'active'
      ORDER BY p.id ASC
    `).all(currentUserId, currentUserId, now, currentUserId, now, currentUserId, now);

    return res.json(profiles);
  } catch (err) {
    console.error('[Profiles Error]', err);
    return res.status(500).json({ error: 'Failed to fetch profiles: ' + err.message });
  }
});

// 2. Admin: Create a new persona
router.post('/create', verifyAdmin, uploadAvatar, (req, res) => {
  const { display_name, username, bio } = req.body;

  if (!display_name || !username) {
    return res.status(400).json({ error: 'Display name and username are required.' });
  }

  const profilePic = req.file ? `/uploads/avatars/${req.file.filename}` : null;

  try {
    const insert = db.prepare(`
      INSERT INTO admin_profiles (display_name, username, profile_picture, bio, status, last_seen)
      VALUES (?, ?, ?, ?, 'active', ?)
    `).run(display_name.trim(), username.trim().toLowerCase(), profilePic, bio || null, Date.now());

    return res.status(201).json({
      id: insert.lastInsertRowid,
      display_name: display_name.trim(),
      username: username.trim().toLowerCase(),
      profile_picture: profilePic,
      status: 'active'
    });
  } catch (err) {
    return res.status(409).json({ error: 'A profile with this username already exists.' });
  }
});

// 3. Admin: Update persona status, details, or Auto-Reply Folder settings
router.put('/:id', verifyAdmin, (req, res) => {
  const { display_name, bio, status, auto_reply_enabled, auto_reply_folder_id } = req.body;

  try {
    db.prepare(`
      UPDATE admin_profiles 
      SET display_name = COALESCE(?, display_name),
          bio = COALESCE(?, bio),
          status = COALESCE(?, status),
          auto_reply_enabled = COALESCE(?, auto_reply_enabled),
          auto_reply_folder_id = ?
      WHERE id = ?
    `).run(
      display_name || null,
      bio || null,
      status || null,
      auto_reply_enabled !== undefined ? (auto_reply_enabled ? 1 : 0) : null,
      auto_reply_folder_id !== undefined ? (auto_reply_folder_id ? parseInt(auto_reply_folder_id) : null) : null,
      req.params.id
    );

    return res.json({ success: true, message: 'Profile updated successfully.' });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to update profile: ' + err.message });
  }
});

// 4. Open or retrieve an existing conversation (Self-healing foreign keys)
router.post('/conversation/open', (req, res) => {
  let app_user_id = parseInt(req.body.app_user_id);
  const admin_profile_id = parseInt(req.body.admin_profile_id);

  if (!admin_profile_id) {
    return res.status(400).json({ error: 'admin_profile_id is required.' });
  }

  try {
    let user = app_user_id ? db.prepare('SELECT id FROM users WHERE id = ?').get(app_user_id) : null;
    if (!user) {
      const fallbackName = `player_${Date.now().toString().slice(-4)}`;
      const newUser = db.prepare('INSERT INTO users (username) VALUES (?)').run(fallbackName);
      app_user_id = newUser.lastInsertRowid;
    }

    let conv = db.prepare(`
      SELECT * FROM conversations 
      WHERE app_user_id = ? AND admin_profile_id = ?
    `).get(app_user_id, admin_profile_id);

    if (!conv) {
      const insert = db.prepare(`
        INSERT INTO conversations (app_user_id, admin_profile_id)
        VALUES (?, ?)
      `).run(app_user_id, admin_profile_id);

      conv = {
        id: insert.lastInsertRowid,
        app_user_id: app_user_id,
        admin_profile_id: admin_profile_id
      };
    }

    return res.json({
      id: conv.id,
      app_user_id: conv.app_user_id,
      admin_profile_id: conv.admin_profile_id
    });
  } catch (err) {
    console.error('[Open Conversation Error]', err);
    return res.status(500).json({ error: 'Failed to open conversation: ' + err.message });
  }
});

module.exports = router;

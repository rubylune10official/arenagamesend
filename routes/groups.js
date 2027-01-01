const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const db = require('../database');
const { verifyAdmin } = require('../middleware/auth');
const { uploadGroupPhoto, uploadGroupMsgMedia } = require('../middleware/upload');
const { sendNotificationToUser } = require('../services/notificationService');

// ==========================================
// 1. ADMIN & DISCOVERY ROUTES (Static paths first)
// ==========================================

// Admin: List all groups with member & message counts
router.get('/admin/list', verifyAdmin, (req, res) => {
  try {
    const groups = db.prepare(`
      SELECT g.*,
        (SELECT COUNT(*) FROM group_members WHERE group_id = g.id) AS member_count,
        (SELECT COUNT(*) FROM group_messages WHERE group_id = g.id) AS message_count
      FROM groups g
      ORDER BY g.id DESC
    `).all();
    return res.json(groups);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: Create Group + Add Selected Registered Users
router.post('/create', verifyAdmin, uploadGroupPhoto, (req, res) => {
  const { name, description, user_ids } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Group name is required.' });
  }

  const photoUrl = req.file ? `/uploads/groups/${req.file.filename}` : '';
  let parsedUserIds = [];
  try {
    if (user_ids) {
      parsedUserIds = Array.isArray(user_ids) ? user_ids : JSON.parse(user_ids);
    }
  } catch (_) {}

  try {
    let groupId;
    db.transaction(() => {
      const insert = db.prepare(`
        INSERT INTO groups (name, photo_url, description, status)
        VALUES (?, ?, ?, 'active')
      `).run(name.trim(), photoUrl, description ? description.trim() : '');

      groupId = insert.lastInsertRowid;

      if (parsedUserIds.length > 0) {
        const addMember = db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)');
        for (const uid of parsedUserIds) {
          addMember.run(groupId, parseInt(uid));
        }
      }
    })();

    return res.status(201).json({
      id: groupId,
      name: name.trim(),
      photo_url: photoUrl,
      added_users: parsedUserIds.length
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to create group: ' + err.message });
  }
});

// Mobile: Get ONLY groups the current user has joined
router.get('/my-groups', (req, res) => {
  const userId = parseInt(req.query.user_id) || 0;
  if (!userId) return res.json([]);

  try {
    const groups = db.prepare(`
      SELECT g.*,
        (SELECT COUNT(*) FROM group_members WHERE group_id = g.id) AS member_count,
        (SELECT gm.message_text FROM group_messages gm WHERE gm.group_id = g.id ORDER BY gm.created_at DESC LIMIT 1) AS last_message,
        (SELECT gm.message_type FROM group_messages gm WHERE gm.group_id = g.id ORDER BY gm.created_at DESC LIMIT 1) AS last_message_type,
        (SELECT gm.created_at FROM group_messages gm WHERE gm.group_id = g.id ORDER BY gm.created_at DESC LIMIT 1) AS last_message_time
      FROM groups g
      JOIN group_members mem ON g.id = mem.group_id
      WHERE mem.user_id = ? AND g.status = 'active'
      ORDER BY COALESCE(last_message_time, 0) DESC, g.id DESC
    `).all(userId);

    return res.json(groups);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: Delete a Group Message
router.delete('/messages/:msgId', verifyAdmin, (req, res) => {
  const msgId = parseInt(req.params.msgId);
  try {
    const msg = db.prepare('SELECT group_id, media_url FROM group_messages WHERE id = ?').get(msgId);
    if (!msg) return res.status(404).json({ error: 'Message not found.' });

    db.prepare('DELETE FROM group_messages WHERE id = ?').run(msgId);

    if (msg.media_url && msg.media_url.startsWith('/uploads/groups/')) {
      const p = path.resolve(__dirname, '..', msg.media_url.replace(/^\//, ''));
      if (fs.existsSync(p)) try { fs.unlinkSync(p); } catch (_) {}
    }

    const io = req.app.get('io');
    if (io) io.to(`group_${msg.group_id}`).emit('group_message_deleted', { message_id: msgId });

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Mobile: Record Unique View on Group Message
router.post('/messages/:msgId/view', (req, res) => {
  const msgId = parseInt(req.params.msgId);
  const userId = parseInt(req.body.user_id);
  if (!userId) return res.status(400).json({ error: 'user_id required' });

  try {
    const msg = db.prepare('SELECT group_id FROM group_messages WHERE id = ?').get(msgId);
    if (!msg) return res.status(404).json({ error: 'Message not found' });

    db.prepare('INSERT OR IGNORE INTO group_message_views (message_id, user_id) VALUES (?, ?)').run(msgId, userId);
    const count = db.prepare('SELECT COUNT(*) AS c FROM group_message_views WHERE message_id = ?').get(msgId).c;

    const io = req.app.get('io');
    if (io) {
      io.to(`group_${msg.group_id}`).emit('group_message_viewed', { message_id: msgId, views_count: count });
    }

    return res.json({ views_count: count });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Mobile: React to Group Message (like, love, angry)
router.post('/messages/:msgId/react', (req, res) => {
  const msgId = parseInt(req.params.msgId);
  const userId = parseInt(req.body.user_id);
  const { reaction_type } = req.body; // 'like' | 'love' | 'angry'

  if (!userId || !['like', 'love', 'angry'].includes(reaction_type)) {
    return res.status(400).json({ error: 'Valid user_id and reaction_type (like, love, angry) required.' });
  }

  try {
    const msg = db.prepare('SELECT group_id FROM group_messages WHERE id = ?').get(msgId);
    if (!msg) return res.status(404).json({ error: 'Message not found' });

    const existing = db.prepare('SELECT id, reaction_type FROM group_message_reactions WHERE message_id = ? AND user_id = ?').get(msgId, userId);

    let activeReaction = reaction_type;
    if (existing) {
      if (existing.reaction_type === reaction_type) {
        db.prepare('DELETE FROM group_message_reactions WHERE id = ?').run(existing.id);
        activeReaction = null;
      } else {
        db.prepare('UPDATE group_message_reactions SET reaction_type = ? WHERE id = ?').run(reaction_type, existing.id);
      }
    } else {
      db.prepare('INSERT INTO group_message_reactions (message_id, user_id, reaction_type) VALUES (?, ?, ?)').run(msgId, userId, reaction_type);
    }

    const likeCount = db.prepare("SELECT COUNT(*) AS c FROM group_message_reactions WHERE message_id = ? AND reaction_type = 'like'").get(msgId).c;
    const loveCount = db.prepare("SELECT COUNT(*) AS c FROM group_message_reactions WHERE message_id = ? AND reaction_type = 'love'").get(msgId).c;
    const angryCount = db.prepare("SELECT COUNT(*) AS c FROM group_message_reactions WHERE message_id = ? AND reaction_type = 'angry'").get(msgId).c;

    const io = req.app.get('io');
    if (io) {
      io.to(`group_${msg.group_id}`).emit('group_message_reacted', {
        message_id: msgId,
        like_count: likeCount,
        love_count: loveCount,
        angry_count: angryCount
      });
    }

    return res.json({
      user_reaction: activeReaction,
      like_count: likeCount,
      love_count: loveCount,
      angry_count: angryCount
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Mobile: Verify Rewarded Ad for Locked Group Photo/Video
router.post('/messages/:msgId/verify-ad', (req, res) => {
  const msgId = parseInt(req.params.msgId);
  const userId = parseInt(req.body.user_id);

  try {
    const msg = db.prepare('SELECT * FROM group_messages WHERE id = ?').get(msgId);
    if (!msg) return res.status(404).json({ error: 'Message not found' });

    let unlock = db.prepare('SELECT * FROM group_media_unlocks WHERE message_id = ? AND user_id = ?').get(msgId, userId);
    if (!unlock) {
      db.prepare("INSERT INTO group_media_unlocks (message_id, user_id, completed_ads, unlock_status) VALUES (?, ?, 0, 'locked')").run(msgId, userId);
      unlock = { completed_ads: 0, unlock_status: 'locked' };
    }

    const newCompleted = unlock.completed_ads + 1;
    const isNowUnlocked = newCompleted >= (msg.required_ads || 0);

    db.prepare(`
      UPDATE group_media_unlocks SET completed_ads = ?, unlock_status = ?
      WHERE message_id = ? AND user_id = ?
    `).run(newCompleted, isNowUnlocked ? 'unlocked' : 'locked', msgId, userId);

    return res.json({
      completed_ads: newCompleted,
      unlock_status: isNowUnlocked ? 'unlocked' : 'locked'
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 2. SPECIFIC GROUP ROUTES (/:id)
// ==========================================

// Admin: Get all registered users and whether they are in this group
router.get('/:id/members', verifyAdmin, (req, res) => {
  const groupId = parseInt(req.params.id);
  try {
    const users = db.prepare(`
      SELECT u.id, u.username, u.status, u.is_premium,
        (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = ? AND gm.user_id = u.id) AS is_member
      FROM users u
      ORDER BY is_member DESC, u.id DESC
    `).all(groupId);
    return res.json(users);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: Add User(s) to Group
router.post('/:id/members', verifyAdmin, (req, res) => {
  const groupId = parseInt(req.params.id);
  const { user_ids } = req.body;
  if (!Array.isArray(user_ids)) return res.status(400).json({ error: 'user_ids array required' });

  try {
    const addStmt = db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)');
    db.transaction(() => {
      for (const uid of user_ids) addStmt.run(groupId, parseInt(uid));
    })();
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: Remove User from Group
router.delete('/:id/members/:userId', verifyAdmin, (req, res) => {
  try {
    db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(req.params.id, req.params.userId);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Mobile: User Leaves Group
router.post('/:id/leave', (req, res) => {
  const groupId = parseInt(req.params.id);
  const userId = parseInt(req.body.user_id);
  if (!userId) return res.status(400).json({ error: 'user_id required' });

  try {
    db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(groupId, userId);
    return res.json({ success: true, message: 'Left the group successfully.' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Mobile & Admin: Get Group Messages (Includes views, reactions, persona info, & unlock status)
router.get('/:id/messages', (req, res) => {
  const groupId = parseInt(req.params.id);
  const userId = parseInt(req.query.user_id) || 0;
  const isAdminView = req.query.admin === 'true';

  try {
    if (!isAdminView && userId > 0) {
      const member = db.prepare('SELECT id FROM group_members WHERE group_id = ? AND user_id = ?').get(groupId, userId);
      if (!member) return res.status(403).json({ error: 'You are not a member of this group.' });
    }

    const userRow = userId > 0 ? db.prepare('SELECT is_premium, premium_expires_at FROM users WHERE id = ?').get(userId) : null;
    const isPremium = userRow && userRow.is_premium === 1 && userRow.premium_expires_at > Date.now();

    const messages = db.prepare(`
      SELECT gm.*,
        p.display_name AS persona_name,
        p.profile_picture AS persona_avatar,
        (SELECT COUNT(*) FROM group_message_views WHERE message_id = gm.id) AS views_count,
        (SELECT COUNT(*) FROM group_message_reactions WHERE message_id = gm.id AND reaction_type = 'like') AS like_count,
        (SELECT COUNT(*) FROM group_message_reactions WHERE message_id = gm.id AND reaction_type = 'love') AS love_count,
        (SELECT COUNT(*) FROM group_message_reactions WHERE message_id = gm.id AND reaction_type = 'angry') AS angry_count,
        (SELECT reaction_type FROM group_message_reactions WHERE message_id = gm.id AND user_id = ?) AS user_reaction,
        (SELECT completed_ads FROM group_media_unlocks WHERE message_id = gm.id AND user_id = ?) AS completed_ads,
        (SELECT unlock_status FROM group_media_unlocks WHERE message_id = gm.id AND user_id = ?) AS unlock_status
      FROM group_messages gm
      JOIN admin_profiles p ON gm.sender_profile_id = p.id
      WHERE gm.group_id = ?
      ORDER BY gm.created_at ASC
    `).all(userId, userId, userId, groupId);

    messages.forEach(m => {
      if (isPremium || (m.required_ads || 0) === 0) {
        m.required_ads = 0;
        m.unlock_status = 'unlocked';
      } else {
        m.completed_ads = m.completed_ads || 0;
        m.unlock_status = m.unlock_status || 'locked';
      }
    });

    return res.json(messages);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: Send Message into Group as Selected Persona
router.post('/:id/messages', verifyAdmin, uploadGroupMsgMedia, (req, res) => {
  const groupId = parseInt(req.params.id);
  const { sender_profile_id, message_type, message_text, bunny_video_url, link_url, link_button_text, required_ads } = req.body;

  if (!sender_profile_id || !message_type) {
    return res.status(400).json({ error: 'sender_profile_id and message_type are required.' });
  }

  let mediaUrl = '';
  if ((message_type === 'photo' || message_type === 'text_photo_link') && req.file) {
    mediaUrl = `/uploads/groups/${req.file.filename}`;
  } else if (message_type === 'video') {
    mediaUrl = bunny_video_url || '';
  }

  const adsCount = Math.min(Math.max(parseInt(required_ads) || 0, 0), 10);
  const now = Date.now();

  try {
    const insert = db.prepare(`
      INSERT INTO group_messages (group_id, sender_profile_id, message_type, message_text, media_url, link_url, link_button_text, required_ads, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      groupId,
      parseInt(sender_profile_id),
      message_type,
      message_text || '',
      mediaUrl,
      link_url || '',
      link_button_text || 'Open Link',
      adsCount,
      now
    );

    const persona = db.prepare('SELECT display_name, profile_picture FROM admin_profiles WHERE id = ?').get(sender_profile_id);
    const group = db.prepare('SELECT name FROM groups WHERE id = ?').get(groupId);

    const msgPayload = {
      id: insert.lastInsertRowid,
      group_id: groupId,
      sender_profile_id: parseInt(sender_profile_id),
      persona_name: persona ? persona.display_name : 'Admin',
      persona_avatar: persona ? persona.profile_picture : null,
      message_type,
      message_text: message_text || '',
      media_url: mediaUrl,
      link_url: link_url || '',
      link_button_text: link_button_text || 'Open Link',
      required_ads: adsCount,
      unlock_status: adsCount === 0 ? 'unlocked' : 'locked',
      completed_ads: 0,
      views_count: 0,
      like_count: 0,
      love_count: 0,
      angry_count: 0,
      created_at: now
    };

    const io = req.app.get('io');
    if (io) {
      io.to(`group_${groupId}`).emit('new_group_message', msgPayload);
    }

    // Notify all group members via FCM
    const members = db.prepare('SELECT user_id FROM group_members WHERE group_id = ?').all(groupId);
    const preview = message_type === 'photo' ? 'Sent a photo 📷'
      : message_type === 'video' ? 'Sent a video 🎥'
      : (message_text || 'Sent a new post');

    members.forEach(m => {
      sendNotificationToUser(
        m.user_id,
        group ? `${group.name}` : 'Group Update',
        `${msgPayload.persona_name}: ${preview}`,
        { type: 'group_message', group_id: groupId }
      );
    });

    return res.status(201).json(msgPayload);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: Delete Existing Group
router.delete('/:id', verifyAdmin, (req, res) => {
  const groupId = parseInt(req.params.id);
  try {
    const group = db.prepare('SELECT photo_url FROM groups WHERE id = ?').get(groupId);
    if (!group) return res.status(404).json({ error: 'Group not found' });

    const msgs = db.prepare('SELECT media_url FROM group_messages WHERE group_id = ?').all(groupId);
    db.prepare('DELETE FROM groups WHERE id = ?').run(groupId);

    if (group.photo_url && group.photo_url.startsWith('/uploads/groups/')) {
      const p = path.resolve(__dirname, '..', group.photo_url.replace(/^\//, ''));
      if (fs.existsSync(p)) try { fs.unlinkSync(p); } catch (_) {}
    }

    msgs.forEach(m => {
      if (m.media_url && m.media_url.startsWith('/uploads/groups/')) {
        const p = path.resolve(__dirname, '..', m.media_url.replace(/^\//, ''));
        if (fs.existsSync(p)) try { fs.unlinkSync(p); } catch (_) {}
      }
    });

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;

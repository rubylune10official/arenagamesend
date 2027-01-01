const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const db = require('../database');
const { verifyAdmin } = require('../middleware/auth');
const { uploadChannelMedia } = require('../middleware/upload');
const { sendNotificationToUser } = require('../services/notificationService');

// 1. Get Channels (Public by default; Private channels appear ONLY when searched or in Admin Panel)
router.get('/', (req, res) => {
  const userId = parseInt(req.query.user_id) || 0;
  const search = (req.query.search || '').trim();
  const includePrivate = req.query.include_private === 'true';

  try {
    let sql = `
      SELECT c.*,
        (SELECT COUNT(*) FROM channel_followers WHERE channel_id = c.id) AS followers_count,
        (SELECT COUNT(*) FROM channel_followers WHERE channel_id = c.id AND user_id = ?) AS is_following
      FROM channels c
      WHERE c.status = 'active'
    `;
    const params = [userId];

    if (!includePrivate) {
      if (search.length > 0) {
        sql += ` AND (c.name LIKE ? OR c.slug LIKE ?)`;
        params.push(`%${search}%`, `%${search}%`);
      } else {
        sql += ` AND (c.visibility = 'public' OR c.visibility IS NULL)`;
      }
    }

    sql += ` ORDER BY c.created_at DESC`;
    const channels = db.prepare(sql).all(...params);
    return res.json(channels);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch channels: ' + err.message });
  }
});

// 2. Admin: Get ALL Channel Posts for Management & Deletion
router.get('/all-posts', verifyAdmin, (req, res) => {
  try {
    const posts = db.prepare(`
      SELECT cp.*, 
        c.name AS channel_name,
        tc.name AS target_channel_name
      FROM channel_posts cp
      JOIN channels c ON cp.channel_id = c.id
      LEFT JOIN channels tc ON cp.target_channel_id = tc.id
      ORDER BY cp.created_at DESC
    `).all();
    return res.json(posts);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 3. Admin: Create Public or Private Channel
router.post('/create', verifyAdmin, uploadChannelMedia, (req, res) => {
  const { name, slug, description, visibility } = req.body;
  if (!name || !slug) {
    return res.status(400).json({ error: 'Channel name and slug are required' });
  }

  const channelVisibility = visibility === 'private' ? 'private' : 'public';
  const profilePic = req.file ? `/uploads/photos/${req.file.filename}` : null;

  try {
    const insert = db.prepare(`
      INSERT INTO channels (name, slug, profile_picture, description, visibility, status)
      VALUES (?, ?, ?, ?, ?, 'active')
    `).run(name.trim(), slug.trim().toLowerCase(), profilePic, description || null, channelVisibility);

    return res.status(201).json({
      id: insert.lastInsertRowid,
      name,
      slug,
      visibility: channelVisibility,
      profile_picture: profilePic,
      status: 'active'
    });
  } catch (err) {
    return res.status(409).json({ error: 'Channel with this slug already exists.' });
  }
});

// 4. Admin: Delete a Channel Post (and remove physical uploaded image if local)
router.delete('/posts/:postId', verifyAdmin, (req, res) => {
  const postId = parseInt(req.params.postId);

  try {
    const post = db.prepare('SELECT media_url, post_type FROM channel_posts WHERE id = ?').get(postId);
    if (!post) return res.status(404).json({ error: 'Post not found.' });

    db.prepare('DELETE FROM channel_posts WHERE id = ?').run(postId);

    if (post.media_url && post.media_url.startsWith('/uploads/') && !post.media_url.includes('/uploads/folders/')) {
      const filePath = path.resolve(__dirname, '..', post.media_url.replace(/^\//, ''));
      if (fs.existsSync(filePath)) {
        try { fs.unlinkSync(filePath); } catch (_) {}
      }
    }

    return res.json({ success: true, message: 'Channel post deleted successfully.' });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to delete post: ' + err.message });
  }
});

// 5. User: React to Post
router.post('/posts/:postId/react', (req, res) => {
  let user_id = parseInt(req.body.user_id);
  const postId = parseInt(req.params.postId);
  const { reaction_type } = req.body;

  try {
    let user = user_id ? db.prepare('SELECT id FROM users WHERE id = ?').get(user_id) : null;
    if (!user) {
      const fallback = db.prepare('INSERT INTO users (username) VALUES (?)').run(`player_${Date.now().toString().slice(-4)}`);
      user_id = fallback.lastInsertRowid;
    }

    const existing = db.prepare('SELECT id, reaction_type FROM post_reactions WHERE post_id = ? AND user_id = ?').get(postId, user_id);

    if (existing) {
      if (existing.reaction_type === reaction_type) {
        db.prepare('DELETE FROM post_reactions WHERE id = ?').run(existing.id);
        return res.json({ removed: true });
      } else {
        db.prepare('UPDATE post_reactions SET reaction_type = ? WHERE id = ?').run(reaction_type, existing.id);
        return res.json({ updated: true, reaction_type });
      }
    } else {
      db.prepare('INSERT INTO post_reactions (post_id, user_id, reaction_type) VALUES (?, ?, ?)').run(postId, user_id, reaction_type);
      return res.json({ added: true, reaction_type });
    }
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 6. Follow / Unfollow Channel
router.post('/:id/toggle-follow', (req, res) => {
  let user_id = parseInt(req.body.user_id);
  const channelId = parseInt(req.params.id);

  try {
    let user = user_id ? db.prepare('SELECT id FROM users WHERE id = ?').get(user_id) : null;
    if (!user) {
      const fallback = db.prepare('INSERT INTO users (username) VALUES (?)').run(`player_${Date.now().toString().slice(-4)}`);
      user_id = fallback.lastInsertRowid;
    }

    const existing = db.prepare('SELECT id FROM channel_followers WHERE channel_id = ? AND user_id = ?').get(channelId, user_id);

    if (existing) {
      db.prepare('DELETE FROM channel_followers WHERE id = ?').run(existing.id);
      const count = db.prepare('SELECT COUNT(*) AS c FROM channel_followers WHERE channel_id = ?').get(channelId);
      return res.json({ following: false, followers_count: count.c });
    } else {
      db.prepare('INSERT INTO channel_followers (channel_id, user_id) VALUES (?, ?)').run(channelId, user_id);
      const count = db.prepare('SELECT COUNT(*) AS c FROM channel_followers WHERE channel_id = ?').get(channelId);
      return res.json({ following: true, followers_count: count.c });
    }
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 7. Get Posts for a Channel (Includes full target channel info for channel_link posts)
router.get('/:id/posts', (req, res) => {
  const userId = parseInt(req.query.user_id) || 0;
  const channelId = parseInt(req.params.id);

  try {
    const posts = db.prepare(`
      SELECT cp.*,
        (SELECT reaction_type FROM post_reactions WHERE post_id = cp.id AND user_id = ?) AS user_reaction,
        (SELECT COUNT(*) FROM post_reactions WHERE post_id = cp.id) AS total_reactions,
        tc.name AS target_channel_name,
        tc.slug AS target_channel_slug,
        tc.profile_picture AS target_channel_pic,
        tc.description AS target_channel_description,
        tc.visibility AS target_channel_visibility,
        (SELECT COUNT(*) FROM channel_followers WHERE channel_id = tc.id) AS target_followers_count,
        (SELECT COUNT(*) FROM channel_followers WHERE channel_id = tc.id AND user_id = ?) AS target_is_following
      FROM channel_posts cp
      LEFT JOIN channels tc ON cp.target_channel_id = tc.id AND tc.status = 'active'
      WHERE cp.channel_id = ?
      ORDER BY cp.created_at DESC
    `).all(userId, userId, channelId);

    return res.json(posts);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 8. Admin: Publish Post (Text, Photo, Bunny Video, Game Post, or Channel Link Post)
router.post('/:id/posts', verifyAdmin, uploadChannelMedia, (req, res) => {
  const channelId = parseInt(req.params.id);
  const { post_type, caption, game_title, game_url, target_channel_id, bunny_video_url, ads_enabled, required_ads } = req.body;

  let mediaUrl = null;
  if ((post_type === 'photo' || post_type === 'game' || post_type === 'channel_link') && req.file) {
    mediaUrl = `/uploads/photos/${req.file.filename}`;
  } else if (post_type === 'video') {
    mediaUrl = bunny_video_url;
  }

  const parsedTargetId = post_type === 'channel_link' && target_channel_id ? parseInt(target_channel_id) : null;

  try {
    const insert = db.prepare(`
      INSERT INTO channel_posts (channel_id, post_type, caption, game_title, game_url, target_channel_id, media_url, ads_enabled, required_ads)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      channelId,
      post_type,
      caption || null,
      game_title || '',
      game_url || '',
      parsedTargetId,
      mediaUrl,
      ads_enabled === 'true' || ads_enabled === true ? 1 : 0,
      parseInt(required_ads) || 0
    );

    const channel = db.prepare('SELECT name FROM channels WHERE id = ?').get(channelId);
    const followers = db.prepare('SELECT user_id FROM channel_followers WHERE channel_id = ?').all(channelId);

    let notifBody = caption ? caption.substring(0, 60) : 'New post published!';
    if (post_type === 'game') notifBody = `🎮 New Game: ${game_title}`;
    else if (post_type === 'channel_link') notifBody = `🔗 ${game_title || 'Check out this channel!'}`;

    followers.forEach(f => {
      sendNotificationToUser(
        f.user_id,
        channel ? channel.name : 'Channel Update',
        notifBody,
        { type: 'channel_post', reference_id: channelId }
      );
    });

    return res.status(201).json({ id: insert.lastInsertRowid, success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 9. Admin: Delete an Existing Channel (Cascades posts, followers, reactions & cleans up images)
router.delete('/:id', verifyAdmin, (req, res) => {
  const channelId = parseInt(req.params.id);

  try {
    const channel = db.prepare('SELECT id, profile_picture FROM channels WHERE id = ?').get(channelId);
    if (!channel) {
      return res.status(404).json({ error: 'Channel not found.' });
    }

    const postMedia = db.prepare('SELECT media_url FROM channel_posts WHERE channel_id = ?').all(channelId);

    db.transaction(() => {
      db.prepare('UPDATE channel_posts SET target_channel_id = NULL WHERE target_channel_id = ?').run(channelId);
      db.prepare('DELETE FROM channels WHERE id = ?').run(channelId);
    })();

    if (channel.profile_picture && channel.profile_picture.startsWith('/uploads/')) {
      const picPath = path.resolve(__dirname, '..', channel.profile_picture.replace(/^\//, ''));
      if (fs.existsSync(picPath)) {
        try { fs.unlinkSync(picPath); } catch (_) {}
      }
    }

    postMedia.forEach(p => {
      if (p.media_url && p.media_url.startsWith('/uploads/') && !p.media_url.includes('/uploads/folders/')) {
        const mediaPath = path.resolve(__dirname, '..', p.media_url.replace(/^\//, ''));
        if (fs.existsSync(mediaPath)) {
          try { fs.unlinkSync(mediaPath); } catch (_) {}
        }
      }
    });

    return res.json({ success: true, message: 'Channel and all its posts deleted successfully.' });
  } catch (err) {
    console.error('[Delete Channel Error]', err);
    return res.status(500).json({ error: 'Failed to delete channel: ' + err.message });
  }
});

module.exports = router;

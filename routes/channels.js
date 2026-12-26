const express = require('express');
const router = express.Router();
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
                // Searching reveals both public and matching private channels
                sql += ` AND (c.name LIKE ? OR c.slug LIKE ?)`;
                params.push(`%${search}%`, `%${search}%`);
            } else {
                // Normal channel feed hides private channels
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

// 2. Admin: Create Public or Private Channel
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

// 3. Follow / Unfollow Channel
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

// 4. Get Posts for a Channel
router.get('/:id/posts', (req, res) => {
    const userId = parseInt(req.query.user_id) || 0;
    const channelId = parseInt(req.params.id);

    try {
        const posts = db.prepare(`
      SELECT cp.*,
        (SELECT reaction_type FROM post_reactions WHERE post_id = cp.id AND user_id = ?) AS user_reaction,
        (SELECT COUNT(*) FROM post_reactions WHERE post_id = cp.id) AS total_reactions
      FROM channel_posts cp
      WHERE cp.channel_id = ?
      ORDER BY cp.created_at DESC
    `).all(userId, channelId);

        return res.json(posts);
    } catch (err) {
        return res.status(500).json({ error: err.message });
    }
});

// 5. Admin: Publish Post (Text, Photo, Bunny Video, or Game Post)
router.post('/:id/posts', verifyAdmin, uploadChannelMedia, (req, res) => {
    const channelId = parseInt(req.params.id);
    const { post_type, caption, game_title, game_url, bunny_video_url, ads_enabled, required_ads } = req.body;

    let mediaUrl = null;
    if ((post_type === 'photo' || post_type === 'game') && req.file) {
        mediaUrl = `/uploads/photos/${req.file.filename}`;
    } else if (post_type === 'video') {
        mediaUrl = bunny_video_url;
    }

    try {
        const insert = db.prepare(`
      INSERT INTO channel_posts (channel_id, post_type, caption, game_title, game_url, media_url, ads_enabled, required_ads)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
            channelId,
            post_type,
            caption || null,
            game_title || '',
            game_url || '',
            mediaUrl,
            ads_enabled === 'true' || ads_enabled === true ? 1 : 0,
            parseInt(required_ads) || 0
        );

        // Notify followers
        const channel = db.prepare('SELECT name FROM channels WHERE id = ?').get(channelId);
        const followers = db.prepare('SELECT user_id FROM channel_followers WHERE channel_id = ?').all(channelId);
        const notifBody = post_type === 'game' ? `🎮 New Game: ${game_title}` : (caption ? caption.substring(0, 60) : 'New post published!');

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

// 6. User: React to Post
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

module.exports = router;
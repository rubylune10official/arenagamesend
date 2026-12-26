const express = require('express');
const router = express.Router();
const db = require('../database');
const { verifyAdmin } = require('../middleware/auth');
const { uploadPhoto } = require('../middleware/upload');

// 1. Mobile & Web: Get Active Stories (Grouped by Persona)
router.get('/', (req, res) => {
    const now = Date.now();

    try {
        const stories = db.prepare(`
      SELECT 
        s.*,
        p.display_name AS persona_name,
        p.profile_picture AS persona_avatar
      FROM stories s
      JOIN admin_profiles p ON s.admin_profile_id = p.id
      WHERE s.expires_at > ?
      ORDER BY s.created_at DESC
    `).all(now);

        // Group stories by persona
        const grouped = {};
        for (const story of stories) {
            if (!grouped[story.admin_profile_id]) {
                grouped[story.admin_profile_id] = {
                    persona_id: story.admin_profile_id,
                    persona_name: story.persona_name,
                    persona_avatar: story.persona_avatar,
                    stories: []
                };
            }
            grouped[story.admin_profile_id].stories.push({
                id: story.id,
                story_type: story.story_type,
                media_url: story.media_url,
                caption: story.caption,
                link_url: story.link_url,
                created_at: story.created_at,
                expires_at: story.expires_at
            });
        }

        return res.json(Object.values(grouped));
    } catch (err) {
        return res.status(500).json({ error: 'Failed to fetch stories: ' + err.message });
    }
});

// 2. Admin: Publish Story (Expires automatically in 24 Hours)
router.post('/create', verifyAdmin, uploadPhoto, (req, res) => {
    const { admin_profile_id, story_type, caption, link_url } = req.body;
    const now = Date.now();
    const expiresAt = now + (24 * 60 * 60 * 1000); // 24 hours strict lifetime

    let mediaUrl = null;
    if (story_type === 'photo' && req.file) {
        mediaUrl = `/uploads/photos/${req.file.filename}`;
    }

    try {
        const insert = db.prepare(`
      INSERT INTO stories (admin_profile_id, story_type, media_url, caption, link_url, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
            admin_profile_id,
            story_type || 'photo',
            mediaUrl,
            caption || null,
            link_url || null,
            now,
            expiresAt
        );

        const storyPayload = {
            id: insert.lastInsertRowid,
            admin_profile_id: parseInt(admin_profile_id),
            story_type,
            media_url: mediaUrl,
            caption,
            link_url,
            created_at: now,
            expires_at: expiresAt
        };

        // Broadcast new story via Socket.IO
        const io = req.app.get('io');
        if (io) {
            io.emit('new_story', storyPayload);
        }

        return res.status(201).json(storyPayload);
    } catch (err) {
        return res.status(500).json({ error: 'Failed to create story: ' + err.message });
    }
});

// 3. Admin: Delete Story
router.delete('/:id', verifyAdmin, (req, res) => {
    try {
        db.prepare('DELETE FROM stories WHERE id = ?').run(req.params.id);
        const io = req.app.get('io');
        if (io) io.emit('story_deleted', { id: parseInt(req.params.id) });
        return res.json({ success: true });
    } catch (err) {
        return res.status(500).json({ error: 'Delete failed: ' + err.message });
    }
});

module.exports = router;
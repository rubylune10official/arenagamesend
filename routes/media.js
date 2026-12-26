const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const db = require('../database');
const { uploadPhoto } = require('../middleware/upload');
const { verifyAdmin } = require('../middleware/auth');
const { sendNotificationToUser } = require('../services/notificationService');

// 1. Admin: Upload Protected Photo (0-5 Rewarded Ads)
router.post('/upload-photo', verifyAdmin, uploadPhoto, (req, res) => {
    const { conversation_id, sender_profile_id, recipient_user_id, required_ads } = req.body;
    if (!req.file) return res.status(400).json({ error: 'Image file required.' });

    const adsCount = Math.min(Math.max(parseInt(required_ads) || 0, 0), 5);
    const relativeFilePath = `/uploads/photos/${req.file.filename}`;
    const blurredPreviewUrl = `/api/media/preview/${req.file.filename}`;

    try {
        const insert = db.prepare(`
      INSERT INTO media (conversation_id, sender_profile_id, recipient_user_id, media_type, file_path, file_url, blurred_preview_url, thumbnail_url, required_ads)
      VALUES (?, ?, ?, 'photo', ?, ?, ?, ?, ?)
    `).run(
            conversation_id,
            sender_profile_id,
            recipient_user_id,
            relativeFilePath,
            relativeFilePath,
            blurredPreviewUrl,
            blurredPreviewUrl,
            adsCount
        );

        const mediaId = insert.lastInsertRowid;

        db.prepare(`
      INSERT INTO media_unlocks (media_id, user_id, completed_ads, unlock_status)
      VALUES (?, ?, 0, ?)
    `).run(mediaId, recipient_user_id, adsCount === 0 ? 'unlocked' : 'locked');

        return res.status(201).json({
            media_id: mediaId,
            file_url: relativeFilePath,
            blurred_preview_url: blurredPreviewUrl,
            required_ads: adsCount,
            is_unlocked: adsCount === 0
        });
    } catch (err) {
        return res.status(500).json({ error: 'Failed to upload photo: ' + err.message });
    }
});

// 2. Admin: Attach Protected Bunny.net Video (0-10 Rewarded Ads)
router.post('/attach-video', verifyAdmin, (req, res) => {
    const { conversation_id, sender_profile_id, recipient_user_id, video_url, thumbnail_url, required_ads } = req.body;
    if (!video_url) return res.status(400).json({ error: 'Bunny.net video URL is required.' });

    const adsCount = Math.min(Math.max(parseInt(required_ads) || 0, 0), 10);
    const placeholderThumb = thumbnail_url || '/uploads/video_placeholder.png';

    try {
        const insert = db.prepare(`
      INSERT INTO media (conversation_id, sender_profile_id, recipient_user_id, media_type, file_path, file_url, blurred_preview_url, thumbnail_url, required_ads)
      VALUES (?, ?, ?, 'video', ?, ?, ?, ?, ?)
    `).run(
            conversation_id,
            sender_profile_id,
            recipient_user_id,
            video_url,
            video_url,
            placeholderThumb,
            placeholderThumb,
            adsCount
        );

        const mediaId = insert.lastInsertRowid;

        db.prepare(`
      INSERT INTO media_unlocks (media_id, user_id, completed_ads, unlock_status)
      VALUES (?, ?, 0, ?)
    `).run(mediaId, recipient_user_id, adsCount === 0 ? 'unlocked' : 'locked');

        return res.status(201).json({
            media_id: mediaId,
            video_url: video_url,
            blurred_preview_url: placeholderThumb,
            required_ads: adsCount,
            is_unlocked: adsCount === 0
        });
    } catch (err) {
        return res.status(500).json({ error: 'Failed to attach video: ' + err.message });
    }
});

// 3. App User: Pick and Send Photo in Chat
router.post('/user-upload-photo', uploadPhoto, (req, res) => {
    const { conversation_id, sender_id, recipient_profile_id } = req.body;
    if (!req.file) return res.status(400).json({ error: 'Image file is required.' });

    const relativeFilePath = `/uploads/photos/${req.file.filename}`;
    const now = Date.now();
    const expiresAt = now + (24 * 60 * 60 * 1000);

    try {
        const insertMedia = db.prepare(`
      INSERT INTO media (conversation_id, sender_profile_id, recipient_user_id, media_type, file_path, file_url, blurred_preview_url, thumbnail_url, required_ads)
      VALUES (?, ?, ?, 'photo', ?, ?, ?, ?, 0)
    `).run(
            conversation_id,
            recipient_profile_id || null,
            sender_id,
            relativeFilePath,
            relativeFilePath,
            relativeFilePath,
            relativeFilePath
        );

        const mediaId = insertMedia.lastInsertRowid;

        const insertMsg = db.prepare(`
      INSERT INTO messages (conversation_id, sender_type, sender_id, message_type, message_text, media_id, sent_at, expires_at)
      VALUES (?, 'user', ?, 'photo', 'Sent a photo', ?, ?, ?)
    `).run(conversation_id, sender_id, mediaId, now, expiresAt);

        const message = {
            id: insertMsg.lastInsertRowid,
            conversation_id: parseInt(conversation_id),
            sender_type: 'user',
            sender_id: parseInt(sender_id),
            message_type: 'photo',
            message_text: 'Sent a photo',
            media_id: mediaId,
            file_url: relativeFilePath,
            file_path: relativeFilePath,
            thumbnail_url: relativeFilePath,
            blurred_preview_url: relativeFilePath,
            required_ads: 0,
            unlock_status: 'unlocked',
            completed_ads: 0,
            sent_at: now,
            expires_at: expiresAt
        };

        db.prepare("UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(conversation_id);

        const io = req.app.get('io');
        if (io) io.to(`conversation_${conversation_id}`).emit('new_message', message);

        return res.status(201).json(message);
    } catch (err) {
        return res.status(500).json({ error: 'Failed to upload photo: ' + err.message });
    }
});

// 4. SECURED ACCESS ROUTE: Serves Original Photo/Video (Bypasses lock for Premium Users)
router.get('/access/:media_id', (req, res) => {
    const mediaId = parseInt(req.params.media_id);
    const userId = parseInt(req.query.user_id);

    const media = db.prepare('SELECT * FROM media WHERE id = ?').get(mediaId);
    if (!media) return res.status(404).json({ error: 'Media not found' });

    // Bypass ad lock for free media OR active Premium users
    const userRow = db.prepare('SELECT is_premium, premium_expires_at FROM users WHERE id = ?').get(userId);
    const isPremium = userRow && userRow.is_premium === 1 && userRow.premium_expires_at > Date.now();

    if (media.required_ads === 0 || isPremium) {
        return serveDirectMedia(media, res);
    }

    const unlock = db.prepare('SELECT * FROM media_unlocks WHERE media_id = ? AND user_id = ?').get(mediaId, userId);
    if (!unlock || unlock.unlock_status !== 'unlocked') {
        return res.status(403).json({
            error: 'Access Denied: Complete the required rewarded ads to unlock this media.',
            completed_ads: unlock ? unlock.completed_ads : 0,
            required_ads: media.required_ads
        });
    }

    db.prepare('UPDATE media_unlocks SET viewed_at = CURRENT_TIMESTAMP WHERE id = ?').run(unlock.id);
    return serveDirectMedia(media, res);
});

function serveDirectMedia(media, res) {
    const filePath = media.file_path || media.file_url;
    if (media.media_type === 'video') {
        return res.json({ access_url: filePath, type: 'video' });
    } else {
        const fullPath = path.resolve(__dirname, '..', filePath.replace(/^\//, ''));
        if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'File on disk missing' });
        return res.sendFile(fullPath);
    }
}

// 5. Preview Route
router.get('/preview/:filename', (req, res) => {
    const filePath = path.resolve(__dirname, '../uploads/photos', req.params.filename);
    if (fs.existsSync(filePath)) return res.sendFile(filePath);
    return res.status(404).send('Preview not found');
});

// 6. AdMob Server-Side Reward Verification
router.post('/verify-ad-reward', (req, res) => {
    const { user_id, media_id, reward_reference } = req.body;

    const existing = db.prepare('SELECT id FROM ad_reward_transactions WHERE reward_reference = ?').get(reward_reference);
    if (existing) {
        return res.status(409).json({ error: 'This ad reward has already been recorded.' });
    }

    const media = db.prepare('SELECT * FROM media WHERE id = ?').get(media_id);
    if (!media) return res.status(404).json({ error: 'Media not found' });

    let unlock = db.prepare('SELECT * FROM media_unlocks WHERE media_id = ? AND user_id = ?').get(media_id, user_id);
    if (!unlock) {
        db.prepare('INSERT INTO media_unlocks (media_id, user_id, completed_ads, unlock_status) VALUES (?, ?, 0, "locked")')
            .run(media_id, user_id);
        unlock = { completed_ads: 0, unlock_status: 'locked' };
    }

    const executeReward = db.transaction(() => {
        db.prepare('INSERT INTO ad_reward_transactions (user_id, media_id, reward_reference) VALUES (?, ?, ?)')
            .run(user_id, media_id, reward_reference);

        const newCompleted = unlock.completed_ads + 1;
        const isNowUnlocked = newCompleted >= media.required_ads;

        db.prepare(`
      UPDATE media_unlocks
      SET completed_ads = ?, unlock_status = ?, unlocked_at = ?
      WHERE media_id = ? AND user_id = ?
    `).run(
            newCompleted,
            isNowUnlocked ? 'unlocked' : 'locked',
            isNowUnlocked ? new Date().toISOString() : null,
            media_id,
            user_id
        );

        return { completed_ads: newCompleted, unlock_status: isNowUnlocked ? 'unlocked' : 'locked' };
    });

    const result = executeReward();

    const io = req.app.get('io');
    if (io) {
        io.to(`conversation_${media.conversation_id}`).emit('media_unlock_progress', {
            media_id,
            completed_ads: result.completed_ads,
            unlock_status: result.unlock_status
        });
    }

    return res.json(result);
});

module.exports = router;
const cron = require('node-cron');
const fs = require('fs');
const path = require('path');
const db = require('../database');

function setupMessageCleanup(io) {
    // Run cleanup check every 5 minutes
    cron.schedule('*/5 * * * *', () => {
        const now = Date.now();

        // 1. CLEANUP EXPIRED MESSAGES (24 Hours)
        const expiredMessages = db.prepare(`
      SELECT m.id, m.conversation_id, m.media_id, m.audio_url, med.file_path, med.file_url, med.media_type
      FROM messages m
      LEFT JOIN media med ON m.media_id = med.id
      WHERE m.expires_at <= ?
    `).all(now);

        if (expiredMessages.length > 0) {
            const msgIds = expiredMessages.map(m => m.id);
            const placeholders = msgIds.map(() => '?').join(',');

            db.transaction(() => {
                db.prepare(`DELETE FROM messages WHERE id IN (${placeholders})`).run(...msgIds);

                for (const msg of expiredMessages) {
                    // Delete expired voice message file from disk
                    if (msg.audio_url) {
                        const audioPath = path.resolve(__dirname, '..', msg.audio_url.replace(/^\//, ''));
                        if (fs.existsSync(audioPath)) {
                            try { fs.unlinkSync(audioPath); } catch (_) { }
                        }
                    }

                    // Delete unreferenced media & physical photo files
                    if (msg.media_id) {
                        const count = db.prepare('SELECT COUNT(*) AS c FROM messages WHERE media_id = ?').get(msg.media_id);
                        if (count.c === 0) {
                            db.prepare('DELETE FROM media WHERE id = ?').run(msg.media_id);
                            db.prepare('DELETE FROM media_unlocks WHERE media_id = ?').run(msg.media_id);

                            const fileRef = msg.file_path || msg.file_url;
                            if (msg.media_type === 'photo' && fileRef) {
                                const p = path.resolve(__dirname, '..', fileRef.replace(/^\//, ''));
                                if (fs.existsSync(p)) {
                                    try { fs.unlinkSync(p); } catch (_) { }
                                }
                            }
                        }
                    }
                }
            })();

            expiredMessages.forEach(m => {
                io.to(`conversation_${m.conversation_id}`).emit('message_expired', {
                    conversation_id: m.conversation_id,
                    message_id: m.id
                });
            });

            console.log(`[Cleanup Engine] Purged ${expiredMessages.length} expired messages.`);
        }

        // 2. CLEANUP EXPIRED STORIES (24 Hours)
        const expiredStories = db.prepare('SELECT id, media_url FROM stories WHERE expires_at <= ?').all(now);
        if (expiredStories.length > 0) {
            const storyIds = expiredStories.map(s => s.id);
            const sPlaceholders = storyIds.map(() => '?').join(',');

            db.prepare(`DELETE FROM stories WHERE id IN (${sPlaceholders})`).run(...storyIds);

            expiredStories.forEach(s => {
                if (s.media_url) {
                    const p = path.resolve(__dirname, '..', s.media_url.replace(/^\//, ''));
                    if (fs.existsSync(p)) {
                        try { fs.unlinkSync(p); } catch (_) { }
                    }
                }
                io.emit('story_expired', { id: s.id });
            });

            console.log(`[Cleanup Engine] Purged ${expiredStories.length} expired stories.`);
        }
    });
}

module.exports = { setupMessageCleanup };
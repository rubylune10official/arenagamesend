const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const db = require('../database');
const { verifyAdmin } = require('../middleware/auth');
const { uploadFolderPhoto } = require('../middleware/upload');

// 1. Get all Folders with item count
router.get('/', verifyAdmin, (req, res) => {
  try {
    const folders = db.prepare(`
      SELECT f.*,
        (SELECT COUNT(*) FROM folder_items WHERE folder_id = f.id) AS item_count
      FROM media_folders f
      ORDER BY f.id DESC
    `).all();
    return res.json(folders);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 2. Create New Folder
router.post('/create', verifyAdmin, (req, res) => {
  const { name, description } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Folder name is required.' });

  try {
    const insert = db.prepare('INSERT INTO media_folders (name, description) VALUES (?, ?)').run(
      name.trim(),
      description ? description.trim() : ''
    );
    return res.status(201).json({ id: insert.lastInsertRowid, name: name.trim(), description });
  } catch (err) {
    return res.status(409).json({ error: 'A folder with this name already exists.' });
  }
});

// 3. Delete Folder (and clean up files on disk)
router.delete('/:id', verifyAdmin, (req, res) => {
  const folderId = parseInt(req.params.id);
  try {
    const items = db.prepare("SELECT file_url, item_type FROM folder_items WHERE folder_id = ?").all(folderId);
    db.prepare("UPDATE admin_profiles SET auto_reply_folder_id = NULL, auto_reply_enabled = 0 WHERE auto_reply_folder_id = ?").run(folderId);
    db.prepare("DELETE FROM media_folders WHERE id = ?").run(folderId);

    items.forEach(item => {
      if (item.item_type === 'photo' && item.file_url && item.file_url.startsWith('/uploads/folders/')) {
        const p = path.resolve(__dirname, '..', item.file_url.replace(/^\//, ''));
        if (fs.existsSync(p)) try { fs.unlinkSync(p); } catch (_) {}
      }
    });

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 4. Get Items inside a specific Folder (Ordered #1, #2, #3 in exact sending sequence)
router.get('/:id/items', verifyAdmin, (req, res) => {
  try {
    const items = db.prepare('SELECT * FROM folder_items WHERE folder_id = ? ORDER BY id ASC').all(req.params.id);
    return res.json(items);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 5. Add Text Message into Folder
router.post('/:id/items/text', verifyAdmin, (req, res) => {
  const folderId = parseInt(req.params.id);
  const { message_text } = req.body;
  if (!message_text || !message_text.trim()) {
    return res.status(400).json({ error: 'Text message is required.' });
  }

  try {
    const insert = db.prepare(`
      INSERT INTO folder_items (folder_id, item_type, title, file_url, required_ads)
      VALUES (?, 'text', ?, '', 0)
    `).run(folderId, message_text.trim());

    return res.status(201).json({
      id: insert.lastInsertRowid,
      item_type: 'text',
      title: message_text.trim()
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 6. Upload Photo into Folder
router.post('/:id/items/photo', verifyAdmin, uploadFolderPhoto, (req, res) => {
  const folderId = parseInt(req.params.id);
  const { title, required_ads } = req.body;
  if (!req.file) return res.status(400).json({ error: 'Photo file is required.' });

  const fileUrl = `/uploads/folders/${req.file.filename}`;
  const ads = Math.min(Math.max(parseInt(required_ads) || 0, 0), 5);

  try {
    const insert = db.prepare(`
      INSERT INTO folder_items (folder_id, item_type, title, file_url, required_ads)
      VALUES (?, 'photo', ?, ?, ?)
    `).run(folderId, title || '', fileUrl, ads);

    return res.status(201).json({ id: insert.lastInsertRowid, file_url: fileUrl, required_ads: ads });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 7. Add Video Link into Folder
router.post('/:id/items/video', verifyAdmin, (req, res) => {
  const folderId = parseInt(req.params.id);
  const { title, video_url, thumbnail_url, required_ads } = req.body;
  if (!video_url || !video_url.trim()) return res.status(400).json({ error: 'Video URL is required.' });

  const ads = Math.min(Math.max(parseInt(required_ads) || 0, 0), 10);

  try {
    const insert = db.prepare(`
      INSERT INTO folder_items (folder_id, item_type, title, file_url, thumbnail_url, required_ads)
      VALUES (?, 'video', ?, ?, ?, ?)
    `).run(folderId, title || '', video_url.trim(), thumbnail_url || '', ads);

    return res.status(201).json({ id: insert.lastInsertRowid, file_url: video_url.trim(), required_ads: ads });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 8. Delete Item from Folder
router.delete('/items/:itemId', verifyAdmin, (req, res) => {
  try {
    const item = db.prepare('SELECT file_url, item_type FROM folder_items WHERE id = ?').get(req.params.itemId);
    if (!item) return res.status(404).json({ error: 'Item not found.' });

    db.prepare('DELETE FROM folder_items WHERE id = ?').run(req.params.itemId);

    if (item.item_type === 'photo' && item.file_url && item.file_url.startsWith('/uploads/folders/')) {
      const p = path.resolve(__dirname, '..', item.file_url.replace(/^\//, ''));
      if (fs.existsSync(p)) try { fs.unlinkSync(p); } catch (_) {}
    }

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;

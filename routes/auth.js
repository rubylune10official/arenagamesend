const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const db = require('../database');

// Mobile App Passwordless User Login/Registration
router.post('/user-login', (req, res) => {
    const { username, fcm_token } = req.body;
    if (!username || username.trim().length < 3) {
        return res.status(400).json({ error: 'Username must be at least 3 characters' });
    }

    const cleanUsername = username.trim().toLowerCase();

    let user = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanUsername);

    if (!user) {
        // Register new user
        const insert = db.prepare('INSERT INTO users (username, fcm_token) VALUES (?, ?)').run(cleanUsername, fcm_token || null);
        user = { id: insert.lastInsertRowid, username: cleanUsername, status: 'active' };
    } else {
        if (user.status === 'blocked') {
            return res.status(403).json({ error: 'Your account has been suspended.' });
        }
        if (fcm_token) {
            db.prepare('UPDATE users SET fcm_token = ?, last_active = CURRENT_TIMESTAMP WHERE id = ?').run(fcm_token, user.id);
        }
    }

    const token = jwt.sign({ id: user.id, username: user.username, role: 'user' }, process.env.JWT_SECRET, { expiresIn: '30d' });
    return res.json({ token, user: { id: user.id, username: user.username } });
});

// Admin Panel Login
router.post('/admin-login', (req, res) => {
    const { username, password } = req.body;
    const admin = db.prepare('SELECT * FROM admin_accounts WHERE username = ?').get(username);
    if (!admin || !bcrypt.compareSync(password, admin.password_hash)) {
        return res.status(401).json({ error: 'Invalid admin credentials' });
    }

    const token = jwt.sign({ id: admin.id, username: admin.username, role: 'admin' }, process.env.ADMIN_JWT_SECRET, { expiresIn: '7d' });
    return res.json({ token, admin: { id: admin.id, username: admin.username } });
});

module.exports = router;
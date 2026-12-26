const jwt = require('jsonwebtoken');
const db = require('../database');

/**
 * Validates requests coming from the Web Admin Panel.
 * Expects header: Authorization: Bearer <admin_token>
 */
function verifyAdmin(req, res, next) {
    const authHeader = req.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Access denied. Admin token missing.' });
    }

    const token = authHeader.split(' ')[1];

    try {
        const decoded = jwt.verify(token, process.env.ADMIN_JWT_SECRET);

        // Verify admin account still exists in SQLite
        const admin = db.prepare('SELECT id, username, role FROM admin_accounts WHERE id = ?').get(decoded.id);
        if (!admin) {
            return res.status(403).json({ error: 'Admin account no longer valid.' });
        }

        req.admin = admin; // Attach verified admin to request
        next();
    } catch (err) {
        if (err.name === 'TokenExpiredError') {
            return res.status(401).json({ error: 'Admin session expired. Please log in again.' });
        }
        return res.status(403).json({ error: 'Invalid or forged admin token.' });
    }
}

/**
 * Validates requests coming from Flutter Mobile App users.
 * Expects header: Authorization: Bearer <user_token>
 */
function verifyUser(req, res, next) {
    const authHeader = req.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Access denied. User token missing.' });
    }

    const token = authHeader.split(' ')[1];

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        // Check user existence and make sure they are not suspended/blocked
        const user = db.prepare('SELECT id, username, status FROM users WHERE id = ?').get(decoded.id);
        if (!user) {
            return res.status(404).json({ error: 'User does not exist.' });
        }

        if (user.status === 'blocked') {
            return res.status(403).json({ error: 'Your account has been suspended by an administrator.' });
        }

        req.user = user; // Attach verified user to request
        next();
    } catch (err) {
        if (err.name === 'TokenExpiredError') {
            return res.status(401).json({ error: 'Session expired. Please restart the app.' });
        }
        return res.status(403).json({ error: 'Invalid user token.' });
    }
}

module.exports = {
    verifyAdmin,
    verifyUser,
};
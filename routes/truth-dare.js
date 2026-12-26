const express = require('express');
const router = express.Router();
const db = require('../database');
const { verifyAdmin } = require('../middleware/auth');

// Helper to emit and save a Truth & Dare interactive card inside chat
function pushTDCardMessage(io, conversationId, senderType, senderId, messageText, cardPayload) {
  const now = Date.now();
  const expiresAt = now + (24 * 60 * 60 * 1000);
  const jsonPayload = JSON.stringify(cardPayload);

  const insert = db.prepare(`
    INSERT INTO messages (conversation_id, sender_type, sender_id, message_type, message_text, td_payload, sent_at, expires_at)
    VALUES (?, ?, ?, 'td_card', ?, ?, ?, ?)
  `).run(conversationId, senderType, senderId || 0, messageText, jsonPayload, now, expiresAt);

  const messageObj = {
    id: insert.lastInsertRowid,
    conversation_id: parseInt(conversationId),
    sender_type: senderType,
    sender_id: parseInt(senderId || 0),
    message_type: 'td_card',
    message_text: messageText,
    td_payload: jsonPayload,
    sent_at: now,
    expires_at: expiresAt
  };

  if (io) {
    io.to(`conversation_${conversationId}`).emit('new_message', messageObj);
  }
  return messageObj;
}

// ==========================================
// 1. IN-CHAT GAMEPLAY ENDPOINTS
// ==========================================

// Start / Request Truth & Dare inside Chat
router.post('/session/request', (req, res) => {
  const { conversation_id, app_user_id, admin_profile_id } = req.body;
  if (!conversation_id) return res.status(400).json({ error: 'conversation_id required' });

  try {
    let session = db.prepare("SELECT * FROM truth_dare_sessions WHERE conversation_id = ? AND game_status = 'active'").get(conversation_id);
    if (!session) {
      const insert = db.prepare(`
        INSERT INTO truth_dare_sessions (conversation_id, app_user_id, admin_profile_id, current_turn, game_status)
        VALUES (?, ?, ?, 'user', 'active')
      `).run(conversation_id, app_user_id || 0, admin_profile_id || 0);

      session = {
        id: insert.lastInsertRowid,
        conversation_id,
        app_user_id,
        admin_profile_id,
        current_turn: 'user',
        game_status: 'active'
      };
    }

    const io = req.app.get('io');
    pushTDCardMessage(io, conversation_id, 'user', app_user_id, 'Truth or Dare game started!', {
      session_id: session.id,
      stage: 'pick_category',
      current_turn: session.current_turn
    });

    return res.status(201).json(session);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to start session: ' + err.message });
  }
});

// Handle Turn Actions (Pick Truth/Dare -> Admin Picks 1 of 3 -> User Completes -> Admin Approves/Rejects)
router.post('/turn/action', (req, res) => {
  const { conversation_id, session_id, sender_type, sender_id, action, payload } = req.body;
  const io = req.app.get('io');

  try {
    if (action === 'category_selected') {
      const category = (payload?.category || 'truth').toLowerCase();
      // Fetch 3 random active questions from SQLite
      const questions = db.prepare(`
        SELECT id, question_text, category 
        FROM truth_dare_questions 
        WHERE category = ? AND status = 'active' 
        ORDER BY RANDOM() LIMIT 3
      `).all(category);

      pushTDCardMessage(io, conversation_id, sender_type || 'user', sender_id || 0, `Selected ${category.toUpperCase()}`, {
        session_id: session_id || 1,
        stage: 'question_selection',
        category,
        options: questions
      });
    } else if (action === 'question_chosen') {
      const qText = payload?.question_text || 'Complete this challenge!';
      pushTDCardMessage(io, conversation_id, 'admin', sender_id || 1, qText, {
        session_id: session_id || 1,
        stage: 'challenge_active',
        question_text: qText
      });
    } else if (action === 'completion_submitted') {
      const qText = payload?.question_text || '';
      pushTDCardMessage(io, conversation_id, 'user', sender_id || 0, `Completed: "${qText}"`, {
        session_id: session_id || 1,
        stage: 'pending_approval',
        question_text: qText
      });
    } else if (action === 'turn_approved') {
      pushTDCardMessage(io, conversation_id, 'admin', sender_id || 1, 'Challenge Approved! Next turn:', {
        session_id: session_id || 1,
        stage: 'pick_category'
      });
    } else if (action === 'turn_rejected') {
      pushTDCardMessage(io, conversation_id, 'admin', sender_id || 1, 'Challenge Rejected! Try again or pick a new one.', {
        session_id: session_id || 1,
        stage: 'pick_category'
      });
    }

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 2. ADMIN QUESTION BANK MANAGEMENT (CRUD)
// ==========================================

// Get all questions (Admin sees both active & inactive; filter optional)
router.get('/questions', (req, res) => {
  const { category, status } = req.query;
  let sql = 'SELECT * FROM truth_dare_questions WHERE 1=1';
  const params = [];

  if (category) {
    sql += ' AND category = ?';
    params.push(category.toLowerCase());
  }
  if (status) {
    sql += ' AND status = ?';
    params.push(status.toLowerCase());
  }

  sql += ' ORDER BY id DESC';
  try {
    const questions = db.prepare(sql).all(...params);
    return res.json(questions);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: Publish New Question/Dare
router.post('/questions', verifyAdmin, (req, res) => {
  const { question_text, category, status } = req.body;
  if (!question_text || !category) {
    return res.status(400).json({ error: 'Question text and category are required.' });
  }

  try {
    const insert = db.prepare(`
      INSERT INTO truth_dare_questions (question_text, category, status)
      VALUES (?, ?, ?)
    `).run(question_text.trim(), category.toLowerCase(), status || 'active');

    return res.status(201).json({
      id: insert.lastInsertRowid,
      question_text: question_text.trim(),
      category: category.toLowerCase(),
      status: status || 'active'
    });
  } catch (err) {
    return res.status(500).json({ error: 'Database insert error: ' + err.message });
  }
});

// Admin: Toggle Active/Inactive or Edit Question
router.put('/questions/:id', verifyAdmin, (req, res) => {
  const { question_text, category, status } = req.body;
  try {
    db.prepare(`
      UPDATE truth_dare_questions
      SET question_text = COALESCE(?, question_text),
          category = COALESCE(?, category),
          status = COALESCE(?, status)
      WHERE id = ?
    `).run(question_text || null, category || null, status || null, req.params.id);

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin: Delete Question
router.delete('/questions/:id', verifyAdmin, (req, res) => {
  try {
    db.prepare('DELETE FROM truth_dare_questions WHERE id = ?').run(req.params.id);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
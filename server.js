require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const cors = require('cors');

// 1. Initialize SQLite Database (Tables, Migrations & Defaults)
require('./database');

const { initSocket } = require('./services/socket');
const { setupMessageCleanup } = require('./services/messageCleanup');

const app = express();
const server = http.createServer(app);

// 2. Initialize Real-Time WebSockets Engine
const io = initSocket(server);
app.set('io', io);

// 3. Global Middlewares
app.use(cors({ origin: '*', methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'] }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 4. Ensure Upload Directories Exist on Startup
const uploadFolders = [
  path.join(__dirname, 'uploads'),
  path.join(__dirname, 'uploads/photos'),
  path.join(__dirname, 'uploads/avatars'),
  path.join(__dirname, 'uploads/audio'),
  path.join(__dirname, 'uploads/folders'),
  path.join(__dirname, 'uploads/thumbnails'),
];
uploadFolders.forEach(folder => {
  if (!fs.existsSync(folder)) {
    fs.mkdirSync(folder, { recursive: true });
  }
});

// 5. Static Media Hosting & Web Admin Panel
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/admin', express.static(path.join(__dirname, '../admin')));

// 6. REST API Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/profiles', require('./routes/profiles'));
app.use('/api/messages', require('./routes/messages'));
app.use('/api/media', require('./routes/media'));
app.use('/api/truth-dare', require('./routes/truth-dare'));
app.use('/api/channels', require('./routes/channels'));
app.use('/api/stories', require('./routes/stories'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/folders', require('./routes/folders'));
app.use('/api/persona-video', require('./routes/persona-video'));

// Health Check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'online',
    project: 'Arena Games - Play & Chat',
    timestamp: new Date().toISOString()
  });
});

// 7. Global 404 & Error Handling
app.use('/api/*', (req, res) => {
  res.status(404).json({ error: 'Endpoint not found.' });
});

app.use((err, req, res, next) => {
  console.error('[Server Error]', err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

// 8. Start 24-Hour Automatic Message & Story Cleanup Engine
setupMessageCleanup(io);

// 9. Boot Server on Port 3000
const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log('====================================================');
  console.log(` Arena Games Backend is live on port ${PORT}`);
  console.log(` Public API URL:                https://api.rubylune.com/api/health`);
  console.log(` Admin Web Panel URL:           https://api.rubylune.com/admin/login.html`);
  console.log(` Default Admin Username:        admin`);
  console.log(` Default Admin Password:        admin123`);
  console.log('====================================================');
});

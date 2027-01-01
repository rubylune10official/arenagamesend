const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const bcrypt = require('bcryptjs');

const dbPath = path.resolve(__dirname, 'arena_games.db');
const db = new DatabaseSync(dbPath);

// Enable WAL mode & foreign keys for concurrent performance
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

// Compatibility wrapper: Converts BigInt IDs to standard Numbers for JSON APIs
const originalPrepare = db.prepare.bind(db);
db.prepare = function (sql) {
  const stmt = originalPrepare(sql);
  const originalRun = stmt.run.bind(stmt);
  stmt.run = function (...params) {
    const res = originalRun(...params);
    return {
      changes: res.changes,
      lastInsertRowid: Number(res.lastInsertRowid)
    };
  };
  return stmt;
};

// Standard transaction helper for atomic database writes
db.transaction = function (fn) {
  return function (...args) {
    db.exec("BEGIN;");
    try {
      const result = fn(...args);
      db.exec("COMMIT;");
      return result;
    } catch (err) {
      db.exec("ROLLBACK;");
      throw err;
    }
  };
};

function initializeDatabase() {
  const schema = `
    -- 1. Mobile App Users (With Premium Membership fields)
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      status TEXT CHECK(status IN ('active', 'blocked')) DEFAULT 'active',
      fcm_token TEXT,
      is_premium INTEGER DEFAULT 0,
      premium_plan TEXT DEFAULT NULL,
      premium_expires_at INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_active DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_seen INTEGER DEFAULT 0
    );

    -- 2. Admin Accounts
    CREATE TABLE IF NOT EXISTS admin_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT DEFAULT 'admin',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- 3. Admin-Created Chat Personas (With Auto-Reply Folder Settings)
    CREATE TABLE IF NOT EXISTS admin_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      display_name TEXT NOT NULL,
      username TEXT UNIQUE NOT NULL,
      profile_picture TEXT,
      bio TEXT,
      status TEXT CHECK(status IN ('active', 'inactive')) DEFAULT 'active',
      auto_reply_enabled INTEGER DEFAULT 0,
      auto_reply_folder_id INTEGER DEFAULT NULL,
      last_seen INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- 4. Conversations (App User <-> Admin Persona)
    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      app_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      admin_profile_id INTEGER NOT NULL REFERENCES admin_profiles(id) ON DELETE CASCADE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(app_user_id, admin_profile_id)
    );

    -- 5. Media Table
    CREATE TABLE IF NOT EXISTS media (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER REFERENCES conversations(id) ON DELETE CASCADE,
      sender_profile_id INTEGER REFERENCES admin_profiles(id) ON DELETE SET NULL,
      recipient_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      media_type TEXT CHECK(media_type IN ('photo', 'video')) NOT NULL,
      file_path TEXT DEFAULT '',
      file_url TEXT DEFAULT '',
      blurred_preview_url TEXT DEFAULT '',
      thumbnail_url TEXT DEFAULT '',
      required_ads INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- 6. Messages Table (Text, Photo, Video, Voice/Audio - 24h Expiry)
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_type TEXT CHECK(sender_type IN ('user', 'admin')) NOT NULL,
      sender_id INTEGER NOT NULL,
      message_type TEXT CHECK(message_type IN ('text', 'photo', 'video', 'audio')) NOT NULL DEFAULT 'text',
      message_text TEXT,
      media_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
      audio_url TEXT DEFAULT '',
      sent_at INTEGER NOT NULL,
      delivered_at INTEGER,
      seen_at INTEGER,
      expires_at INTEGER NOT NULL
    );

    -- 7. Media Unlocks Ledger
    CREATE TABLE IF NOT EXISTS media_unlocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      media_id INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      completed_ads INTEGER DEFAULT 0,
      unlock_status TEXT CHECK(unlock_status IN ('locked', 'unlocked')) DEFAULT 'locked',
      unlocked_at DATETIME,
      viewed_at DATETIME,
      UNIQUE(media_id, user_id)
    );

    -- 8. Ad Reward Transactions Ledger
    CREATE TABLE IF NOT EXISTS ad_reward_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      media_id INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
      reward_reference TEXT UNIQUE NOT NULL,
      verification_status TEXT CHECK(verification_status IN ('verified', 'failed')) DEFAULT 'verified',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- 9. Instagram-Style Stories (24h Auto-Expiry)
    CREATE TABLE IF NOT EXISTS stories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_profile_id INTEGER NOT NULL REFERENCES admin_profiles(id) ON DELETE CASCADE,
      story_type TEXT CHECK(story_type IN ('photo', 'text')) NOT NULL,
      media_url TEXT,
      caption TEXT,
      link_url TEXT,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );

    -- 10. Channels (Public & Private Visibility)
    CREATE TABLE IF NOT EXISTS channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      profile_picture TEXT,
      description TEXT,
      visibility TEXT CHECK(visibility IN ('public', 'private')) DEFAULT 'public',
      status TEXT CHECK(status IN ('active', 'inactive')) DEFAULT 'active',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- 11. Channel Followers
    CREATE TABLE IF NOT EXISTS channel_followers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      followed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(channel_id, user_id)
    );

    -- 12. Channel Posts (Text, Photo, Bunny Video, Game Posts, and Channel Link Posts)
    CREATE TABLE IF NOT EXISTS channel_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      post_type TEXT CHECK(post_type IN ('text', 'photo', 'video', 'game', 'channel_link')) NOT NULL,
      caption TEXT,
      game_title TEXT DEFAULT '',
      game_url TEXT DEFAULT '',
      target_channel_id INTEGER DEFAULT NULL,
      media_url TEXT,
      thumbnail_url TEXT,
      ads_enabled INTEGER DEFAULT 0,
      required_ads INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- 13. Post Reactions
    CREATE TABLE IF NOT EXISTS post_reactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL REFERENCES channel_posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reaction_type TEXT CHECK(reaction_type IN ('like', 'love', 'laugh', 'fire')) NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(post_id, user_id)
    );

    -- 14. In-App & Push Notifications
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      notification_type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      reference_id TEXT,
      is_read INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- 15. Auto-Reply Media Folders
    CREATE TABLE IF NOT EXISTS media_folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- 16. Auto-Reply Folder Items (Supports Text, Photo & Video)
    CREATE TABLE IF NOT EXISTS folder_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      folder_id INTEGER NOT NULL REFERENCES media_folders(id) ON DELETE CASCADE,
      item_type TEXT CHECK(item_type IN ('text', 'photo', 'video')) NOT NULL,
      title TEXT DEFAULT '',
      file_url TEXT DEFAULT '',
      thumbnail_url TEXT DEFAULT '',
      required_ads INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- 17. Auto-Reply Sequence Progress Logs
    CREATE TABLE IF NOT EXISTS auto_reply_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      folder_item_id INTEGER NOT NULL REFERENCES folder_items(id) ON DELETE CASCADE,
      sent_at INTEGER NOT NULL
    );

    -- 18. Groups (Created by Admin, Persona-Only Posting)
    CREATE TABLE IF NOT EXISTS groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      photo_url TEXT DEFAULT '',
      description TEXT DEFAULT '',
      status TEXT CHECK(status IN ('active', 'inactive')) DEFAULT 'active',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- 19. Group Members (Joined Mobile Users)
    CREATE TABLE IF NOT EXISTS group_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(group_id, user_id)
    );

    -- 20. Group Messages (Sent as Selected Persona)
    CREATE TABLE IF NOT EXISTS group_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      sender_profile_id INTEGER NOT NULL REFERENCES admin_profiles(id) ON DELETE CASCADE,
      message_type TEXT CHECK(message_type IN ('text', 'photo', 'video', 'text_photo_link')) NOT NULL,
      message_text TEXT DEFAULT '',
      media_url TEXT DEFAULT '',
      link_url TEXT DEFAULT '',
      link_button_text TEXT DEFAULT 'Open Link',
      required_ads INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    -- 21. Group Message Views (Unique view per user per message)
    CREATE TABLE IF NOT EXISTS group_message_views (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id INTEGER NOT NULL REFERENCES group_messages(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      viewed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(message_id, user_id)
    );

    -- 22. Group Message Reactions (like, love, angry)
    CREATE TABLE IF NOT EXISTS group_message_reactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id INTEGER NOT NULL REFERENCES group_messages(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reaction_type TEXT CHECK(reaction_type IN ('like', 'love', 'angry')) NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(message_id, user_id)
    );

    -- 23. Group Media Ad Unlocks
    CREATE TABLE IF NOT EXISTS group_media_unlocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id INTEGER NOT NULL REFERENCES group_messages(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      completed_ads INTEGER DEFAULT 0,
      unlock_status TEXT CHECK(unlock_status IN ('locked', 'unlocked')) DEFAULT 'locked',
      UNIQUE(message_id, user_id)
    );
  `;

  db.exec(schema);

  // =========================================================================
  // REMOVE LEGACY TRUTH & DARE RECORDS / TABLES
  // =========================================================================
  try { db.exec("DELETE FROM messages WHERE message_type IN ('td_card', 'td_invite');"); } catch (_) {}
  try { db.exec("DROP TABLE IF EXISTS truth_dare_turns;"); } catch (_) {}
  try { db.exec("DROP TABLE IF EXISTS truth_dare_sessions;"); } catch (_) {}
  try { db.exec("DROP TABLE IF EXISTS truth_dare_questions;"); } catch (_) {}

  // =========================================================================
  // AUTOMATIC SCHEMA MIGRATIONS (Protects existing databases from crashes)
  // =========================================================================
  try { db.exec("ALTER TABLE users ADD COLUMN last_seen INTEGER DEFAULT 0;"); } catch (_) {}
  try { db.exec("ALTER TABLE users ADD COLUMN is_premium INTEGER DEFAULT 0;"); } catch (_) {}
  try { db.exec("ALTER TABLE users ADD COLUMN premium_plan TEXT DEFAULT NULL;"); } catch (_) {}
  try { db.exec("ALTER TABLE users ADD COLUMN premium_expires_at INTEGER DEFAULT 0;"); } catch (_) {}
  try { db.exec("ALTER TABLE admin_profiles ADD COLUMN last_seen INTEGER DEFAULT 0;"); } catch (_) {}
  try { db.exec("ALTER TABLE admin_profiles ADD COLUMN auto_reply_enabled INTEGER DEFAULT 0;"); } catch (_) {}
  try { db.exec("ALTER TABLE admin_profiles ADD COLUMN auto_reply_folder_id INTEGER DEFAULT NULL;"); } catch (_) {}
  try { db.exec("ALTER TABLE messages ADD COLUMN audio_url TEXT DEFAULT '';"); } catch (_) {}
  try { db.exec("ALTER TABLE media ADD COLUMN file_path TEXT DEFAULT '';"); } catch (_) {}
  try { db.exec("ALTER TABLE media ADD COLUMN file_url TEXT DEFAULT '';"); } catch (_) {}
  try { db.exec("ALTER TABLE media ADD COLUMN blurred_preview_url TEXT DEFAULT '';"); } catch (_) {}
  try { db.exec("ALTER TABLE media ADD COLUMN thumbnail_url TEXT DEFAULT '';"); } catch (_) {}
  try { db.exec("ALTER TABLE channels ADD COLUMN visibility TEXT DEFAULT 'public';"); } catch (_) {}
  try { db.exec("ALTER TABLE channel_posts ADD COLUMN game_title TEXT DEFAULT '';"); } catch (_) {}
  try { db.exec("ALTER TABLE channel_posts ADD COLUMN game_url TEXT DEFAULT '';"); } catch (_) {}
  try { db.exec("ALTER TABLE channel_posts ADD COLUMN target_channel_id INTEGER DEFAULT NULL;"); } catch (_) {}

  // Migrate messages table safely if existing DB lacks 'audio'
  try {
    const tableInfo = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='messages'").get();
    if (tableInfo && !tableInfo.sql.includes("'audio'")) {
      db.exec("PRAGMA foreign_keys = OFF;");
      db.exec("PRAGMA legacy_alter_table = ON;");
      db.transaction(() => {
        db.exec("ALTER TABLE messages RENAME TO messages_backup;");
        db.exec(`
          CREATE TABLE messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
            sender_type TEXT CHECK(sender_type IN ('user', 'admin')) NOT NULL,
            sender_id INTEGER NOT NULL,
            message_type TEXT CHECK(message_type IN ('text', 'photo', 'video', 'audio')) NOT NULL DEFAULT 'text',
            message_text TEXT,
            media_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
            audio_url TEXT DEFAULT '',
            sent_at INTEGER NOT NULL,
            delivered_at INTEGER,
            seen_at INTEGER,
            expires_at INTEGER NOT NULL
          );
        `);
        db.exec(`
          INSERT INTO messages (id, conversation_id, sender_type, sender_id, message_type, message_text, media_id, audio_url, sent_at, delivered_at, seen_at, expires_at)
          SELECT id, conversation_id, sender_type, sender_id, message_type, message_text, media_id, COALESCE(audio_url, ''), sent_at, delivered_at, seen_at, expires_at FROM messages_backup;
        `);
        db.exec("DROP TABLE messages_backup;");
      })();
      db.exec("PRAGMA legacy_alter_table = OFF;");
      db.exec("PRAGMA foreign_keys = ON;");
    }
  } catch (err) {
    db.exec("PRAGMA legacy_alter_table = OFF;");
    db.exec("PRAGMA foreign_keys = ON;");
  }

  // Migrate channel_posts table safely if existing DB lacks 'channel_link'
  try {
    const cpInfo = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='channel_posts'").get();
    if (cpInfo && !cpInfo.sql.includes("'channel_link'")) {
      db.exec("PRAGMA foreign_keys = OFF;");
      db.exec("PRAGMA legacy_alter_table = ON;");
      db.transaction(() => {
        db.exec("ALTER TABLE channel_posts RENAME TO channel_posts_backup;");
        db.exec(`
          CREATE TABLE channel_posts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
            post_type TEXT CHECK(post_type IN ('text', 'photo', 'video', 'game', 'channel_link')) NOT NULL,
            caption TEXT,
            game_title TEXT DEFAULT '',
            game_url TEXT DEFAULT '',
            target_channel_id INTEGER DEFAULT NULL,
            media_url TEXT,
            thumbnail_url TEXT,
            ads_enabled INTEGER DEFAULT 0,
            required_ads INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `);
        db.exec(`
          INSERT INTO channel_posts (id, channel_id, post_type, caption, game_title, game_url, target_channel_id, media_url, thumbnail_url, ads_enabled, required_ads, created_at)
          SELECT id, channel_id, post_type, caption, COALESCE(game_title, ''), COALESCE(game_url, ''), target_channel_id, media_url, thumbnail_url, ads_enabled, required_ads, created_at FROM channel_posts_backup;
        `);
        db.exec("DROP TABLE channel_posts_backup;");
      })();
      db.exec("PRAGMA legacy_alter_table = OFF;");
      db.exec("PRAGMA foreign_keys = ON;");
    }
  } catch (err) {
    db.exec("PRAGMA legacy_alter_table = OFF;");
    db.exec("PRAGMA foreign_keys = ON;");
  }

  // Migrate folder_items table safely if existing DB lacks 'text'
  try {
    const fiInfo = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='folder_items'").get();
    if (fiInfo && !fiInfo.sql.includes("'text'")) {
      db.exec("PRAGMA foreign_keys = OFF;");
      db.exec("PRAGMA legacy_alter_table = ON;");
      db.transaction(() => {
        db.exec("ALTER TABLE folder_items RENAME TO folder_items_backup;");
        db.exec(`
          CREATE TABLE folder_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            folder_id INTEGER NOT NULL REFERENCES media_folders(id) ON DELETE CASCADE,
            item_type TEXT CHECK(item_type IN ('text', 'photo', 'video')) NOT NULL,
            title TEXT DEFAULT '',
            file_url TEXT DEFAULT '',
            thumbnail_url TEXT DEFAULT '',
            required_ads INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `);
        db.exec(`
          INSERT INTO folder_items (id, folder_id, item_type, title, file_url, thumbnail_url, required_ads, created_at)
          SELECT id, folder_id, item_type, title, COALESCE(file_url, ''), COALESCE(thumbnail_url, ''), required_ads, created_at FROM folder_items_backup;
        `);
        db.exec("DROP TABLE folder_items_backup;");
      })();
      db.exec("PRAGMA legacy_alter_table = OFF;");
      db.exec("PRAGMA foreign_keys = ON;");
      console.log('[Database] Migrated folder_items table to support text messages.');
    }
  } catch (err) {
    db.exec("PRAGMA legacy_alter_table = OFF;");
    db.exec("PRAGMA foreign_keys = ON;");
  }

  // Performance Indexes
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_messages_expiry ON messages(expires_at);
    CREATE INDEX IF NOT EXISTS idx_stories_expiry ON stories(expires_at);
    CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
    CREATE INDEX IF NOT EXISTS idx_group_messages_group ON group_messages(group_id);
    CREATE INDEX IF NOT EXISTS idx_auto_reply_logs_conv ON auto_reply_logs(conversation_id);
  `);

  // =========================================================================
  // DEFAULT DATA SEEDING
  // =========================================================================

  // 1. Seed Default Admin Account: admin / admin123
  const existingAdmin = db.prepare("SELECT id FROM admin_accounts LIMIT 1").get();
  if (!existingAdmin) {
    const hash = bcrypt.hashSync('admin123', 10);
    db.prepare("INSERT INTO admin_accounts (username, password_hash, role) VALUES ('admin', ?, 'superadmin')").run(hash);
  }

  // 2. Seed Default Personas
  const existingProfiles = db.prepare("SELECT COUNT(*) AS count FROM admin_profiles").get();
  if (existingProfiles.count === 0) {
    db.prepare(`
      INSERT INTO admin_profiles (display_name, username, bio, status, last_seen)
      VALUES 
        ('Anesha', 'anesha', 'Hey! Ready to chat and share fun moments.', 'active', ?),
        ('Arena Support', 'support', 'Official 24/7 Arena Games Support Desk.', 'active', ?)
    `).run(Date.now(), Date.now());
  }

  // 3. Seed Default Broadcast Channel
  const existingChannels = db.prepare("SELECT COUNT(*) AS count FROM channels").get();
  if (existingChannels.count === 0) {
    const ch = db.prepare(`
      INSERT INTO channels (name, slug, description, visibility, status)
      VALUES ('Arena Games Official', 'arena_official', 'Welcome to the official Arena Games announcements channel!', 'public', 'active')
    `).run();

    db.prepare(`
      INSERT INTO channel_posts (channel_id, post_type, caption, ads_enabled, required_ads)
      VALUES (?, 'text', 'Welcome to Arena Games! Stay tuned here for daily tournament announcements, updates, and rewards.', 0, 0)
    `).run(ch.lastInsertRowid);
  }
}

initializeDatabase();

module.exports = db;

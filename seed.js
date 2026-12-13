const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');

// Gleicher Datenordner wie server.js (PORTAL_DATA_DIR nur für Tests)
const dbDir = process.env.PORTAL_DATA_DIR || path.join(__dirname, 'db');
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const db = new Database(path.join(dbDir, 'onboarding.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'employee',
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS document_folders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    parent_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (parent_id) REFERENCES document_folders(id)
  );
  CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    folder_id INTEGER,
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    description TEXT,
    uploaded_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (folder_id) REFERENCES document_folders(id)
  );
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
`);

// Leere Datenbank = allererstes Einrichten. Nur dann kommen Beispielinhalte dazu.
const freshDatabase = db.prepare('SELECT COUNT(*) as cnt FROM users').get().cnt === 0;

// Erstes Admin-Konto nur, solange es gar keins gibt. Sonst käme das gelöschte Konto mit bekanntem Passwort
// bei jedem erneuten Aufruf zurück. Das Passwort muss beim ersten Anmelden geändert werden.
if (db.prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'").get().cnt === 0) {
  const adminHash = bcrypt.hashSync('admin123', 10);
  db.prepare(`INSERT OR IGNORE INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, 'admin')`).run('admin', adminHash, 'Administrator');
  console.log('✓ Admin-Account: admin / admin123');
}

// Standardordner und Willkommens-Ankündigung gibt es nur beim allerersten Einrichten.
// Ein Merker in settings verhindert, dass etwas, das der Admin gelöscht hat, bei einem
// erneuten Aufruf von seed.js wieder auftaucht.
const alreadySeeded = db.prepare("SELECT value FROM settings WHERE key = 'initial_content_seeded'").get();
if (!alreadySeeded && freshDatabase) {
  const folderCount = db.prepare('SELECT COUNT(*) as cnt FROM document_folders').get().cnt;
  if (folderCount === 0) {
    const folders = ['Anleitungen', 'Datenblätter', 'Rezepte', 'Sicherheit'];
    const insert = db.prepare('INSERT OR IGNORE INTO document_folders (name, parent_id) VALUES (?, NULL)');
    folders.forEach(name => insert.run(name));
    console.log(`✓ Ordner angelegt: ${folders.join(', ')}`);
  }
  const announcementCount = db.prepare('SELECT COUNT(*) as cnt FROM announcements').get().cnt;
  if (announcementCount === 0) {
    db.prepare('INSERT INTO announcements (title, body) VALUES (?, ?)').run(
      'Willkommen in der App von Munich Flavour',
      'Hier findet ihr ab jetzt Rezepte, Anleitungen und wichtige Infos zum Nachlesen.'
    );
    console.log('✓ Willkommens-Ankündigung angelegt');
  }
}
if (!alreadySeeded) db.prepare("INSERT INTO settings (key, value) VALUES ('initial_content_seeded', datetime('now'))").run();

console.log('Seed abgeschlossen.');

// Einmalige Bereinigung nach dem Entfernen von „Projekte (Test)“: Tabellen bt_* und Spalte users.is_test verschwinden
// aus einer bestehenden Datenbank, alles andere bleibt. Erfundene Daten.
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { entferneBetriebAltlasten } = require('../lib/altlasten');

function alteDatenbank() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, is_test INTEGER NOT NULL DEFAULT 0);
    INSERT INTO users (username, is_test) VALUES ('max.muster', 1), ('erika.test', 0);
    CREATE TABLE bt_access (user_id INTEGER PRIMARY KEY);
    CREATE TABLE bt_projekte (id INTEGER PRIMARY KEY, name TEXT);
    CREATE INDEX bt_projekte_name ON bt_projekte (name);
    CREATE TABLE bt_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE bta_andere (id INTEGER);
    CREATE TABLE ea_events (id INTEGER PRIMARY KEY);
    INSERT INTO bt_projekte (name) VALUES ('Testfeier');
  `);
  return db;
}
const tabellen = db => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(r => r.name);
const spalten = (db, t) => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);

test('löscht alle Tabellen bt_* und die Spalte is_test, lässt den Rest stehen', () => {
  const db = alteDatenbank();
  const r = entferneBetriebAltlasten(db);
  assert.deepEqual(tabellen(db), ['bta_andere', 'ea_events', 'users']);
  assert.deepEqual(spalten(db, 'users'), ['id', 'username']);
  assert.deepEqual(db.prepare('SELECT username FROM users ORDER BY id').all().map(u => u.username), ['max.muster', 'erika.test']);
  assert.deepEqual(r, { tabellen: 3, spalte: true });
});

test('ein zweiter Lauf und eine frische Datenbank ändern nichts', () => {
  const db = alteDatenbank();
  entferneBetriebAltlasten(db);
  assert.deepEqual(entferneBetriebAltlasten(db), { tabellen: 0, spalte: false });
  const frisch = new Database(':memory:');
  frisch.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT)');
  assert.deepEqual(entferneBetriebAltlasten(frisch), { tabellen: 0, spalte: false });
});

test('das Portal räumt beim Start einer bestehenden Datenbank auf', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-altlasten-'));
  const alt = new Database(path.join(dir, 'onboarding.db'));
  alt.exec('CREATE TABLE bt_access (user_id INTEGER PRIMARY KEY); CREATE TABLE bt_projekte (id INTEGER PRIMARY KEY, name TEXT)');
  alt.close();
  process.env.PORTAL_DATA_DIR = dir;
  const { db } = require('../server');
  assert.deepEqual(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'bt\\_%' ESCAPE '\\'").all(), []);
});

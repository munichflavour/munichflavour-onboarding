'use strict';
// Rentman-Ablösung, Phase 0: Tabellen, Entwickler-Stufe und Zugang (modules/betrieb/schema.js, access.js). Nur Testpersonen.
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { migrate, getMeta, setMeta } = require('../modules/betrieb/schema');
const { getModus, developerNames, isDeveloper, hasAccess } = require('../modules/betrieb/access');

function freshDb() {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'employee')`);
  migrate(db);
  return db;
}
const addUser = (db, username, role = 'employee') =>
  Number(db.prepare("INSERT INTO users (username, password_hash, full_name, role) VALUES (?, 'x', ?, ?)").run(username, username, role).lastInsertRowid);

test('migrate legt bt_meta, bt_access und users.is_test an und lässt sich wiederholen', () => {
  const db = freshDb();
  migrate(db);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'bt_%' ORDER BY name").all().map(r => r.name);
  // Phase 0: bt_access, bt_meta; Phase 1 (Kunden, Orte, Lager): die Stammtabellen und das Importprotokoll;
  // Phase 2a (Projekte und Material): Status, Projektarten, Projekte mit Gruppen, Material und Verlauf, Anzahl im Lager
  assert.deepEqual(tables, ['bt_access', 'bt_ansprechpartner', 'bt_anzahl', 'bt_art_regeln', 'bt_artikel', 'bt_import_laeufe', 'bt_kontakte',
    'bt_meta', 'bt_ordner', 'bt_projekt_gruppen', 'bt_projekt_material', 'bt_projekt_verlauf', 'bt_projektarten', 'bt_projekte', 'bt_set_inhalt', 'bt_status',
    'bt_steuerklassen']);
  migrate(db);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type = 'table' AND name LIKE 'bt_%'").get().n, tables.length);
  const cols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  assert.ok(cols.includes('is_test'));
  const id = addUser(db, 'neu');
  assert.equal(db.prepare('SELECT is_test FROM users WHERE id = ?').get(id).is_test, 0);
  assert.ok(Number(getMeta(db, 'schema_version')) >= 1);
});

test('getModus ist ohne Eintrag schatten', () => {
  const db = freshDb();
  assert.equal(getModus(db), 'schatten');
  setMeta(db, 'modus', 'live');
  assert.equal(getModus(db), 'live');
  setMeta(db, 'modus', 'irgendwas');
  assert.equal(getModus(db), 'schatten');
});

test('isDeveloper: nur Admins aus PORTAL_ENTWICKLER, Leerzeichen egal', (t) => {
  const before = process.env.PORTAL_ENTWICKLER;
  t.after(() => { if (before === undefined) delete process.env.PORTAL_ENTWICKLER; else process.env.PORTAL_ENTWICKLER = before; });
  const db = freshDb();
  const chef = addUser(db, 'chef', 'admin');
  const buero = addUser(db, 'buero', 'admin');
  const andere = addUser(db, 'andere', 'employee');
  process.env.PORTAL_ENTWICKLER = ' chef , andere,, ';
  assert.deepEqual(developerNames(), ['chef', 'andere']);
  assert.equal(isDeveloper(db, chef), true);
  assert.equal(isDeveloper(db, buero), false);
  assert.equal(isDeveloper(db, andere), false);
  assert.equal(isDeveloper(db, 9999), false);
  assert.equal(isDeveloper(db, undefined), false);
  process.env.PORTAL_ENTWICKLER = '';
  assert.equal(isDeveloper(db, chef), false);
  delete process.env.PORTAL_ENTWICKLER;
  assert.equal(isDeveloper(db, chef), false);
});

test('hasAccess: Entwickler immer, sonst nur mit bt_access-Zeile zu existierendem Konto', (t) => {
  const before = process.env.PORTAL_ENTWICKLER;
  t.after(() => { if (before === undefined) delete process.env.PORTAL_ENTWICKLER; else process.env.PORTAL_ENTWICKLER = before; });
  process.env.PORTAL_ENTWICKLER = 'chef';
  const db = freshDb();
  const chef = addUser(db, 'chef', 'admin');
  const ma = addUser(db, 'ma');
  assert.equal(hasAccess(db, chef), true);
  assert.equal(hasAccess(db, ma), false);
  db.prepare('INSERT INTO bt_access (user_id) VALUES (?)').run(ma);
  assert.equal(hasAccess(db, ma), true);
  db.prepare('INSERT INTO bt_access (user_id) VALUES (?)').run(4242);
  assert.equal(hasAccess(db, 4242), false);
  assert.equal(hasAccess(db, undefined), false);
});

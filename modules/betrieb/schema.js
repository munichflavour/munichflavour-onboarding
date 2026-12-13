// Tabellen der Rentman-Ablösung (Schattenbetrieb, Konzept docs/superpowers/specs/2026-12-13-rentman-abloesung-design.md).
// Änderungen als neuer Eintrag in MIGRATIONS, bestehende Einträge nie ändern.
// bt_meta: Einstellungen des Moduls (schema_version, modus, letzter Bericht der Bestandsaufnahme).
// bt_access: wer die neuen Bereiche schon im Schattenbetrieb sieht (der Entwickler-Admin immer, siehe access.js).
const MIGRATIONS = [
  `
  CREATE TABLE bt_access (
    user_id INTEGER PRIMARY KEY,
    since TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
];

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS bt_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  let version = Number(getMeta(db, 'schema_version') || 0);
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version];
    db.transaction(() => {
      db.exec(sql);
      version += 1;
      setMeta(db, 'schema_version', version);
    })();
  }
  // Testkonto: festes Kennzeichen, nie über den Namen erkannt. Zählt in den neuen Bereichen nirgends mit.
  const cols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (cols.length && !cols.includes('is_test')) db.exec('ALTER TABLE users ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0');
  return version;
}

const getMeta = (db, key) => db.prepare('SELECT value FROM bt_meta WHERE key = ?').get(key)?.value ?? null;
const setMeta = (db, key, value) => db.prepare('INSERT OR REPLACE INTO bt_meta (key, value) VALUES (?, ?)').run(key, String(value));

module.exports = { migrate, MIGRATIONS, getMeta, setMeta };

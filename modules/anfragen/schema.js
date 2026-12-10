// Tabelle der Anfragen (Website-Formular und von Hand). Änderungen als neuer Eintrag in MIGRATIONS,
// bestehende Einträge nie ändern.
const MIGRATIONS = [
  // 1: Grundstruktur
  `
  CREATE TABLE anfragen (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    netlify_id TEXT UNIQUE,
    quelle TEXT NOT NULL CHECK (quelle IN ('netlify','hand')),
    form_name TEXT,
    eingang_at TEXT NOT NULL,
    felder TEXT NOT NULL,                  -- JSON der Felder (key, label, value)
    status TEXT NOT NULL DEFAULT 'neu' CHECK (status IN ('neu','in_arbeit','angelegt','abgelehnt')),
    status_by INTEGER,
    status_at TEXT,
    fortschritt TEXT,                      -- JSON, Schritte beim Anlegen in Rentman
    rentman_project_id INTEGER,
    rentman_project_number TEXT,
    created_by INTEGER
  );
  CREATE INDEX idx_anfragen_status ON anfragen(status, eingang_at);
  `,
  // 2: Testanfragen löschen. Die Zeile bleibt mit Löschvermerk, damit eine erneute Zustellung vom Formular
  // (gleiche netlify_id) sie nicht wieder anlegt; überall sonst zählt sie nicht mehr.
  `
  ALTER TABLE anfragen ADD COLUMN geloescht_at TEXT;
  ALTER TABLE anfragen ADD COLUMN geloescht_by INTEGER;
  `,
];

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS anfragen_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const row = db.prepare("SELECT value FROM anfragen_meta WHERE key = 'schema_version'").get();
  let version = row ? Number(row.value) : 0;
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version];
    db.transaction(() => {
      db.exec(sql);
      version += 1;
      db.prepare("INSERT OR REPLACE INTO anfragen_meta (key, value) VALUES ('schema_version', ?)").run(String(version));
    })();
  }
  return version;
}

module.exports = { migrate, MIGRATIONS };

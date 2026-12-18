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
  // 3: Rückrufe von der Website (Spalte art) und Status „zurueckgerufen“. SQLite ändert eine CHECK-Regel nur über eine
  // neue Tabelle: alles wird mit gleicher id übernommen, danach umbenannt.
  `
  CREATE TABLE anfragen_neu (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    netlify_id TEXT UNIQUE,
    quelle TEXT NOT NULL CHECK (quelle IN ('netlify','hand')),
    form_name TEXT,
    art TEXT NOT NULL DEFAULT 'anfrage' CHECK (art IN ('anfrage','rueckruf')),
    eingang_at TEXT NOT NULL,
    felder TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'neu' CHECK (status IN ('neu','in_arbeit','angelegt','abgelehnt','zurueckgerufen')),
    status_by INTEGER,
    status_at TEXT,
    fortschritt TEXT,
    rentman_project_id INTEGER,
    rentman_project_number TEXT,
    created_by INTEGER,
    geloescht_at TEXT,
    geloescht_by INTEGER
  );
  INSERT INTO anfragen_neu (id, netlify_id, quelle, form_name, eingang_at, felder, status, status_by, status_at, fortschritt,
    rentman_project_id, rentman_project_number, created_by, geloescht_at, geloescht_by)
  SELECT id, netlify_id, quelle, form_name, eingang_at, felder, status, status_by, status_at, fortschritt,
    rentman_project_id, rentman_project_number, created_by, geloescht_at, geloescht_by FROM anfragen;
  DROP TABLE anfragen;
  ALTER TABLE anfragen_neu RENAME TO anfragen;
  CREATE INDEX idx_anfragen_status ON anfragen(status, eingang_at);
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

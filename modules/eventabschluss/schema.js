// Tabellen des Eventabschlusses. Änderungen als neuer Eintrag in MIGRATIONS, bestehende Einträge nie ändern.
// ea_crew, ea_events und ea_assignments sind ein Abbild der Crew-Planung aus Rentman (Abgleich in sync.js),
// ea_reports und ea_history gehören der App: abgeschickte Listen bleiben, auch wenn Rentman sich ändert.
const MIGRATIONS = [
  `
  CREATE TABLE ea_crew (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT
  );
  CREATE TABLE ea_events (
    project_id TEXT PRIMARY KEY,
    number TEXT,
    name TEXT NOT NULL,
    status_name TEXT,
    confirmed_seen INTEGER NOT NULL DEFAULT 0,   -- einmal bestätigt gesehen, bleibt es ein Event
    cancelled INTEGER NOT NULL DEFAULT 0,        -- abgesagt oder storniert
    gone INTEGER NOT NULL DEFAULT 0,             -- fehlt in Rentman
    first_start TEXT,                            -- frühester Beginn einer Einteilung (ISO, UTC)
    last_start TEXT,                             -- Beginn der spätesten Einteilung: ab hier ausfüllbar
    last_end TEXT,                               -- Ende der spätesten Einteilung: ab hier offen
    synced_at TEXT
  );
  CREATE TABLE ea_assignments (
    project_id TEXT NOT NULL,
    crew_id TEXT NOT NULL,
    start TEXT NOT NULL,
    end TEXT NOT NULL,
    PRIMARY KEY (project_id, crew_id, start)
  );
  CREATE INDEX idx_ea_assignments_crew ON ea_assignments(crew_id, start);
  CREATE TABLE ea_reports (
    project_id TEXT PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('offen','eingegangen','ohne')),
    data TEXT,                                   -- JSON der Angaben
    snapshot TEXT,                               -- JSON: Name, Nummer, Datum beim Abschicken
    by_user INTEGER,
    by_name TEXT,
    at TEXT,
    reason TEXT                                  -- Grund bei "ohne Liste geschlossen"
  );
  CREATE TABLE ea_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL,
    action TEXT NOT NULL,                        -- abgeschickt, geaendert, geoeffnet, ohne
    by_user INTEGER,
    by_name TEXT,
    at TEXT NOT NULL,
    before TEXT                                  -- JSON der vorherigen Fassung
  );
  CREATE INDEX idx_ea_history_project ON ea_history(project_id, id);
  `,
  // 2: gebuchtes Material je Event (Getränkegruppen aus Rentman, JSON) und Zeitpunkt des letzten Lesens.
  `
  ALTER TABLE ea_events ADD COLUMN material TEXT;
  ALTER TABLE ea_events ADD COLUMN material_at TEXT;
  `,
  // 3: Rentman-Personen, die der Admin ausblendet (Platzhalter wie „Aushilfe“, Inhaber): kein Hinweis „ohne App-Konto“,
  // nicht vorgeschlagen in der Auftragszeit.
  `
  ALTER TABLE ea_crew ADD COLUMN ignored INTEGER NOT NULL DEFAULT 0;
  `,
  // 4: Rechnung in Rentman gestellt (vom Admin markiert); Wieder öffnen setzt zurück.
  `
  ALTER TABLE ea_reports ADD COLUMN invoiced_at TEXT;
  ALTER TABLE ea_reports ADD COLUMN invoiced_by TEXT;
  `,
  // 5: Erinnerungen verschickt (Push an die Mitarbeiter am Eventende, an die Admins bei überfälliger Liste).
  `
  ALTER TABLE ea_events ADD COLUMN end_push_at TEXT;
  ALTER TABLE ea_events ADD COLUMN overdue_push_at TEXT;
  `,
  // 6: Kunde und Ort aus Rentman (Verweise aus /projects, Namen und Anschrift aus /contacts). *_seen: Kontakt, zu dem der
  // gespeicherte Name gehört; contacts_at: letztes vollständiges Lesen.
  `
  ALTER TABLE ea_events ADD COLUMN customer_id TEXT;
  ALTER TABLE ea_events ADD COLUMN location_id TEXT;
  ALTER TABLE ea_events ADD COLUMN customer_name TEXT;
  ALTER TABLE ea_events ADD COLUMN customer_seen TEXT;
  ALTER TABLE ea_events ADD COLUMN location_name TEXT;
  ALTER TABLE ea_events ADD COLUMN location_address TEXT;
  ALTER TABLE ea_events ADD COLUMN location_seen TEXT;
  ALTER TABLE ea_events ADD COLUMN contacts_at TEXT;
  `,
  // 7: Funktion und Bemerkung für die Crew je Einteilung (Einsätze in der App, modules/einsatz).
  `
  ALTER TABLE ea_assignments ADD COLUMN function_name TEXT;
  ALTER TABLE ea_assignments ADD COLUMN crew_remark TEXT;
  `,
];

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS ea_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const row = db.prepare("SELECT value FROM ea_meta WHERE key = 'schema_version'").get();
  let version = row ? Number(row.value) : 0;
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version];
    db.transaction(() => {
      db.exec(sql);
      version += 1;
      db.prepare("INSERT OR REPLACE INTO ea_meta (key, value) VALUES ('schema_version', ?)").run(String(version));
    })();
  }
  const cols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (cols.length && !cols.includes('rentman_crew_id')) db.exec('ALTER TABLE users ADD COLUMN rentman_crew_id TEXT');
  // 1 = der Admin hat die Zuordnung von Hand gesetzt (auch „Keine“); der Abgleich ändert sie dann nicht mehr.
  if (cols.length && !cols.includes('rentman_manual')) db.exec('ALTER TABLE users ADD COLUMN rentman_manual INTEGER NOT NULL DEFAULT 0');
  // Ausgeschieden (Personalakte, modules/personal/schema.js): autoMatch übergeht diese Konten.
  if (cols.length && !cols.includes('left_at')) db.exec('ALTER TABLE users ADD COLUMN left_at TEXT');
  // Die Zuordnung von Hand gibt es nicht mehr (Entscheidung des Inhabers): einmalig auflösen, danach ordnet der
  // Abgleich wieder nur über den gleichen Namen zu.
  if (cols.length && !getMeta(db, 'hand_aufgeloest')) {
    db.transaction(() => {
      db.prepare('UPDATE users SET rentman_crew_id = NULL, rentman_manual = 0 WHERE rentman_manual = 1').run();
      setMeta(db, 'hand_aufgeloest', new Date().toISOString());
    })();
  }
  return version;
}

const getMeta = (db, key) => db.prepare('SELECT value FROM ea_meta WHERE key = ?').get(key)?.value ?? null;
const setMeta = (db, key, value) => db.prepare('INSERT OR REPLACE INTO ea_meta (key, value) VALUES (?, ?)').run(key, String(value));

module.exports = { migrate, MIGRATIONS, getMeta, setMeta };

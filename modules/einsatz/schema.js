// Tabellen für Einsätze in der App (Verfügbarkeitsanfragen, Antworten, Verfügbarkeiten in Rentman, Absagen, Pushes zur
// Einteilung). Änderungen als neuer Eintrag in MIGRATIONS, bestehende Einträge nie ändern.
const MIGRATIONS = [
  `
  CREATE TABLE ei_invitations (
    id TEXT PRIMARY KEY,                 -- Rentman-Einladung
    crew_id TEXT NOT NULL,
    start TEXT NOT NULL,
    end TEXT NOT NULL,
    expiration TEXT,
    remark TEXT,
    function_id TEXT,
    function_name TEXT,
    project_id TEXT,
    project_name TEXT,
    project_number TEXT,
    rentman_answer TEXT,                 -- yes, no oder NULL (in Rentman selbst beantwortet)
    rentman_answered_at TEXT,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    gone INTEGER NOT NULL DEFAULT 0,     -- fehlt in Rentman (zurückgezogen, gelöscht)
    pushed_at TEXT
  );
  CREATE INDEX idx_ei_invitations_crew ON ei_invitations(crew_id, end);
  -- Verfügbarkeit, die die App in Rentman einträgt (Antwort oder bestätigte Absage). state: pending (schreiben),
  -- ok, error (nächster Lauf versucht neu), unsure (erst nachsehen), delete (löschen), deleted.
  CREATE TABLE ei_avail (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    crew_id TEXT NOT NULL,
    start TEXT NOT NULL,
    end TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('B','N')),
    remark TEXT NOT NULL,
    rentman_id TEXT,
    state TEXT NOT NULL DEFAULT 'pending',
    tries INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE ei_answers (
    invitation_id TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    day TEXT NOT NULL,
    start TEXT NOT NULL,
    end TEXT NOT NULL,
    answer TEXT NOT NULL CHECK (answer IN ('yes','no')),
    note TEXT,
    answered_at TEXT NOT NULL,
    avail_id INTEGER,
    PRIMARY KEY (invitation_id, user_id, day)
  );
  CREATE TABLE ei_cancellations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL,
    crew_id TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    start TEXT NOT NULL,
    end TEXT NOT NULL,
    reason TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('angefragt','zurueckgezogen','bestaetigt','abgelehnt')),
    created_at TEXT NOT NULL,
    decided_by TEXT,
    decided_at TEXT,
    admin_note TEXT,
    avail_id INTEGER,
    rentman_cleared_at TEXT
  );
  CREATE INDEX idx_ei_cancellations_user ON ei_cancellations(user_id, project_id);
  -- Zuletzt gemeldeter Stand je Person und Projekt (Fingerabdruck der Einteilung), damit nie doppelt gepusht wird.
  CREATE TABLE ei_notified (
    user_id INTEGER NOT NULL,
    project_id TEXT NOT NULL,
    fp TEXT NOT NULL,
    first_start TEXT NOT NULL,
    PRIMARY KEY (user_id, project_id)
  );
  CREATE TABLE ei_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,
  // 2: Wie oft eine Einladung am Stück in einer gelesenen Liste fehlte (erst ab 2 gilt sie als zurückgezogen).
  `ALTER TABLE ei_invitations ADD COLUMN missing INTEGER NOT NULL DEFAULT 0;`,
];

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS ei_version (v INTEGER NOT NULL)');
  const row = db.prepare('SELECT v FROM ei_version').get();
  let v = row ? row.v : 0;
  if (!row) db.prepare('INSERT INTO ei_version (v) VALUES (0)').run();
  while (v < MIGRATIONS.length) {
    const sql = MIGRATIONS[v];
    db.transaction(() => { db.exec(sql); v += 1; db.prepare('UPDATE ei_version SET v = ?').run(v); })();
  }
  return v;
}
const getMeta = (db, key) => db.prepare('SELECT value FROM ei_meta WHERE key = ?').get(key)?.value ?? null;
const setMeta = (db, key, value) => db.prepare('INSERT OR REPLACE INTO ei_meta (key, value) VALUES (?, ?)').run(key, String(value));
const delMeta = (db, key) => db.prepare('DELETE FROM ei_meta WHERE key = ?').run(key);

module.exports = { migrate, getMeta, setMeta, delMeta };

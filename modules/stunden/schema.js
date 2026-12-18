// Tabellen der Stundenerfassung. Änderungen als neuer Eintrag in MIGRATIONS, bestehende Einträge nie ändern.
const MIGRATIONS = [
  `
  CREATE TABLE st_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    day TEXT NOT NULL,                     -- Tag des Beginns, JJJJ-MM-TT (Berlin)
    start_at TEXT NOT NULL,                -- ISO, UTC
    end_at TEXT NOT NULL,
    pause_min INTEGER NOT NULL DEFAULT 0,
    kind TEXT NOT NULL CHECK (kind IN ('event','sonstiges')),
    project_id TEXT,
    label TEXT,
    created_by INTEGER,
    created_at TEXT,
    updated_at TEXT
  );
  CREATE INDEX idx_st_entries_user_day ON st_entries(user_id, day);
  CREATE TABLE st_dismissed (
    user_id INTEGER NOT NULL,
    project_id TEXT NOT NULL,
    day TEXT NOT NULL,                     -- je Tag, weil mehrtägige Events je Tag eine Einteilung haben
    PRIMARY KEY (user_id, project_id, day)
  );
  CREATE TABLE st_months (
    month TEXT NOT NULL,
    probe INTEGER NOT NULL,
    approved_at TEXT,
    approved_by INTEGER,
    PRIMARY KEY (month, probe)
  );
  CREATE TABLE st_month_rows (
    month TEXT NOT NULL,
    probe INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    mode TEXT,
    worked_min INTEGER,
    limit_min INTEGER,
    paid_min INTEGER,
    delta_min INTEGER,
    balance_after_min INTEGER,
    PRIMARY KEY (month, probe, user_id)
  );
  CREATE TABLE st_konto (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    at TEXT NOT NULL,
    min INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('start','freigabe','ruecknahme','hand')),
    month TEXT,
    probe INTEGER
  );
  CREATE TABLE st_push (
    user_id INTEGER NOT NULL,
    project_id TEXT NOT NULL,
    day TEXT NOT NULL,
    PRIMARY KEY (user_id, project_id, day)
  );
  CREATE TABLE st_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    entry_id INTEGER,
    month TEXT,
    action TEXT NOT NULL,
    note TEXT,
    by_name TEXT,
    at TEXT
  );
  `,
  // Verlauf: wer geändert hat (Konto) und eine kurze Beschreibung der Änderung.
  `
  ALTER TABLE st_log ADD COLUMN by_id INTEGER;
  ALTER TABLE st_log ADD COLUMN detail TEXT;
  `,
  // Aus Rentman übernommene Zeiteinträge: je Rentman-Eintrag der App-Eintrag, Prüfsumme der übernommenen Werte (hash)
  // und Inhalt des App-Eintrags danach (entry_sig, weicht er ab, wurde er in der App geändert).
  `
  CREATE TABLE st_import (
    rentman_id TEXT PRIMARY KEY,
    entry_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    month TEXT NOT NULL,
    hash TEXT NOT NULL,
    entry_sig TEXT NOT NULL,
    at TEXT
  );
  CREATE INDEX idx_st_import_month ON st_import(month);
  `,
];

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS st_meta (key TEXT PRIMARY KEY, value TEXT)');
  const row = db.prepare("SELECT value FROM st_meta WHERE key = 'version'").get();
  let version = row ? Number(row.value) : 0;
  while (version < MIGRATIONS.length) {
    db.transaction(() => {
      db.exec(MIGRATIONS[version]);
      version += 1;
      db.prepare("INSERT OR REPLACE INTO st_meta (key, value) VALUES ('version', ?)").run(String(version));
    })();
  }
}

module.exports = { migrate, MIGRATIONS };

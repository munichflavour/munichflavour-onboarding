// Tabellen der Personalakte. Änderungen als neuer Eintrag in MIGRATIONS, bestehende Einträge nie ändern.
// Personaldaten liegen bewusst getrennt von documents: eigene Tabellen, eigener Upload-Ordner, eigene Routen.
const MIGRATIONS = [
  `
  CREATE TABLE personal_profiles (
    user_id INTEGER PRIMARY KEY,
    birth_date TEXT,
    street TEXT,
    zip TEXT,
    city TEXT,
    phone TEXT,
    email TEXT,
    emergency_name TEXT,
    emergency_phone TEXT,
    entry_date TEXT,
    employment TEXT,                       -- minijob, werkstudent, teilzeit, vollzeit, aushilfe oder NULL
    werk_new INTEGER NOT NULL DEFAULT 0,   -- später zum Werkstudenten geworden: zählt für die Immatrikulation als neu
    clothing_size TEXT,
    notes TEXT,                            -- nur für Admins mit Freigabe
    license_classes TEXT,                  -- JSON-Liste, z. B. ["B","BE"]
    license_other TEXT,
    license_valid_until TEXT,
    license_checked_at TEXT,               -- ungenutzt (frühere Führerscheinprüfung)
    updated_at TEXT
  );
  CREATE TABLE personal_wages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    valid_from TEXT NOT NULL,
    cents INTEGER NOT NULL,
    by_name TEXT,
    at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE personal_docs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    title TEXT,
    doc_date TEXT,
    valid_until TEXT,
    stored_name TEXT NOT NULL,
    original_name TEXT,
    size INTEGER,
    by_name TEXT,
    by_self INTEGER NOT NULL DEFAULT 0,    -- vom Mitarbeiter selbst hochgeladen
    at TEXT DEFAULT (datetime('now')),
    seen_at TEXT                           -- von einem Admin angesehen
  );
  CREATE TABLE personal_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    at TEXT DEFAULT (datetime('now')),
    by_name TEXT,
    text TEXT NOT NULL
  );
  CREATE TABLE personal_push (
    user_id INTEGER NOT NULL,
    code TEXT NOT NULL,
    due_key TEXT NOT NULL,
    at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, code, due_key)
  );
  CREATE INDEX personal_wages_user ON personal_wages (user_id, valid_from);
  CREATE INDEX personal_docs_user ON personal_docs (user_id, kind);
  CREATE INDEX personal_log_user ON personal_log (user_id, id);
  `,
  // Führerschein ja (1), nein (0) oder nicht angegeben (NULL). Ablauf und Prüfung entfallen (Spalten bleiben ungenutzt).
  'ALTER TABLE personal_profiles ADD COLUMN license_has INTEGER',
  // Notfallkontakt entfällt (Wunsch des Inhabers, Datensparsamkeit): erst leeren, dann die Spalten löschen.
  `UPDATE personal_profiles SET emergency_name = NULL, emergency_phone = NULL;
  ALTER TABLE personal_profiles DROP COLUMN emergency_name;
  ALTER TABLE personal_profiles DROP COLUMN emergency_phone;`,
  // Selbst geänderte Angaben (Anschrift, Telefon, E-Mail): welche Teile (JSON-Liste) und wann zuletzt, bis ein Admin „Gesehen“ drückt.
  `ALTER TABLE personal_profiles ADD COLUMN self_changed TEXT;
  ALTER TABLE personal_profiles ADD COLUMN self_changed_at TEXT;`,
];

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS personal_meta (key TEXT PRIMARY KEY, value TEXT)');
  const row = db.prepare("SELECT value FROM personal_meta WHERE key = 'version'").get();
  let version = row ? Number(row.value) : 0;
  const cols = () => db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  // Neu im Team (Pflichtauswahl beim Anlegen) und ausgeschieden seit. Bestehende Konten gelten als „Schon länger dabei“.
  if (!cols().includes('is_new')) db.exec('ALTER TABLE users ADD COLUMN is_new INTEGER NOT NULL DEFAULT 0');
  if (!cols().includes('left_at')) db.exec('ALTER TABLE users ADD COLUMN left_at TEXT');
  while (version < MIGRATIONS.length) {
    db.transaction(() => {
      db.exec(MIGRATIONS[version]);
      version += 1;
      db.prepare("INSERT OR REPLACE INTO personal_meta (key, value) VALUES ('version', ?)").run(String(version));
    })();
  }
}

module.exports = { migrate, MIGRATIONS };

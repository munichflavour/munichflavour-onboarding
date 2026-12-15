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
  // Phase 1: Kunden, Orte, Lager (Entwurf docs/superpowers/specs/2026-12-13-betrieb-phase-1-design.md).
  // Stammspalten jeder Tabelle: rentman_id (leer bei Testdaten), herkunft, test, verschwunden_am, pruefwert (Hash der
  // übernommenen Felder), importiert_am, geaendert_am. Beträge in Cent.
  `
  CREATE TABLE bt_steuerklassen (
    id INTEGER PRIMARY KEY,
    rentman_id INTEGER UNIQUE,
    herkunft TEXT NOT NULL DEFAULT 'app' CHECK (herkunft IN ('rentman', 'app')),
    test INTEGER NOT NULL DEFAULT 0,
    verschwunden_am TEXT,
    pruefwert TEXT,
    importiert_am TEXT,
    geaendert_am TEXT,
    name TEXT NOT NULL,
    prozent INTEGER
  );
  CREATE TABLE bt_ordner (
    id INTEGER PRIMARY KEY,
    rentman_id INTEGER UNIQUE,
    herkunft TEXT NOT NULL DEFAULT 'app' CHECK (herkunft IN ('rentman', 'app')),
    test INTEGER NOT NULL DEFAULT 0,
    verschwunden_am TEXT,
    pruefwert TEXT,
    importiert_am TEXT,
    geaendert_am TEXT,
    name TEXT NOT NULL,
    parent_id INTEGER REFERENCES bt_ordner(id) ON DELETE SET NULL,
    rang INTEGER,
    liste TEXT
  );
  CREATE TABLE bt_artikel (
    id INTEGER PRIMARY KEY,
    rentman_id INTEGER UNIQUE,
    herkunft TEXT NOT NULL DEFAULT 'app' CHECK (herkunft IN ('rentman', 'app')),
    test INTEGER NOT NULL DEFAULT 0,
    verschwunden_am TEXT,
    pruefwert TEXT,
    importiert_am TEXT,
    geaendert_am TEXT,
    name TEXT NOT NULL,
    code TEXT,
    ist_set INTEGER NOT NULL DEFAULT 0,
    rentman_art TEXT,
    art TEXT CHECK (art IS NULL OR art IN ('miete', 'verbrauch', 'leistung')),
    ordner_id INTEGER REFERENCES bt_ordner(id) ON DELETE SET NULL,
    preis_cent INTEGER,
    einheit TEXT,
    steuerklasse_id INTEGER REFERENCES bt_steuerklassen(id) ON DELETE SET NULL,
    bemerkung TEXT,
    menge INTEGER,
    archiviert INTEGER NOT NULL DEFAULT 0,
    suchtext TEXT
  );
  CREATE TABLE bt_set_inhalt (
    id INTEGER PRIMARY KEY,
    rentman_id INTEGER UNIQUE,
    set_id INTEGER NOT NULL REFERENCES bt_artikel(id) ON DELETE CASCADE,
    artikel_id INTEGER NOT NULL REFERENCES bt_artikel(id) ON DELETE CASCADE,
    menge REAL NOT NULL,
    rang INTEGER
  );
  CREATE INDEX bt_set_inhalt_set ON bt_set_inhalt(set_id);
  CREATE TABLE bt_kontakte (
    id INTEGER PRIMARY KEY,
    rentman_id INTEGER UNIQUE,
    herkunft TEXT NOT NULL DEFAULT 'app' CHECK (herkunft IN ('rentman', 'app')),
    test INTEGER NOT NULL DEFAULT 0,
    verschwunden_am TEXT,
    pruefwert TEXT,
    importiert_am TEXT,
    geaendert_am TEXT,
    art TEXT NOT NULL CHECK (art IN ('firma', 'privat')),
    name TEXT NOT NULL,
    vorname TEXT, nachname TEXT,
    strasse TEXT, hausnummer TEXT, plz TEXT, ort TEXT, land TEXT,
    re_strasse TEXT, re_hausnummer TEXT, re_plz TEXT, re_ort TEXT, re_land TEXT,
    email TEXT, telefon TEXT, ust_id TEXT, leitweg_id TEXT, zahlungsziel_tage INTEGER,
    ordner_id INTEGER REFERENCES bt_ordner(id) ON DELETE SET NULL,
    ist_kunde INTEGER NOT NULL DEFAULT 0,
    ist_ort INTEGER NOT NULL DEFAULT 0,
    code TEXT,
    suchtext TEXT
  );
  CREATE TABLE bt_ansprechpartner (
    id INTEGER PRIMARY KEY,
    rentman_id INTEGER UNIQUE,
    herkunft TEXT NOT NULL DEFAULT 'app' CHECK (herkunft IN ('rentman', 'app')),
    test INTEGER NOT NULL DEFAULT 0,
    verschwunden_am TEXT,
    pruefwert TEXT,
    importiert_am TEXT,
    geaendert_am TEXT,
    kontakt_id INTEGER NOT NULL REFERENCES bt_kontakte(id) ON DELETE CASCADE,
    vorname TEXT, nachname TEXT, funktion TEXT, email TEXT, telefon TEXT, handy TEXT
  );
  CREATE INDEX bt_ansprechpartner_kontakt ON bt_ansprechpartner(kontakt_id);
  CREATE TABLE bt_art_regeln (
    ziel TEXT NOT NULL CHECK (ziel IN ('ordner', 'artikel')),
    ziel_id INTEGER NOT NULL,
    art TEXT NOT NULL CHECK (art IN ('verbrauch', 'leistung')),
    PRIMARY KEY (ziel, ziel_id)
  );
  CREATE TABLE bt_import_laeufe (
    id INTEGER PRIMARY KEY,
    begonnen_am TEXT NOT NULL,
    beendet_am TEXT,
    ergebnis TEXT NOT NULL,
    fehler TEXT,
    zahlen TEXT
  );
  `,
  // Phase 2a: Projekte und Material (Entwurf docs/superpowers/specs/2026-12-14-betrieb-phase-2a-design.md).
  // Gruppen und Positionen gehören zum Projekt und werden beim Lesen eines Projekts vollständig ersetzt (ihre id ändert
  // sich dabei, nie von außen darauf verweisen). bt_anzahl pflegt nur die App, der Import fasst sie nie an.
  // bt_art_regeln wird neu gebaut, damit ein Artikel auch auf Mietmaterial gestellt werden kann.
  `
  CREATE TABLE bt_status (
    id INTEGER PRIMARY KEY,
    rentman_id INTEGER UNIQUE,
    herkunft TEXT NOT NULL DEFAULT 'app' CHECK (herkunft IN ('rentman', 'app')),
    test INTEGER NOT NULL DEFAULT 0,
    verschwunden_am TEXT,
    pruefwert TEXT,
    importiert_am TEXT,
    geaendert_am TEXT,
    name TEXT NOT NULL
  );
  CREATE TABLE bt_projektarten (
    id INTEGER PRIMARY KEY,
    rentman_id INTEGER UNIQUE,
    herkunft TEXT NOT NULL DEFAULT 'app' CHECK (herkunft IN ('rentman', 'app')),
    test INTEGER NOT NULL DEFAULT 0,
    verschwunden_am TEXT,
    pruefwert TEXT,
    importiert_am TEXT,
    geaendert_am TEXT,
    name TEXT NOT NULL
  );
  CREATE TABLE bt_anzahl (
    artikel_id INTEGER PRIMARY KEY,
    anzahl INTEGER NOT NULL CHECK (anzahl >= 0),
    geaendert_am TEXT NOT NULL
  );
  CREATE TABLE bt_projekte (
    id INTEGER PRIMARY KEY,
    rentman_id INTEGER UNIQUE,
    herkunft TEXT NOT NULL DEFAULT 'app' CHECK (herkunft IN ('rentman', 'app')),
    test INTEGER NOT NULL DEFAULT 0,
    verschwunden_am TEXT,
    pruefwert TEXT,
    importiert_am TEXT,
    geaendert_am TEXT,
    nummer TEXT,
    name TEXT NOT NULL,
    status_id INTEGER,
    projektart_id INTEGER,
    kunde_id INTEGER,
    kunde_ap_id INTEGER,
    ort_id INTEGER,
    ort_ap_id INTEGER,
    projektleitung TEXT,
    schlagworte TEXT,
    plan_von TEXT,
    plan_bis TEXT,
    nutzung_von TEXT,
    nutzung_bis TEXT,
    angelegt_am TEXT,
    rentman_geaendert TEXT,
    hinweise TEXT,
    gaeste INTEGER,
    anlass TEXT,
    unterprojekte INTEGER,
    fehlende_verweise TEXT,
    material_gelesen_am TEXT,
    kopie_von INTEGER,
    suchtext TEXT
  );
  CREATE INDEX bt_projekte_plan_bis ON bt_projekte(plan_bis);
  CREATE TABLE bt_projekt_gruppen (
    id INTEGER PRIMARY KEY,
    rentman_id INTEGER,
    projekt_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    rang INTEGER,
    bemerkung TEXT
  );
  CREATE INDEX bt_projekt_gruppen_projekt ON bt_projekt_gruppen(projekt_id);
  CREATE TABLE bt_projekt_material (
    id INTEGER PRIMARY KEY,
    rentman_id INTEGER,
    projekt_id INTEGER NOT NULL,
    gruppe_id INTEGER,
    eltern_id INTEGER,
    artikel_id INTEGER,
    name TEXT NOT NULL,
    menge REAL NOT NULL,
    menge_gesamt REAL,
    rang INTEGER,
    optional INTEGER NOT NULL DEFAULT 0,
    bemerkung TEXT,
    interne_bemerkung TEXT,
    zeit_von TEXT,
    zeit_bis TEXT,
    preis_cent INTEGER,
    rabatt REAL,
    faktor REAL
  );
  CREATE INDEX bt_projekt_material_projekt ON bt_projekt_material(projekt_id);
  CREATE INDEX bt_projekt_material_artikel ON bt_projekt_material(artikel_id);
  CREATE TABLE bt_art_regeln_neu (
    ziel TEXT NOT NULL CHECK (ziel IN ('ordner', 'artikel')),
    ziel_id INTEGER NOT NULL,
    art TEXT NOT NULL CHECK (art IN ('miete', 'verbrauch', 'leistung')),
    PRIMARY KEY (ziel, ziel_id)
  );
  INSERT INTO bt_art_regeln_neu (ziel, ziel_id, art) SELECT ziel, ziel_id, art FROM bt_art_regeln;
  DROP TABLE bt_art_regeln;
  ALTER TABLE bt_art_regeln_neu RENAME TO bt_art_regeln;
  `,
  // Projektseite (Entwurf docs/superpowers/specs/2026-12-15-betrieb-projektseite-design.md): Verlauf der Testprojekte
  // mit festgehaltenem Namen; Zumietung (Kennzeichen und Lieferant) für Phase 2c vorgesehen.
  `
  CREATE TABLE bt_projekt_verlauf (
    id INTEGER PRIMARY KEY,
    projekt_id INTEGER NOT NULL,
    wann TEXT NOT NULL,
    user_id INTEGER,
    wer TEXT,
    text TEXT NOT NULL
  );
  CREATE INDEX bt_projekt_verlauf_projekt ON bt_projekt_verlauf(projekt_id);
  ALTER TABLE bt_projekt_material ADD COLUMN zugemietet INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE bt_projekt_material ADD COLUMN lieferant TEXT;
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

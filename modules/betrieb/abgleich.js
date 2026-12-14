// Abgleich mit Rentman (Phasen 1 und 2a der Rentman-Ablösung): Anzahlen je Liste aus dem letzten erfolgreichen Lauf
// gegen den Stand der App, Materialpositionen, Hinweise, auffällige Projekte, Stichprobe einzelner Datensätze frisch aus
// Rentman, Testprotokolle. Testdaten zählen nie.
const { mapKontakt, mapAnsprechpartner, mapArtikel, mapProjekt, mapMaterial } = require('./import/map');
const { fetchAll, toImportError } = require('./import/fetch');
const { projektDatum } = require('./import/einteilen');
const { FELDER_MATERIAL } = require('./import/projekte');
const { ohneAnzahl, BELEGT, VORGEMERKT } = require('./belegung');
const { getMeta, setMeta } = require('./schema');

const LISTEN = [
  ['steuerklassen', "SELECT COUNT(*) n FROM bt_steuerklassen WHERE herkunft = 'rentman' AND verschwunden_am IS NULL"],
  ['ordner', "SELECT COUNT(*) n FROM bt_ordner WHERE herkunft = 'rentman' AND verschwunden_am IS NULL"],
  ['artikel', "SELECT COUNT(*) n FROM bt_artikel WHERE herkunft = 'rentman' AND verschwunden_am IS NULL"],
  ['set_inhalt', "SELECT COUNT(*) n FROM bt_set_inhalt si JOIN bt_artikel a ON a.id = si.set_id WHERE a.herkunft = 'rentman' AND si.rentman_id IS NOT NULL"],
  ['kontakte', "SELECT COUNT(*) n FROM bt_kontakte WHERE herkunft = 'rentman' AND verschwunden_am IS NULL"],
  ['ansprechpartner', "SELECT COUNT(*) n FROM bt_ansprechpartner WHERE herkunft = 'rentman' AND verschwunden_am IS NULL"],
  ['status', "SELECT COUNT(*) n FROM bt_status WHERE herkunft = 'rentman' AND verschwunden_am IS NULL"],
  ['projektarten', "SELECT COUNT(*) n FROM bt_projektarten WHERE herkunft = 'rentman' AND verschwunden_am IS NULL"],
  ['projekte', "SELECT COUNT(*) n FROM bt_projekte WHERE herkunft = 'rentman' AND verschwunden_am IS NULL"],
];

const ZEIT_ALT = Date.parse('2022-01-01T00:00:00+01:00');
const zeitVon = v => { const t = Date.parse(v); return Number.isNaN(t) ? null : t; };

// Projekte, die das Büro in Rentman bereinigen sollte. Das Datum zählt roh (ein Tippfehler im Jahr fällt sonst nicht
// auf, weil die 3-Jahres-Regel dann die Anlage nimmt) und nach der Regel des Imports.
function auffaellig(db, jetzt) {
  const t = jetzt.getTime();
  const weit = new Date(jetzt); weit.setFullYear(weit.getFullYear() + 2);
  const ohne = new Set(ohneAnzahl(db, jetzt).map(a => a.id));
  const zaehlt = [...BELEGT, ...VORGEMERKT];
  const mitOhne = new Set();
  if (ohne.size) {
    const rows = db.prepare(`SELECT DISTINCT p.id, p.plan_bis, m.artikel_id FROM bt_projekt_material m JOIN bt_projekte p ON p.id = m.projekt_id
      JOIN bt_status s ON s.id = p.status_id WHERE p.herkunft = 'rentman' AND p.verschwunden_am IS NULL
      AND s.name IN (${zaehlt.map(() => '?').join(',')})`).all(...zaehlt);
    for (const r of rows) if (ohne.has(r.artikel_id) && zeitVon(r.plan_bis) >= t) mitOhne.add(r.id);
  }
  const out = [];
  for (const p of db.prepare(`SELECT id, nummer, name, plan_von, plan_bis, angelegt_am, unterprojekte, fehlende_verweise FROM bt_projekte
      WHERE herkunft = 'rentman' AND verschwunden_am IS NULL ORDER BY plan_von, id`).all()) {
    const datum = projektDatum({ planperiod_end: p.plan_bis, created: p.angelegt_am });
    const roh = [p.plan_von, p.plan_bis].map(zeitVon).filter(x => x !== null);
    const gruende = [];
    if ((datum !== null && datum < ZEIT_ALT) || roh.some(x => x < ZEIT_ALT)) gruende.push('Datum vor 2022');
    if ((datum !== null && datum > weit.getTime()) || roh.some(x => x > weit.getTime())) gruende.push('Datum mehr als 2 Jahre in der Zukunft');
    if (p.unterprojekte > 1) gruende.push('mehrere Unterprojekte');
    const fehlend = (p.fehlende_verweise || '').split(',');
    if (fehlend.includes('kunde')) gruende.push('Kunde fehlt');
    if (fehlend.includes('ort')) gruende.push('Ort fehlt');
    if (mitOhne.has(p.id)) gruende.push('Mietmaterial ohne Anzahl');
    if (gruende.length) out.push({ projektId: p.id, nummer: p.nummer, name: p.name, gruende });
  }
  return out;
}

function abgleich(db, jetzt = new Date()) {
  const lauf = db.prepare("SELECT id, beendet_am, zahlen FROM bt_import_laeufe WHERE ergebnis = 'ok' ORDER BY id DESC LIMIT 1").get();
  if (!lauf) return { lauf: null, listen: [] };
  let zahlen = {};
  try { zahlen = JSON.parse(lauf.zahlen) || {}; } catch { zahlen = {}; }
  const listen = LISTEN.filter(([liste]) => zahlen[liste]).map(([liste, sql]) => {
    const z = zahlen[liste];
    const app = db.prepare(sql).get().n;
    const nichtUebernommen = z.nicht_uebernommen || {};
    const nicht = Object.values(nichtUebernommen).reduce((s, n) => s + n, 0);
    const differenz = z.rentman - nicht - app;
    return { liste, rentman: z.rentman, app, nichtUebernommen, differenz, erklaert: differenz === 0 };
  });
  const ergebnis = { lauf: { id: lauf.id, beendetAm: lauf.beendet_am }, listen };
  if (!zahlen.projekte) return ergebnis;
  const m = zahlen.projekt_material || {};
  ergebnis.material = {
    positionen: db.prepare(`SELECT COUNT(*) n FROM bt_projekt_material m JOIN bt_projekte p ON p.id = m.projekt_id
      WHERE p.herkunft = 'rentman' AND p.verschwunden_am IS NULL`).get().n,
    gelesen: m.gelesen || 0, uebersprungen: m.uebersprungen || 0,
  };
  const h = db.prepare(`SELECT COUNT(*) von, COUNT(NULLIF(TRIM(COALESCE(hinweise, '')), '')) gefuellt FROM bt_projekte
    WHERE herkunft = 'rentman' AND verschwunden_am IS NULL`).get();
  ergebnis.hinweise = { gefuellt: h.gefuellt, von: h.von };
  ergebnis.auffaellig = auffaellig(db, jetzt);
  return ergebnis;
}

// ---- Stichprobe ----
// Je Liste: Rentman-Pfad, Abfrage der App-Zeilen (mit Rentman-IDs der Verweise), Zuordnung und verglichene Felder.
const ADRESSE = ['strasse', 'hausnummer', 'plz', 'ort', 'land', 're_strasse', 're_hausnummer', 're_plz', 're_ort', 're_land'];
const STICHPROBE = [
  {
    liste: 'kontakte', pfad: '/contacts', map: mapKontakt,
    sql: `SELECT k.*, o.rentman_id AS ordner_rid FROM bt_kontakte k LEFT JOIN bt_ordner o ON o.id = k.ordner_id
      WHERE k.herkunft = 'rentman' AND k.verschwunden_am IS NULL`,
    felder: ['art', 'name', 'vorname', 'nachname', ...ADRESSE, 'email', 'telefon', 'ust_id', 'code', 'ordner_rid'],
    name: r => r.name,
  },
  {
    liste: 'ansprechpartner', pfad: '/contactpersons', map: mapAnsprechpartner,
    sql: `SELECT p.*, k.rentman_id AS kontakt_rid FROM bt_ansprechpartner p LEFT JOIN bt_kontakte k ON k.id = p.kontakt_id
      WHERE p.herkunft = 'rentman' AND p.verschwunden_am IS NULL`,
    felder: ['vorname', 'nachname', 'funktion', 'email', 'telefon', 'handy', 'kontakt_rid'],
    name: r => [r.vorname, r.nachname].filter(Boolean).join(' '),
  },
  {
    liste: 'artikel', pfad: '/equipment', map: row => mapArtikel(row),
    sql: `SELECT a.*, o.rentman_id AS ordner_rid, s.rentman_id AS steuerklasse_rid FROM bt_artikel a
      LEFT JOIN bt_ordner o ON o.id = a.ordner_id LEFT JOIN bt_steuerklassen s ON s.id = a.steuerklasse_id
      WHERE a.herkunft = 'rentman' AND a.verschwunden_am IS NULL`,
    // Die Menge kommt aus den Lagerbewegungen und lässt sich am einzelnen Artikel nicht prüfen.
    felder: ['name', 'code', 'ist_set', 'rentman_art', 'preis_cent', 'einheit', 'bemerkung', 'archiviert', 'ordner_rid', 'steuerklasse_rid'],
    name: r => r.name,
  },
];

function auswahl(rows, anzahl, zufall) {
  const a = rows.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(zufall() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, anzahl);
}
const wert = v => (v === undefined || v === '' ? null : v);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function stichprobe(db, get, { anzahl = 10, zufall = Math.random, pause = 0 } = {}) {
  const ergebnis = [];
  for (const s of STICHPROBE) {
    const rows = auswahl(db.prepare(s.sql).all(), anzahl, zufall);
    const unterschiede = [];
    for (const [i, row] of rows.entries()) {
      if (i && pause) await sleep(pause);
      let data;
      try {
        data = (await get(`${s.pfad}/${row.rentman_id}`)).data;
      } catch (err) {
        if (err && err.status === 404) { unterschiede.push({ id: row.id, name: s.name(row), feld: 'vorhanden', app: 'ja', rentman: 'nein' }); continue; }
        throw toImportError(err);
      }
      if (!data || typeof data !== 'object') throw toImportError(new Error('leer'));
      const r = s.map(data);
      for (const f of s.felder) {
        if (wert(row[f]) !== wert(r[f])) unterschiede.push({ id: row.id, name: s.name(row), feld: f, app: wert(row[f]), rentman: wert(r[f]) });
      }
    }
    ergebnis.push({ liste: s.liste, geprueft: rows.length, unterschiede });
  }
  const projekte = auswahl(db.prepare(PROJEKT_SQL).all(), anzahl, zufall);
  if (projekte.length) ergebnis.push(await stichprobeProjekte(db, get, projekte, { pause }));
  return ergebnis;
}

// Projekte: Kopf und alle Positionen. Verweise, die schon unter „Auffällig“ stehen (fehlender Kunde oder Ort), und
// Set-Inhalte, deren Kopf nicht im Projekt ist (die App stellt sie nach oben), gelten nicht als Unterschied.
const PROJEKT_SQL = `SELECT p.*, k.rentman_id AS kunde_rid, o.rentman_id AS ort_rid FROM bt_projekte p
  LEFT JOIN bt_kontakte k ON k.id = p.kunde_id LEFT JOIN bt_kontakte o ON o.id = p.ort_id
  WHERE p.herkunft = 'rentman' AND p.verschwunden_am IS NULL`;
const PROJEKT_FELDER = ['nummer', 'name', 'plan_von', 'plan_bis', 'nutzung_von', 'nutzung_bis', 'kunde_rid', 'ort_rid', 'hinweise'];
const ZEITFELDER = new Set(['plan_von', 'plan_bis', 'nutzung_von', 'nutzung_bis']);
const POSITION_FELDER = ['name', 'menge', 'menge_gesamt', 'artikel_rid', 'eltern_rid', 'optional'];
const gleich = (f, a, b) => {
  if (ZEITFELDER.has(f) && a !== null && b !== null) { const x = Date.parse(a); const y = Date.parse(b); if (!Number.isNaN(x) && !Number.isNaN(y)) return x === y; }
  return wert(a) === wert(b);
};

async function stichprobeProjekte(db, get, rows, { pause }) {
  const unterschiede = [];
  const positionenVon = db.prepare(`SELECT m.rentman_id, m.name, m.menge, m.menge_gesamt, m.optional, a.rentman_id AS artikel_rid, e.rentman_id AS eltern_rid
    FROM bt_projekt_material m LEFT JOIN bt_artikel a ON a.id = m.artikel_id LEFT JOIN bt_projekt_material e ON e.id = m.eltern_id
    WHERE m.projekt_id = ? AND m.rentman_id IS NOT NULL`);
  for (const [i, row] of rows.entries()) {
    if (i && pause) await sleep(pause);
    let data;
    try {
      data = (await get(`/projects/${row.rentman_id}`)).data;
    } catch (err) {
      if (err && err.status === 404) { unterschiede.push({ id: row.id, name: row.name, feld: 'vorhanden', app: 'ja', rentman: 'nein' }); continue; }
      throw toImportError(err);
    }
    if (!data || typeof data !== 'object') throw toImportError(new Error('leer'));
    const r = mapProjekt(data);
    const fehlend = (row.fehlende_verweise || '').split(',');
    for (const f of PROJEKT_FELDER) {
      if ((f === 'kunde_rid' && fehlend.includes('kunde')) || (f === 'ort_rid' && fehlend.includes('ort'))) continue;
      if (!gleich(f, row[f], r[f])) unterschiede.push({ id: row.id, name: row.name, feld: f, app: wert(row[f]), rentman: wert(r[f]) });
    }
    let rentmanPos;
    try {
      rentmanPos = (await fetchAll(get, `/projects/${row.rentman_id}/projectequipment`, FELDER_MATERIAL, { pause })).map(x => mapMaterial(x, r));
    } catch (err) { throw toImportError(err); }
    const ids = new Set(rentmanPos.map(x => x.rentman_id));
    const rentman = new Map(rentmanPos.map(x => [x.rentman_id, { ...x, eltern_rid: ids.has(x.eltern_rid) ? x.eltern_rid : null }]));
    const app = new Map(positionenVon.all(row.id).map(x => [x.rentman_id, x]));
    for (const rid of new Set([...app.keys(), ...rentman.keys()])) {
      const a = app.get(rid);
      const b = rentman.get(rid);
      const name = `${row.name}, ${(a || b).name}`;
      if (!a || !b) { unterschiede.push({ id: row.id, name, feld: 'vorhanden', app: a ? 'ja' : 'nein', rentman: b ? 'ja' : 'nein' }); continue; }
      for (const f of POSITION_FELDER) {
        if (wert(a[f]) !== wert(b[f])) unterschiede.push({ id: row.id, name, feld: f, app: wert(a[f]), rentman: wert(b[f]) });
      }
    }
  }
  return { liste: 'projekte', geprueft: rows.length, unterschiede };
}

// ---- Testprotokolle: Phase 1 (Abschnitt 6 des Entwurfs) und Phase 2a (Abschnitt 7) ----
const TESTPROTOKOLL_1 = [
  { key: 'import_knopf', text: 'Import auf Knopfdruck läuft' },
  { key: 'zweiter_lauf', text: 'Zweiter Lauf ändert nichts' },
  { key: 'anzahlen', text: 'Anzahlen erklärt' },
  { key: 'stichproben', text: 'Stichproben ohne Unterschied' },
  { key: 'hand_kunden', text: 'Zehn bekannte Kunden von Hand mit Rentman verglichen' },
  { key: 'hand_artikel', text: 'Zehn bekannte Artikel von Hand mit Rentman verglichen' },
  { key: 'testdaten', text: 'Testkunde und Testartikel angelegt, geändert, gelöscht' },
  { key: 'unsichtbar', text: 'Mit Büro-Admin und Test-Mitarbeiterkonto geprüft: nichts zu sehen' },
];
const TESTPROTOKOLL_2A = [
  { key: 'import_knopf', text: 'Import auf Knopfdruck läuft, auch der erste vollständige Lauf.' },
  { key: 'zweiter_lauf', text: 'Zweiter Lauf ändert nichts.' },
  { key: 'anzahlen', text: 'Anzahlen erklärt, Liste „Auffällig“ durchgesehen.' },
  { key: 'stichprobe', text: 'Stichprobe ohne Unterschied.' },
  { key: 'hand_events', text: 'Zehn echte Events von Hand mit Rentman und der Eventmappe verglichen: Kunde, Ort, Zeitplan, Status, Material.' },
  { key: 'anzahl_ueberbuchung', text: 'Anzahl für alle Bars und anderes knappes Material eingetragen, Liste „Ohne Anzahl“ leer oder erklärt; eine Überbuchung absichtlich in einem Testprojekt gebaut und erkannt; eine bekannte echte Engstelle geprüft.' },
  { key: 'testprojekte', text: 'Testprojekt neu angelegt, ein echtes Projekt als Testprojekt kopiert, beide geändert und gelöscht.' },
  { key: 'unsichtbar', text: 'Mit dem Büro-Admin und dem Test-Mitarbeiterkonto geprüft: nichts zu sehen.' },
];
const PROTOKOLLE = {
  1: { punkte: TESTPROTOKOLL_1, meta: 'testprotokoll_1' },
  '2a': { punkte: TESTPROTOKOLL_2A, meta: 'testprotokoll_2a' },
};
const istProtokoll = nr => Object.prototype.hasOwnProperty.call(PROTOKOLLE, nr);
const heute = (jetzt = new Date()) => jetzt.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const gespeichert = (db, meta) => {
  try { return JSON.parse(getMeta(db, meta) || '{}') || {}; } catch { return {}; }
};

function leseProtokoll(db, nr = '1') {
  const p = PROTOKOLLE[nr];
  const g = gespeichert(db, p.meta);
  const punkte = p.punkte.map(x => ({ ...x, erledigtAm: g[x.key] || null }));
  return { punkte, vollstaendig: punkte.every(x => x.erledigtAm) };
}
// Gibt false zurück, wenn der Punkt unbekannt ist.
function setzeProtokoll(db, key, erledigt, jetzt = new Date(), nr = '1') {
  const p = PROTOKOLLE[nr];
  if (!p.punkte.some(x => x.key === key)) return false;
  const g = gespeichert(db, p.meta);
  if (erledigt) g[key] = heute(jetzt); else delete g[key];
  setMeta(db, p.meta, JSON.stringify(g));
  return true;
}

module.exports = { abgleich, auffaellig, stichprobe, TESTPROTOKOLL_1, TESTPROTOKOLL_2A, istProtokoll, leseProtokoll, setzeProtokoll };

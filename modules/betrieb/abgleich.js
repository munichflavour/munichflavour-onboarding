// Abgleich mit Rentman (Phase 1 der Rentman-Ablösung): Anzahlen je Liste aus dem letzten erfolgreichen Lauf gegen
// den Stand der App, Stichprobe einzelner Datensätze frisch aus Rentman, Testprotokoll. Testdaten zählen nie.
const { mapKontakt, mapAnsprechpartner, mapArtikel } = require('./import/map');
const { toImportError } = require('./import/fetch');
const { getMeta, setMeta } = require('./schema');

const LISTEN = [
  ['steuerklassen', "SELECT COUNT(*) n FROM bt_steuerklassen WHERE herkunft = 'rentman' AND verschwunden_am IS NULL"],
  ['ordner', "SELECT COUNT(*) n FROM bt_ordner WHERE herkunft = 'rentman' AND verschwunden_am IS NULL"],
  ['artikel', "SELECT COUNT(*) n FROM bt_artikel WHERE herkunft = 'rentman' AND verschwunden_am IS NULL"],
  ['set_inhalt', "SELECT COUNT(*) n FROM bt_set_inhalt si JOIN bt_artikel a ON a.id = si.set_id WHERE a.herkunft = 'rentman' AND si.rentman_id IS NOT NULL"],
  ['kontakte', "SELECT COUNT(*) n FROM bt_kontakte WHERE herkunft = 'rentman' AND verschwunden_am IS NULL"],
  ['ansprechpartner', "SELECT COUNT(*) n FROM bt_ansprechpartner WHERE herkunft = 'rentman' AND verschwunden_am IS NULL"],
];

function abgleich(db) {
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
  return { lauf: { id: lauf.id, beendetAm: lauf.beendet_am }, listen };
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
  return ergebnis;
}

// ---- Testprotokoll Phase 1 (Abschnitt 6 des Entwurfs) ----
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
const META_KEY = 'testprotokoll_1';
const heute = (jetzt = new Date()) => jetzt.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

function leseProtokoll(db) {
  let gespeichert = {};
  try { gespeichert = JSON.parse(getMeta(db, META_KEY) || '{}') || {}; } catch { gespeichert = {}; }
  const punkte = TESTPROTOKOLL_1.map(p => ({ ...p, erledigtAm: gespeichert[p.key] || null }));
  return { punkte, vollstaendig: punkte.every(p => p.erledigtAm) };
}
// Gibt false zurück, wenn der Punkt unbekannt ist.
function setzeProtokoll(db, key, erledigt, jetzt = new Date()) {
  if (!TESTPROTOKOLL_1.some(p => p.key === key)) return false;
  let gespeichert = {};
  try { gespeichert = JSON.parse(getMeta(db, META_KEY) || '{}') || {}; } catch { gespeichert = {}; }
  if (erledigt) gespeichert[key] = heute(jetzt); else delete gespeichert[key];
  setMeta(db, META_KEY, JSON.stringify(gespeichert));
  return true;
}

module.exports = { abgleich, stichprobe, TESTPROTOKOLL_1, leseProtokoll, setzeProtokoll };

// Kunden und Orte in der App (Phase 1 der Rentman-Ablösung): Listen, Details mit Ansprechpartnern, Testkontakte,
// Mögliche Doppelte. Importierte Kontakte sind schreibgeschützt; Testkontakte (herkunft 'app', test 1) frei änderbar.
// Orte zeigen keine Zahlungsfelder (USt-IdNr., Leitweg-ID, Zahlungsziel, Rechnungsanschrift).
const { normSuche } = require('./import/map');
const { LagerError, rentmanWebUrl, MAX_LISTE } = require('./lager');

const LISTEN = { kunden: 'ist_kunde', orte: 'ist_ort' };
const ARTEN = ['firma', 'privat'];
const ADRESSE = ['strasse', 'hausnummer', 'plz', 'ort', 'land'];
const sortName = (a, b) => a.name.localeCompare(b.name, 'de', { sensitivity: 'base' }) || a.id - b.id;

function listKontakte(db, { liste, q = '', filter } = {}) {
  const spalte = LISTEN[liste];
  if (!spalte) throw new LagerError(400, 'Bitte Kunden oder Orte wählen.');
  const where = [`k.${spalte} = 1`];
  const params = [];
  if (filter === 'firma' || filter === 'privat') { where.push('k.art = ?'); params.push(filter); }
  if (filter === 'test') where.push('k.test = 1');
  for (const wort of normSuche(q).split(' ').filter(Boolean)) { where.push('instr(k.suchtext, ?) > 0'); params.push(wort); }
  const rows = db.prepare(`SELECT k.id, k.name, k.art, k.plz, k.ort, k.herkunft, k.test, k.verschwunden_am,
      (SELECT COUNT(*) FROM bt_ansprechpartner p WHERE p.kontakt_id = k.id) AS personen
    FROM bt_kontakte k WHERE ${where.join(' AND ')}`).all(...params);
  const kontakte = rows.map(r => ({
    id: r.id, name: r.name, art: r.art, plz: r.plz, ort: r.ort, personen: r.personen,
    herkunft: r.herkunft, test: !!r.test, verschwunden: !!r.verschwunden_am,
  })).sort(sortName);
  return { gesamt: kontakte.length, kontakte: kontakte.slice(0, MAX_LISTE) };
}

const adresse = (r, prefix = '') => ADRESSE.reduce((o, f) => { o[f] = r[prefix + f] || null; return o; }, {});
const leer = a => Object.values(a).every(v => !v);
const gleich = (a, b) => ADRESSE.every(f => normSuche(a[f]) === normSuche(b[f]));

function getKontakt(db, id) {
  const r = db.prepare(`SELECT k.*, o.name AS ordner_name FROM bt_kontakte k LEFT JOIN bt_ordner o ON o.id = k.ordner_id WHERE k.id = ?`).get(id);
  if (!r) return null;
  const anschrift = adresse(r);
  const k = {
    id: r.id, name: r.name, art: r.art, vorname: r.vorname, nachname: r.nachname, anschrift,
    email: r.email, telefon: r.telefon, code: r.code, ordner: r.ordner_name || null,
    istKunde: !!r.ist_kunde, istOrt: !!r.ist_ort, herkunft: r.herkunft, test: !!r.test,
    verschwunden: r.verschwunden_am || null, importiertAm: r.importiert_am || null,
    rentmanUrl: r.herkunft === 'rentman' ? rentmanWebUrl('contacts', r.rentman_id) : null,
  };
  if (k.istKunde) {
    const re = adresse(r, 're_');
    Object.assign(k, {
      rechnungsanschrift: leer(re) || gleich(re, anschrift) ? null : re,
      ustId: r.ust_id, leitwegId: r.leitweg_id, zahlungszielTage: r.zahlungsziel_tage,
    });
  }
  k.ansprechpartner = db.prepare(`SELECT id, vorname, nachname, funktion, email, telefon, handy, test FROM bt_ansprechpartner
    WHERE kontakt_id = ? ORDER BY nachname COLLATE NOCASE, vorname COLLATE NOCASE, id`).all(id).map(p => ({ ...p, test: !!p.test }));
  return k;
}

// Mögliche Doppelte unter den Kunden (ohne verschwundene und ohne Testdaten): gleicher Name (ohne Satzzeichen),
// gleiche E-Mail (klein) oder gleiche USt-IdNr. (ohne Leerzeichen).
function doppelte(db) {
  const rows = db.prepare("SELECT id, name, email, ust_id FROM bt_kontakte WHERE ist_kunde = 1 AND verschwunden_am IS NULL AND test = 0").all();
  const schluessel = [
    ['Name', r => normSuche(String(r.name || '').replace(/[^\p{L}\p{N}\s]/gu, ' '))],
    ['E-Mail', r => String(r.email || '').trim().toLowerCase()],
    ['USt-IdNr.', r => String(r.ust_id || '').replace(/\s+/g, '').toUpperCase()],
  ];
  const ergebnis = [];
  for (const [grund, key] of schluessel) {
    const gruppen = new Map();
    for (const r of rows) {
      const s = key(r);
      if (!s) continue;
      if (!gruppen.has(s)) gruppen.set(s, []);
      gruppen.get(s).push({ id: r.id, name: r.name });
    }
    for (const g of gruppen.values()) if (g.length > 1) ergebnis.push({ grund, kontakte: g.sort(sortName) });
  }
  return ergebnis;
}

function feld(b, f, max = 200) {
  const v = typeof b[f] === 'string' ? b[f].trim() : '';
  if (v.length > max) throw new LagerError(400, 'Eine Angabe ist zu lang (höchstens 200 Zeichen).');
  return v || null;
}
function pruefeTestKontakt(body) {
  const b = body || {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name) throw new LagerError(400, 'Bitte einen Namen angeben.');
  if (name.length > 200) throw new LagerError(400, 'Der Name ist zu lang.');
  if (!ARTEN.includes(b.art)) throw new LagerError(400, 'Bitte Firma oder Privat wählen.');
  const istKunde = b.istKunde === true;
  const istOrt = b.istOrt === true;
  if (!istKunde && !istOrt) throw new LagerError(400, 'Kunde, Ort oder beides auswählen.');
  const v = { name, art: b.art, ist_kunde: istKunde ? 1 : 0, ist_ort: istOrt ? 1 : 0 };
  for (const f of ['vorname', 'nachname', ...ADRESSE, 'telefon', 'email']) v[f] = feld(b, f);
  if (v.email && !v.email.includes('@')) throw new LagerError(400, 'Bitte eine gültige E-Mail angeben.');
  v.suchtext = normSuche([v.name, v.email, v.telefon, v.plz, v.ort].filter(Boolean).join(' '));
  return v;
}
function testKontaktOr(db, id) {
  const k = db.prepare('SELECT id, herkunft FROM bt_kontakte WHERE id = ?').get(id);
  if (!k) throw new LagerError(404, 'Kontakt nicht gefunden.');
  if (k.herkunft !== 'app') throw new LagerError(409, 'Importierte Daten sind schreibgeschützt.');
  return k;
}
const SPALTEN = ['name', 'art', 'ist_kunde', 'ist_ort', 'vorname', 'nachname', ...ADRESSE, 'telefon', 'email', 'suchtext'];

function createTestKontakt(db, body) {
  const v = pruefeTestKontakt(body);
  const r = db.prepare(`INSERT INTO bt_kontakte (herkunft, test, geaendert_am, ${SPALTEN.join(', ')})
    VALUES ('app', 1, datetime('now'), ${SPALTEN.map(s => '@' + s).join(', ')})`).run(v);
  return Number(r.lastInsertRowid);
}
function updateTestKontakt(db, id, body) {
  testKontaktOr(db, id);
  const v = pruefeTestKontakt(body);
  db.prepare(`UPDATE bt_kontakte SET ${SPALTEN.map(s => `${s} = @${s}`).join(', ')}, geaendert_am = datetime('now') WHERE id = @id`).run({ ...v, id });
}
function deleteTestKontakt(db, id) {
  testKontaktOr(db, id);
  db.transaction(() => {
    db.prepare('DELETE FROM bt_ansprechpartner WHERE kontakt_id = ?').run(id);
    db.prepare('DELETE FROM bt_kontakte WHERE id = ?').run(id);
  })();
}

// Test-Ansprechpartner: an Testkontakten und an importierten Kontakten erlaubt. Der Import fasst nur Rentman-Personen
// an; verschwindet ein importierter Kontakt, gehen seine Testpersonen mit ihm.
const PERSON_FELDER = ['vorname', 'nachname', 'funktion', 'email', 'telefon', 'handy'];
function createTestAnsprechpartner(db, kontaktId, body) {
  if (!db.prepare('SELECT 1 FROM bt_kontakte WHERE id = ?').get(kontaktId)) throw new LagerError(404, 'Kontakt nicht gefunden.');
  const b = body || {};
  const v = {};
  for (const f of PERSON_FELDER) v[f] = feld(b, f);
  if (!v.vorname && !v.nachname) throw new LagerError(400, 'Bitte Vor- oder Nachnamen angeben.');
  if (v.email && !v.email.includes('@')) throw new LagerError(400, 'Bitte eine gültige E-Mail angeben.');
  const r = db.prepare(`INSERT INTO bt_ansprechpartner (herkunft, test, geaendert_am, kontakt_id, ${PERSON_FELDER.join(', ')})
    VALUES ('app', 1, datetime('now'), @kontakt_id, ${PERSON_FELDER.map(f => '@' + f).join(', ')})`).run({ ...v, kontakt_id: kontaktId });
  return Number(r.lastInsertRowid);
}

module.exports = { listKontakte, getKontakt, doppelte, createTestKontakt, updateTestKontakt, deleteTestKontakt, createTestAnsprechpartner };

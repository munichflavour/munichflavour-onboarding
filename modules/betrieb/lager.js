// Lager in der App (Phase 1 der Rentman-Ablösung): Ordner, Artikel, Sets, Art je Ordner oder Artikel, Testartikel.
// Importierte Datensätze sind schreibgeschützt; Testartikel (herkunft 'app', test 1) frei änderbar.
const { normSuche } = require('./import/map');

const MAX_LISTE = 300;
const ARTEN = ['miete', 'verbrauch', 'leistung'];
class LagerError extends Error { constructor(status, message) { super(message); this.status = status; } }

const rentmanWebUrl = (pfad, rentmanId) => {
  const base = String(process.env.RENTMAN_WEB_URL || '').trim().replace(/\/+$/, '');
  return base && rentmanId ? `${base}/#/${pfad}/${rentmanId}` : null;
};

// Art eines Artikels: Testartikel eigene Angabe; dann Regel am Artikel (auch Mietmaterial, und Rentman-Miete lässt sich
// so auf Verbrauch oder Leistung stellen); Miete in Rentman ist Mietmaterial; dann Regel am nächsten Ordner nach oben
// (Untergruppen erben), sonst Verbrauch nach der Grundregel.
function createArtResolver(db) {
  const regeln = new Map(db.prepare('SELECT ziel, ziel_id, art FROM bt_art_regeln').all().map(r => [`${r.ziel}:${r.ziel_id}`, r.art]));
  const parent = new Map(db.prepare('SELECT id, parent_id FROM bt_ordner').all().map(o => [o.id, o.parent_id]));
  const ordnerArt = (id) => {
    const seen = new Set();
    for (let cur = id; cur && !seen.has(cur); cur = parent.get(cur)) {
      seen.add(cur);
      const art = regeln.get(`ordner:${cur}`);
      if (art) return art;
    }
    return null;
  };
  return {
    ordnerArt,
    artOf(a) {
      if (a.herkunft === 'app') return { art: a.art || 'verbrauch', quelle: 'test' };
      const eigene = regeln.get(`artikel:${a.id}`);
      if (eigene) return { art: eigene, quelle: 'artikel' };
      if (a.rentman_art === 'Rental') return { art: 'miete', quelle: 'miete' };
      const geerbt = ordnerArt(a.ordner_id);
      if (geerbt) return { art: geerbt, quelle: 'ordner' };
      return { art: 'verbrauch', quelle: 'grundregel' };
    },
  };
}
const artOf = (db, artikelRow) => createArtResolver(db).artOf(artikelRow);

// Anzahl im Lager (nur Mietmaterial): in der App eingetragen vor der Rentman-Menge; Rentman-Menge 0 oder leer zählt
// als keine Anzahl (die Gesamtmenge eines Testartikels gilt als Angabe der App). Bei Verbrauch oder Leistung ruht eine eingetragene Anzahl (sie bleibt gespeichert).
function anzahlVon(artRow, art, appAnzahl) {
  if (art !== 'miete') return { wert: null, quelle: null };
  if (appAnzahl !== null && appAnzahl !== undefined) return { wert: appAnzahl, quelle: 'app' };
  if (artRow.menge > 0) return { wert: artRow.menge, quelle: artRow.herkunft === 'app' ? 'app' : 'rentman' };
  return { wert: null, quelle: null };
}
const appAnzahlVon = (db, artikelId) => { const r = db.prepare('SELECT anzahl FROM bt_anzahl WHERE artikel_id = ?').get(artikelId); return r ? r.anzahl : null; };

// Ordner des Lagers: Rentman-itemtype mit „equip“ und, falls Rentman den Typ anders schreibt, jeder Ordner, in dem
// Artikel liegen, samt seinen Oberordnern.
function listOrdner(db) {
  const alle = db.prepare('SELECT id, name, parent_id, rang, liste FROM bt_ordner WHERE verschwunden_am IS NULL ORDER BY rang, name COLLATE NOCASE').all();
  const parent = new Map(alle.map(o => [o.id, o.parent_id]));
  const lagerIds = new Set(alle.filter(o => /equip/i.test(o.liste || '')).map(o => o.id));
  for (const { ordner_id: id } of db.prepare('SELECT DISTINCT ordner_id FROM bt_artikel WHERE ordner_id IS NOT NULL').all()) {
    for (let cur = id; cur && !lagerIds.has(cur); cur = parent.get(cur)) lagerIds.add(cur);
  }
  const arts = createArtResolver(db);
  const regeln = new Map(db.prepare("SELECT ziel_id, art FROM bt_art_regeln WHERE ziel = 'ordner'").all().map(r => [r.ziel_id, r.art]));
  const anzahl = new Map(db.prepare('SELECT ordner_id, COUNT(*) n FROM bt_artikel WHERE verschwunden_am IS NULL AND archiviert = 0 GROUP BY ordner_id').all().map(r => [r.ordner_id, r.n]));
  return alle.filter(o => lagerIds.has(o.id))
    .map(o => ({ id: o.id, name: o.name, parentId: o.parent_id, regel: regeln.get(o.id) || null, art: arts.ordnerArt(o.id) || 'verbrauch', anzahl: anzahl.get(o.id) || 0 }));
}

const ARTIKEL_SQL = `SELECT a.*, s.name AS steuer_name, n.anzahl AS app_anzahl FROM bt_artikel a
  LEFT JOIN bt_steuerklassen s ON s.id = a.steuerklasse_id LEFT JOIN bt_anzahl n ON n.artikel_id = a.id`;
const kurz = (a, art) => ({
  id: a.id, name: a.name, code: a.code, istSet: !!a.ist_set, art: art.art, artQuelle: art.quelle, preisCent: a.preis_cent,
  einheit: a.einheit, steuer: a.steuer_name || null, menge: a.menge, ordnerId: a.ordner_id, herkunft: a.herkunft, test: !!a.test,
  verschwunden: !!a.verschwunden_am, archiviert: !!a.archiviert, anzahl: anzahlVon(a, art.art, a.app_anzahl),
});

// Unterordner gehören zur Auswahl eines Ordners dazu.
function ordnerMitUnterordnern(db, id) {
  const kinder = new Map();
  for (const o of db.prepare('SELECT id, parent_id FROM bt_ordner').all()) {
    if (!kinder.has(o.parent_id)) kinder.set(o.parent_id, []);
    kinder.get(o.parent_id).push(o.id);
  }
  const out = new Set();
  const stack = [id];
  while (stack.length) { const cur = stack.pop(); if (out.has(cur)) continue; out.add(cur); stack.push(...(kinder.get(cur) || [])); }
  return [...out];
}

function alleArtikel(db, { q, ordnerId, art, filter, archiv } = {}) {
  const where = [];
  const params = [];
  if (!archiv) where.push('a.verschwunden_am IS NULL AND a.archiviert = 0');
  if (filter === 'test') where.push("a.herkunft = 'app'");
  const s = normSuche(q);
  if (s) { where.push("a.suchtext LIKE ? ESCAPE '\\'"); params.push(`%${s.replace(/[\\%_]/g, m => '\\' + m)}%`); }
  if (ordnerId) {
    const ids = ordnerMitUnterordnern(db, Number(ordnerId));
    where.push(`a.ordner_id IN (${ids.map(() => '?').join(',')})`);
    params.push(...ids);
  }
  const rows = db.prepare(`${ARTIKEL_SQL}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY a.name COLLATE NOCASE, a.id`).all(...params);
  const arts = createArtResolver(db);
  let liste = rows.map(a => kurz(a, arts.artOf(a)));
  if (ARTEN.includes(art)) liste = liste.filter(a => a.art === art);
  return liste;
}
function listArtikel(db, filter = {}) {
  const liste = alleArtikel(db, filter);
  return { gesamt: liste.length, artikel: liste.slice(0, MAX_LISTE) };
}

function getArtikel(db, id) {
  const a = db.prepare(`${ARTIKEL_SQL} WHERE a.id = ?`).get(id);
  if (!a) return null;
  const inhalt = a.ist_set ? db.prepare(`SELECT si.artikel_id, si.menge, x.name FROM bt_set_inhalt si JOIN bt_artikel x ON x.id = si.artikel_id
    WHERE si.set_id = ? ORDER BY si.rang, si.id`).all(a.id).map(i => ({ artikelId: i.artikel_id, name: i.name, menge: i.menge })) : [];
  const ordner = a.ordner_id ? db.prepare('SELECT name FROM bt_ordner WHERE id = ?').get(a.ordner_id) : null;
  const art = artOf(db, a);
  const appWert = appAnzahlVon(db, a.id);
  return { ...kurz(a, art), anzahl: { ...anzahlVon(a, art.art, appWert), appWert }, bemerkung: a.bemerkung, steuerklasseId: a.steuerklasse_id, ordner: ordner ? ordner.name : null,
    rentmanArt: a.rentman_art, inhalt, rentmanUrl: a.herkunft === 'rentman' ? rentmanWebUrl('equipment', a.rentman_id) : null };
}

function artPruefen(db) {
  return alleArtikel(db).filter(a => a.artQuelle === 'grundregel').map(({ id, name, ordnerId }) => ({ id, name, ordnerId }));
}

function setArtRegel(db, { ziel, id, art }) {
  if (!['ordner', 'artikel'].includes(ziel)) throw new LagerError(400, 'Ungültige Angabe.');
  if (art !== null && !ARTEN.includes(art)) throw new LagerError(400, 'Bitte Mietmaterial, Verbrauch oder Leistung wählen.');
  if (art === 'miete' && ziel !== 'artikel') throw new LagerError(400, 'Mietmaterial lässt sich nur je Artikel einstellen.');
  const zielId = Number(id);
  if (ziel === 'ordner' && !db.prepare('SELECT 1 FROM bt_ordner WHERE id = ?').get(zielId)) throw new LagerError(404, 'Ordner nicht gefunden.');
  if (ziel === 'artikel') {
    const a = db.prepare('SELECT herkunft, rentman_art FROM bt_artikel WHERE id = ?').get(zielId);
    if (!a) throw new LagerError(404, 'Artikel nicht gefunden.');
    if (a.herkunft === 'app') throw new LagerError(400, 'Bei Testartikeln steht die Art im Artikel.');
  }
  if (art === null) db.prepare('DELETE FROM bt_art_regeln WHERE ziel = ? AND ziel_id = ?').run(ziel, zielId);
  else db.prepare('INSERT OR REPLACE INTO bt_art_regeln (ziel, ziel_id, art) VALUES (?, ?, ?)').run(ziel, zielId, art);
}

const ganzAb0 = v => Number.isInteger(v) && v >= 0;
function pruefeTestArtikel(db, body) {
  const b = body || {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name) throw new LagerError(400, 'Bitte einen Namen angeben.');
  if (name.length > 200) throw new LagerError(400, 'Der Name ist zu lang.');
  if (!ARTEN.includes(b.art)) throw new LagerError(400, 'Bitte eine Art wählen.');
  const preis = b.preisCent === undefined || b.preisCent === null || b.preisCent === '' ? null : b.preisCent;
  if (preis !== null && !ganzAb0(preis)) throw new LagerError(400, 'Der Preis muss eine ganze Zahl ab 0 sein.');
  let menge = b.menge === undefined || b.menge === null || b.menge === '' ? null : b.menge;
  if (menge !== null && !ganzAb0(menge)) throw new LagerError(400, 'Die Menge muss eine ganze Zahl ab 0 sein.');
  if (b.art !== 'miete') menge = null;
  const einheit = typeof b.einheit === 'string' && b.einheit.trim() ? b.einheit.trim() : null;
  if (einheit && einheit.length > 40) throw new LagerError(400, 'Die Einheit ist zu lang.');
  const bemerkung = typeof b.bemerkung === 'string' && b.bemerkung.trim() ? b.bemerkung.trim().slice(0, 2000) : null;
  const ordnerId = b.ordnerId ? Number(b.ordnerId) : null;
  if (ordnerId && !db.prepare('SELECT 1 FROM bt_ordner WHERE id = ?').get(ordnerId)) throw new LagerError(400, 'Ordner nicht gefunden.');
  const steuerklasseId = b.steuerklasseId ? Number(b.steuerklasseId) : null;
  if (steuerklasseId && !db.prepare('SELECT 1 FROM bt_steuerklassen WHERE id = ?').get(steuerklasseId)) throw new LagerError(400, 'Steuerklasse nicht gefunden.');
  return { name, art: b.art, preis_cent: preis, menge, einheit, bemerkung, ordner_id: ordnerId, steuerklasse_id: steuerklasseId, suchtext: normSuche(name) };
}

function testArtikelOr(db, id) {
  const a = db.prepare('SELECT id, herkunft FROM bt_artikel WHERE id = ?').get(id);
  if (!a) throw new LagerError(404, 'Artikel nicht gefunden.');
  if (a.herkunft !== 'app') throw new LagerError(409, 'Importierte Daten sind schreibgeschützt.');
  return a;
}

function createTestArtikel(db, body) {
  const v = pruefeTestArtikel(db, body);
  const r = db.prepare(`INSERT INTO bt_artikel (herkunft, test, name, art, preis_cent, menge, einheit, bemerkung, ordner_id, steuerklasse_id, suchtext, geaendert_am)
    VALUES ('app', 1, @name, @art, @preis_cent, @menge, @einheit, @bemerkung, @ordner_id, @steuerklasse_id, @suchtext, datetime('now'))`).run(v);
  return Number(r.lastInsertRowid);
}
function updateTestArtikel(db, id, body) {
  testArtikelOr(db, id);
  const v = pruefeTestArtikel(db, body);
  db.prepare(`UPDATE bt_artikel SET name = @name, art = @art, preis_cent = @preis_cent, menge = @menge, einheit = @einheit, bemerkung = @bemerkung,
    ordner_id = @ordner_id, steuerklasse_id = @steuerklasse_id, suchtext = @suchtext, geaendert_am = datetime('now') WHERE id = @id`).run({ ...v, id });
}
function deleteTestArtikel(db, id) {
  testArtikelOr(db, id);
  db.transaction(() => {
    db.prepare('DELETE FROM bt_set_inhalt WHERE artikel_id = ? OR set_id = ?').run(id, id);
    // Positionen mit diesem Artikel in Testprojekten samt ihren Kindern (importierte Projekte enthalten nie Testartikel)
    db.prepare(`DELETE FROM bt_projekt_material WHERE eltern_id IN (SELECT id FROM bt_projekt_material WHERE artikel_id = ?)
      AND projekt_id IN (SELECT id FROM bt_projekte WHERE herkunft = 'app')`).run(id);
    db.prepare("DELETE FROM bt_projekt_material WHERE artikel_id = ? AND projekt_id IN (SELECT id FROM bt_projekte WHERE herkunft = 'app')").run(id);
    db.prepare("DELETE FROM bt_art_regeln WHERE ziel = 'artikel' AND ziel_id = ?").run(id);
    db.prepare('DELETE FROM bt_anzahl WHERE artikel_id = ?').run(id);
    db.prepare('DELETE FROM bt_artikel WHERE id = ?').run(id);
  })();
}

// Anzahl im Lager eintragen (ganze Zahl ab 0) oder mit null löschen; nur bei Mietmaterial.
function setAnzahl(db, artikelId, anzahl) {
  const a = db.prepare('SELECT * FROM bt_artikel WHERE id = ?').get(artikelId);
  if (!a) throw new LagerError(404, 'Artikel nicht gefunden.');
  if (anzahl === null || anzahl === undefined || anzahl === '') {
    db.prepare('DELETE FROM bt_anzahl WHERE artikel_id = ?').run(artikelId);
    return;
  }
  if (artOf(db, a).art !== 'miete') throw new LagerError(400, 'Eine Anzahl gibt es nur für Mietmaterial.');
  if (!ganzAb0(anzahl)) throw new LagerError(400, 'Die Anzahl muss eine ganze Zahl ab 0 sein.');
  db.prepare("INSERT OR REPLACE INTO bt_anzahl (artikel_id, anzahl, geaendert_am) VALUES (?, ?, datetime('now'))").run(artikelId, anzahl);
}

const listSteuerklassen = db => db.prepare('SELECT id, name, prozent FROM bt_steuerklassen WHERE verschwunden_am IS NULL ORDER BY prozent DESC, name').all();

module.exports = { LagerError, artOf, createArtResolver, listOrdner, listArtikel, getArtikel, artPruefen, setArtRegel,
  createTestArtikel, updateTestArtikel, deleteTestArtikel, listSteuerklassen, rentmanWebUrl, MAX_LISTE, anzahlVon, setAnzahl };

// Belegung von Mietmaterial (Phase 2a der Rentman-Ablösung): Anzahl im Lager, Überbuchungen, „Ohne Anzahl“.
// Belegt wird auf die genaue Uhrzeit vom Beginn des Aufbaus bis zum Ende des Abbaus; eine Position mit eigenem
// Zeitraum nutzt ihren. Endet A, wenn B beginnt, überschneiden sie sich nicht. Zeiten immer über Date.parse.
const { createArtResolver, anzahlVon } = require('./lager');
const { mengeVon } = require('./projekte');

const BELEGT = ['Bestätigt', 'Gepackt', 'Am Veranstaltungsort', 'Retour'];
const VORGEMERKT = ['Option'];
const ZAEHLT = [...BELEGT, ...VORGEMERKT];

const zeit = v => { const t = Date.parse(v); return Number.isNaN(t) ? null : t; };
const ms = v => (v instanceof Date ? v.getTime() : zeit(v));
const iso = t => new Date(t).toISOString();

// Positionen, die zählen: Status belegend oder vorgemerkt, echte Projekte immer, Testprojekte nur das eine (es ersetzt
// sein Original). Set-Köpfe zählen nie; Kinder eines optionalen Kopfs sind selbst vorgemerkt.
function positionen(db, testProjektId) {
  let original = null;
  if (testProjektId) {
    const t = db.prepare('SELECT kopie_von FROM bt_projekte WHERE id = ?').get(testProjektId);
    original = t ? t.kopie_von : null;
  }
  const rows = db.prepare(`SELECT m.id, m.eltern_id, m.artikel_id, m.menge, m.menge_gesamt, m.optional, m.zeit_von, m.zeit_bis,
      p.id AS projekt_id, p.nummer, p.name AS projekt_name, p.herkunft, p.test, p.plan_von, p.plan_bis, s.name AS status
    FROM bt_projekt_material m JOIN bt_projekte p ON p.id = m.projekt_id JOIN bt_status s ON s.id = p.status_id
    WHERE p.verschwunden_am IS NULL AND (p.herkunft = 'rentman' OR p.id = ?) AND p.id IS NOT ?
      AND s.name IN (${ZAEHLT.map(() => '?').join(',')})`).all(testProjektId || null, original, ...ZAEHLT);
  const byId = new Map(rows.map(r => [r.id, r]));
  const koepfe = new Set(rows.filter(r => r.eltern_id).map(r => r.eltern_id));
  const out = [];
  for (const r of rows) {
    if (koepfe.has(r.id) || !r.artikel_id) continue;
    const start = zeit(r.zeit_von && r.zeit_bis ? r.zeit_von : r.plan_von);
    const ende = zeit(r.zeit_von && r.zeit_bis ? r.zeit_bis : r.plan_bis);
    if (start === null || ende === null || ende <= start) continue;
    const kopf = r.eltern_id ? byId.get(r.eltern_id) : null;
    const vorgemerkt = VORGEMERKT.includes(r.status) || !!r.optional || !!(kopf && kopf.optional);
    out.push({ artikelId: r.artikel_id, menge: mengeVon(r), start, ende, vorgemerkt,
      projekt: { id: r.projekt_id, nummer: r.nummer, name: r.projekt_name, test: !!r.test } });
  }
  return out;
}

// Anzahl je Artikel (nur Mietmaterial), mit Herkunft.
function anzahlen(db) {
  const arts = createArtResolver(db);
  const app = new Map(db.prepare('SELECT artikel_id, anzahl FROM bt_anzahl').all().map(r => [r.artikel_id, r.anzahl]));
  const out = new Map();
  for (const a of db.prepare('SELECT * FROM bt_artikel').all()) {
    const art = arts.artOf(a).art;
    out.set(a.id, { name: a.name, art, row: a, ...anzahlVon(a, art, app.has(a.id) ? app.get(a.id) : null) });
  }
  return out;
}

function belegung(db, { von, bis, testProjektId = null, artikelIds = null } = {}) {
  const v = ms(von);
  const b = ms(bis);
  if (v === null || b === null || b <= v) return [];
  const anz = anzahlen(db);
  const nurArtikel = artikelIds ? new Set(artikelIds) : null;
  const jeArtikel = new Map();
  for (const p of positionen(db, testProjektId)) {
    const a = anz.get(p.artikelId);
    // Ohne Anzahl wird nicht geprüft; eine in der App eingetragene 0 heißt „keins da“ und zählt.
    if (!a || a.wert === null || a.wert === undefined) continue;
    if (nurArtikel && !nurArtikel.has(p.artikelId)) continue;
    if (!(p.start < b && p.ende > v)) continue;
    // Nur der gefragte Zeitraum zählt (laufende Projekte ab „jetzt“).
    const q = { ...p, start: Math.max(p.start, v), ende: Math.min(p.ende, b) };
    if (!jeArtikel.has(p.artikelId)) jeArtikel.set(p.artikelId, []);
    jeArtikel.get(p.artikelId).push(q);
  }
  const ergebnis = [];
  for (const [artikelId, liste] of jeArtikel) {
    const a = anz.get(artikelId);
    // Zeitpunkte, an denen sich etwas ändert; je Zeitpunkt erst alle Enden, dann alle Beginne (ergibt dieselbe Summe).
    const schritte = new Map();
    for (const p of liste) {
      for (const [t, f] of [[p.start, 1], [p.ende, -1]]) {
        if (!schritte.has(t)) schritte.set(t, { fest: 0, alle: 0 });
        const s = schritte.get(t);
        s.alle += f * p.menge;
        if (!p.vorgemerkt) s.fest += f * p.menge;
      }
    }
    // Jeder zusammenhängende Zeitraum, in dem mit Optionen mehr gebraucht wird als da ist, ist ein Engpass mit eigenem
    // Höchststand und eigenen Projekten; überbucht, wenn darin schon die festen Buchungen über der Anzahl liegen.
    const zeiten = [...schritte.keys()].sort((x, y) => x - y);
    const engpaesse = [];
    let offen = null;
    let fest = 0; let alle = 0;
    zeiten.forEach((t, i) => {
      fest += schritte.get(t).fest;
      alle += schritte.get(t).alle;
      const naechste = zeiten[i + 1];
      if (naechste !== undefined && alle > a.wert) {
        if (!offen) { offen = { von: t, bis: naechste, fest: fest, alle: alle }; engpaesse.push(offen); }
        offen.bis = naechste;
        offen.fest = Math.max(offen.fest, fest);
        offen.alle = Math.max(offen.alle, alle);
      } else offen = null;
    });
    for (const fenster of engpaesse) {
      const projekte = new Map();
      for (const p of liste.filter(x => x.start < fenster.bis && x.ende > fenster.von).sort((x, y) => x.start - y.start || x.projekt.name.localeCompare(y.projekt.name, 'de'))) {
        if (!projekte.has(p.projekt.id)) projekte.set(p.projekt.id, { ...p.projekt, menge: 0, vorgemerkt: true });
        const e = projekte.get(p.projekt.id);
        e.menge += p.menge;
        e.vorgemerkt = e.vorgemerkt && p.vorgemerkt;
      }
      ergebnis.push({ artikelId, name: a.name, anzahl: a.wert, quelle: a.quelle, fest: Math.max(fenster.fest, 0), mitOptionen: fenster.alle,
        stufe: fenster.fest > a.wert ? 'ueberbucht' : 'knapp', von: iso(fenster.von), bis: iso(fenster.bis), projekte: [...projekte.values()] });
    }
  }
  return ergebnis.sort((x, y) => Date.parse(x.von) - Date.parse(y.von) || x.name.localeCompare(y.name, 'de'));
}

const plusMonate = (d, n) => { const x = new Date(d.getTime()); x.setUTCMonth(x.getUTCMonth() + n); return x; };
const ueberbuchungen = (db, jetzt) => belegung(db, { von: jetzt, bis: plusMonate(jetzt, 12) });

// Je Projekt die Zahl der Artikel, die überbucht oder knapp sind (ein Artikel mit mehreren Engpässen zählt einmal,
// mit der schlimmsten Stufe).
function warnungenJeProjekt(db, jetzt) {
  const stufen = new Map();
  for (const e of ueberbuchungen(db, jetzt)) {
    for (const p of e.projekte) {
      if (!stufen.has(p.id)) stufen.set(p.id, new Map());
      const je = stufen.get(p.id);
      if (je.get(e.artikelId) !== 'ueberbucht') je.set(e.artikelId, e.stufe);
    }
  }
  const w = new Map();
  for (const [id, je] of stufen) {
    const z = { ueberbucht: 0, knapp: 0 };
    for (const stufe of je.values()) z[stufe] += 1;
    w.set(id, z);
  }
  return w;
}

// Belegung der Artikel eines Projekts über seinen ganzen Zeitraum (Testprojekte in ihrer eigenen Ansicht).
function belegungFuerProjekt(db, projektId) {
  const p = db.prepare('SELECT id, herkunft, plan_von, plan_bis FROM bt_projekte WHERE id = ?').get(projektId);
  if (!p) return [];
  const rows = db.prepare('SELECT artikel_id, zeit_von, zeit_bis FROM bt_projekt_material WHERE projekt_id = ? AND artikel_id IS NOT NULL').all(projektId);
  if (!rows.length) return [];
  const zeiten = [zeit(p.plan_von), zeit(p.plan_bis), ...rows.flatMap(r => [zeit(r.zeit_von), zeit(r.zeit_bis)])].filter(t => t !== null);
  if (!zeiten.length) return [];
  const von = Math.min(...zeiten);
  const bis = Math.max(...zeiten);
  return belegung(db, { von: new Date(von), bis: new Date(bis), testProjektId: p.herkunft === 'app' ? p.id : null, artikelIds: [...new Set(rows.map(r => r.artikel_id))] })
    .filter(e => e.projekte.some(x => x.id === p.id));
}

// Mietmaterial ohne Anzahl; zuerst, was in kommenden echten Projekten gebucht ist.
function ohneAnzahl(db, jetzt) {
  const t = jetzt.getTime();
  const gebucht = new Map();
  const rows = db.prepare(`SELECT DISTINCT m.artikel_id, p.id, p.plan_bis FROM bt_projekt_material m JOIN bt_projekte p ON p.id = m.projekt_id
    JOIN bt_status s ON s.id = p.status_id WHERE p.herkunft = 'rentman' AND p.verschwunden_am IS NULL AND s.name IN (${ZAEHLT.map(() => '?').join(',')})`).all(...ZAEHLT);
  for (const r of rows) {
    if (!(zeit(r.plan_bis) >= t)) continue;
    gebucht.set(r.artikel_id, (gebucht.get(r.artikel_id) || 0) + 1);
  }
  const out = [];
  for (const [id, a] of anzahlen(db)) {
    if (a.art !== 'miete' || a.wert !== null || a.row.ist_set || a.row.archiviert || a.row.verschwunden_am) continue;
    out.push({ id, name: a.name, gebuchtKommend: gebucht.get(id) || 0 });
  }
  return out.sort((x, y) => (y.gebuchtKommend > 0) - (x.gebuchtKommend > 0) || x.name.localeCompare(y.name, 'de'));
}

module.exports = { BELEGT, VORGEMERKT, anzahlVon, belegung, ueberbuchungen, warnungenJeProjekt, belegungFuerProjekt, ohneAnzahl };

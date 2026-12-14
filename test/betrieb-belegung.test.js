'use strict';
// Rentman-Ablösung, Phase 2a: Anzahl im Lager, Belegung von Mietmaterial, Überbuchungen. Nur erfundene Daten.
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { migrate } = require('../modules/betrieb/schema');
const B = require('../modules/betrieb/belegung');

const STATUS = ['Anfrage', 'Option', 'Bestätigt', 'Gepackt', 'Am Veranstaltungsort', 'Retour', 'Annulliert', 'Abgerundet'];
const VON = '2027-01-01T00:00:00.000Z';
const BIS = '2027-02-01T00:00:00.000Z';

function setup() {
  const db = new Database(':memory:');
  migrate(db);
  const st = {};
  STATUS.forEach((name, i) => { st[name] = Number(db.prepare("INSERT INTO bt_status (rentman_id, herkunft, name) VALUES (?, 'rentman', ?)").run(i + 1, name).lastInsertRowid); });
  const artikel = (rid, name, { rental = true, menge = 8, set = false, archiv = false } = {}) => Number(db.prepare(`INSERT INTO bt_artikel
    (rentman_id, herkunft, name, rentman_art, menge, ist_set, archiviert) VALUES (?, 'rentman', ?, ?, ?, ?, ?)`)
    .run(rid, name, rental ? 'Rental' : 'Sale', menge, set ? 1 : 0, archiv ? 1 : 0).lastInsertRowid);
  const a100 = artikel(100, 'Barmodul Eiche');
  let nr = 0;
  const projekt = (name, status, von, bis, { test: t = false, kopieVon = null } = {}) => {
    nr += 1;
    return Number(db.prepare(`INSERT INTO bt_projekte (rentman_id, herkunft, test, nummer, name, status_id, plan_von, plan_bis, kopie_von)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(t ? null : nr, t ? 'app' : 'rentman', t ? 1 : 0, String(1000 + nr), name, st[status], von, bis, kopieVon).lastInsertRowid);
  };
  const pos = (projektId, artikelId, menge, { eltern = null, optional = false, von = null, bis = null } = {}) => Number(db.prepare(`INSERT INTO bt_projekt_material
    (projekt_id, eltern_id, artikel_id, name, menge, menge_gesamt, optional, zeit_von, zeit_bis) VALUES (?, ?, ?, 'Position', ?, ?, ?, ?, ?)`)
    .run(projektId, eltern, artikelId, menge, menge, optional ? 1 : 0, von, bis).lastInsertRowid);
  const anzahl = (artikelId, n) => db.prepare("INSERT OR REPLACE INTO bt_anzahl (artikel_id, anzahl, geaendert_am) VALUES (?, ?, datetime('now'))").run(artikelId, n);
  const bel = (opts = {}) => B.belegung(db, { von: VON, bis: BIS, ...opts });
  return { db, st, artikel, a100, projekt, pos, anzahl, bel };
}

test('Überbuchung: zwei bestätigte Projekte gleichzeitig über der Anzahl', () => {
  const { a100, projekt, pos, anzahl, bel } = setup();
  anzahl(a100, 2);
  const a = projekt('Feier A', 'Bestätigt', '2027-01-10T14:00:00Z', '2027-01-10T23:00:00Z');
  const b = projekt('Feier B', 'Bestätigt', '2027-01-10T20:00:00Z', '2027-01-11T02:00:00Z');
  pos(a, a100, 2);
  pos(b, a100, 1);
  const r = bel();
  assert.equal(r.length, 1);
  assert.equal(r[0].artikelId, a100);
  assert.equal(r[0].name, 'Barmodul Eiche');
  assert.equal(r[0].stufe, 'ueberbucht');
  assert.equal(r[0].fest, 3);
  assert.equal(r[0].anzahl, 2);
  assert.equal(r[0].quelle, 'app');
  assert.equal(Date.parse(r[0].von), Date.parse('2027-01-10T20:00:00Z'));
  assert.equal(Date.parse(r[0].bis), Date.parse('2027-01-10T23:00:00Z'));
  assert.deepEqual(r[0].projekte.map(p => [p.name, p.menge, p.vorgemerkt, p.test]), [['Feier A', 2, false, false], ['Feier B', 1, false, false]]);
});

test('Warnungen je Projekt zählen überbuchte und knappe Artikel', () => {
  const { db, a100, artikel, projekt, pos, anzahl } = setup();
  const a2 = artikel(105, 'Stehtisch');
  anzahl(a100, 2);
  anzahl(a2, 1);
  const a = projekt('Feier A', 'Bestätigt', '2027-01-10T14:00:00Z', '2027-01-10T23:00:00Z');
  const b = projekt('Feier B', 'Option', '2027-01-10T20:00:00Z', '2027-01-11T02:00:00Z');
  pos(a, a100, 3);
  pos(a, a2, 1);
  pos(b, a2, 1);
  const w = B.warnungenJeProjekt(db, new Date('2027-01-01T00:00:00Z'));
  assert.deepEqual(w.get(a), { ueberbucht: 1, knapp: 1 });
  assert.deepEqual(w.get(b), { ueberbucht: 0, knapp: 1 });
});

test('Ende gleich Beginn überschneidet nicht', () => {
  const { a100, projekt, pos, anzahl, bel } = setup();
  anzahl(a100, 2);
  pos(projekt('A', 'Bestätigt', '2027-01-10T10:00:00Z', '2027-01-10T15:00:00Z'), a100, 2);
  pos(projekt('B', 'Bestätigt', '2027-01-10T15:00:00Z', '2027-01-10T20:00:00Z'), a100, 2);
  assert.deepEqual(bel(), []);
});

test('Position über Mitternacht zählt durchgehend', () => {
  const { a100, projekt, pos, anzahl, bel } = setup();
  anzahl(a100, 2);
  const a = projekt('A', 'Bestätigt', '2027-01-10T18:00:00Z', '2027-01-11T03:00:00Z');
  pos(a, a100, 2, { von: '2027-01-10T22:00:00Z', bis: '2027-01-11T02:00:00Z' });
  pos(projekt('B', 'Bestätigt', '2027-01-11T01:00:00Z', '2027-01-11T03:00:00Z'), a100, 2);
  const r = bel();
  assert.equal(r.length, 1);
  assert.equal(r[0].stufe, 'ueberbucht');
  assert.equal(r[0].fest, 4);
  assert.equal(Date.parse(r[0].von), Date.parse('2027-01-11T01:00:00Z'));
  assert.equal(Date.parse(r[0].bis), Date.parse('2027-01-11T02:00:00Z'));
});

test('Option und optionale Position machen nur knapp', () => {
  const { db, st, a100, projekt, pos, anzahl, bel } = setup();
  anzahl(a100, 2);
  pos(projekt('A', 'Bestätigt', '2027-01-10T14:00:00Z', '2027-01-10T23:00:00Z'), a100, 2);
  const b = projekt('B', 'Option', '2027-01-10T20:00:00Z', '2027-01-11T02:00:00Z');
  const p = pos(b, a100, 1);
  let r = bel();
  assert.equal(r.length, 1);
  assert.equal(r[0].stufe, 'knapp');
  assert.equal(r[0].fest, 2);
  assert.equal(r[0].mitOptionen, 3);
  assert.equal(r[0].projekte.find(x => x.name === 'B').vorgemerkt, true);
  db.prepare('UPDATE bt_projekte SET status_id = ? WHERE id = ?').run(st['Bestätigt'], b);
  db.prepare('UPDATE bt_projekt_material SET optional = 1 WHERE id = ?').run(p);
  r = bel();
  assert.equal(r[0].stufe, 'knapp');
});

test('Anfrage, Annulliert und Abgerundet belegen nichts; Gepackt, Am Veranstaltungsort und Retour schon', () => {
  const { a100, projekt, pos, anzahl, bel } = setup();
  anzahl(a100, 2);
  pos(projekt('A', 'Bestätigt', '2027-01-10T14:00:00Z', '2027-01-10T23:00:00Z'), a100, 2);
  for (const s of ['Anfrage', 'Annulliert', 'Abgerundet']) pos(projekt(s, s, '2027-01-10T15:00:00Z', '2027-01-10T22:00:00Z'), a100, 2);
  assert.deepEqual(bel(), []);
  for (const s of ['Gepackt', 'Am Veranstaltungsort', 'Retour']) {
    const x = setup();
    x.anzahl(x.a100, 2);
    x.pos(x.projekt('A', 'Bestätigt', '2027-01-10T14:00:00Z', '2027-01-10T23:00:00Z'), x.a100, 2);
    x.pos(x.projekt(s, s, '2027-01-10T15:00:00Z', '2027-01-10T22:00:00Z'), x.a100, 1);
    assert.equal(x.bel()[0].stufe, 'ueberbucht', s);
  }
});

test('Set-Kopf zählt nicht, Kinder zählen', () => {
  const { a100, artikel, projekt, pos, anzahl, bel } = setup();
  const set = artikel(104, 'Cocktailbar 4 Stunden', { set: true });
  anzahl(set, 1);
  anzahl(a100, 1);
  const a = projekt('A', 'Bestätigt', '2027-01-10T14:00:00Z', '2027-01-10T23:00:00Z');
  const kopf = pos(a, set, 2);
  pos(a, a100, 2, { eltern: kopf });
  assert.deepEqual(bel().map(x => x.artikelId), [a100]);
});

test('Kinder eines optionalen Set-Kopfs sind vorgemerkt', () => {
  const { a100, artikel, projekt, pos, anzahl, bel } = setup();
  const set = artikel(104, 'Cocktailbar 4 Stunden', { set: true, rental: false });
  anzahl(a100, 1);
  const a = projekt('A', 'Bestätigt', '2027-01-10T14:00:00Z', '2027-01-10T23:00:00Z');
  const kopf = pos(a, set, 1, { optional: true });
  pos(a, a100, 2, { eltern: kopf });
  const r = bel();
  assert.equal(r[0].stufe, 'knapp');
  assert.equal(r[0].projekte[0].vorgemerkt, true);
});

test('Testprojekt zählt nur in seiner eigenen Ansicht und ersetzt sein Original', () => {
  const { a100, projekt, pos, anzahl, bel } = setup();
  anzahl(a100, 1);
  const a = projekt('Echt A', 'Bestätigt', '2027-01-10T14:00:00Z', '2027-01-10T23:00:00Z');
  pos(a, a100, 2);
  const k = projekt('Kopie A', 'Bestätigt', '2027-01-10T14:00:00Z', '2027-01-10T23:00:00Z', { test: true, kopieVon: a });
  pos(k, a100, 2);
  const tb = projekt('Test B', 'Bestätigt', '2027-01-10T16:00:00Z', '2027-01-10T20:00:00Z', { test: true });
  pos(tb, a100, 1);
  let r = bel();
  assert.equal(r[0].fest, 2);
  assert.deepEqual(r[0].projekte.map(p => p.name), ['Echt A']);
  r = bel({ testProjektId: k });
  assert.equal(r[0].fest, 2);
  assert.deepEqual(r[0].projekte.map(p => [p.name, p.test]), [['Kopie A', true]]);
  r = bel({ testProjektId: tb });
  assert.equal(r[0].fest, 3);
  assert.deepEqual(r[0].projekte.map(p => p.name).sort(), ['Echt A', 'Test B']);
});

test('Anzahl aus Rentman, wenn keine in der App; Rentman-Menge 0 zählt als keine Anzahl', () => {
  const { db, a100, projekt, pos, bel } = setup();
  db.prepare('UPDATE bt_artikel SET menge = 1 WHERE id = ?').run(a100);
  pos(projekt('A', 'Bestätigt', '2027-01-10T14:00:00Z', '2027-01-10T23:00:00Z'), a100, 2);
  let r = bel();
  assert.equal(r[0].quelle, 'rentman');
  assert.equal(r[0].anzahl, 1);
  db.prepare('UPDATE bt_artikel SET menge = 0 WHERE id = ?').run(a100);
  assert.deepEqual(bel(), []);
  r = B.anzahlVon({ menge: 0 }, 'miete', null);
  assert.deepEqual(r, { wert: null, quelle: null });
  assert.deepEqual(B.anzahlVon({ menge: 5 }, 'miete', 3), { wert: 3, quelle: 'app' });
  assert.deepEqual(B.anzahlVon({ menge: 5 }, 'verbrauch', 3), { wert: null, quelle: null });
});

test('Anzahl ruht bei Verbrauch', () => {
  const { db, a100, projekt, pos, anzahl, bel } = setup();
  anzahl(a100, 2);
  pos(projekt('A', 'Bestätigt', '2027-01-10T14:00:00Z', '2027-01-10T23:00:00Z'), a100, 3);
  assert.equal(bel().length, 1);
  db.prepare("INSERT INTO bt_art_regeln (ziel, ziel_id, art) VALUES ('artikel', ?, 'verbrauch')").run(a100);
  assert.deepEqual(bel(), []);
  assert.ok(!B.ohneAnzahl(db, new Date(VON)).some(x => x.id === a100));
  assert.equal(db.prepare('SELECT anzahl FROM bt_anzahl WHERE artikel_id = ?').get(a100).anzahl, 2);
  db.prepare("DELETE FROM bt_art_regeln WHERE ziel = 'artikel' AND ziel_id = ?").run(a100);
  assert.equal(bel()[0].anzahl, 2);
});

test('Überbuchungen der nächsten 12 Monate', () => {
  const { a100, projekt, pos, anzahl, db } = setup();
  anzahl(a100, 1);
  pos(projekt('Bald', 'Bestätigt', '2027-03-10T14:00:00Z', '2027-03-10T23:00:00Z'), a100, 2);
  pos(projekt('Später', 'Bestätigt', '2028-03-10T14:00:00Z', '2028-03-10T23:00:00Z'), a100, 2);
  pos(projekt('Vorbei', 'Bestätigt', '2026-12-10T14:00:00Z', '2026-12-10T23:00:00Z'), a100, 2);
  const r = B.ueberbuchungen(db, new Date('2027-01-01T00:00:00Z'));
  assert.deepEqual(r.map(x => x.projekte[0].name), ['Bald']);
});

test('Ohne Anzahl: gebuchtes kommendes Material zuerst', () => {
  const { db, a100, artikel, projekt, pos, anzahl } = setup();
  db.prepare('UPDATE bt_artikel SET menge = NULL WHERE id = ?').run(a100);
  artikel(105, 'Stehtisch', { menge: 0 });
  const anh = artikel(106, 'Anhänger', { menge: null });
  const zelt = artikel(107, 'Zelt', { menge: null });
  artikel(108, 'Altes Zelt', { menge: null, archiv: true });
  artikel(109, 'Bar-Set', { menge: null, set: true });
  artikel(110, 'Sirup', { rental: false, menge: null });
  const mitAnzahl = artikel(111, 'Kühlschrank', { menge: null });
  anzahl(mitAnzahl, 2);
  pos(projekt('Kommend', 'Bestätigt', '2027-03-10T14:00:00Z', '2027-03-10T23:00:00Z'), zelt, 1);
  pos(projekt('Anfrage', 'Anfrage', '2027-03-10T14:00:00Z', '2027-03-10T23:00:00Z'), anh, 1);
  pos(projekt('Vorbei', 'Bestätigt', '2026-03-10T14:00:00Z', '2026-03-10T23:00:00Z'), anh, 1);
  pos(projekt('Test', 'Bestätigt', '2027-03-10T14:00:00Z', '2027-03-10T23:00:00Z', { test: true }), anh, 1);
  const r = B.ohneAnzahl(db, new Date('2027-01-01T00:00:00Z'));
  assert.deepEqual(r.map(x => [x.name, x.gebuchtKommend]), [['Zelt', 1], ['Anhänger', 0], ['Barmodul Eiche', 0], ['Stehtisch', 0]]);
});

// Nach der abschließenden Prüfung: jeder Engpass zählt, nicht nur der größte je Artikel.
test('Zwei getrennte Engpässe desselben Artikels erscheinen beide, mit ihren Projekten', () => {
  const { db, a100, projekt, pos, anzahl, bel } = setup();
  anzahl(a100, 1);
  const p1 = projekt('März A', 'Bestätigt', '2027-01-05T14:00:00Z', '2027-01-05T23:00:00Z');
  const p2 = projekt('März B', 'Bestätigt', '2027-01-05T16:00:00Z', '2027-01-05T22:00:00Z');
  const p3 = projekt('Mai A', 'Bestätigt', '2027-01-20T14:00:00Z', '2027-01-20T23:00:00Z');
  const p4 = projekt('Mai B', 'Bestätigt', '2027-01-20T18:00:00Z', '2027-01-21T01:00:00Z');
  const p5 = projekt('Später', 'Option', '2027-01-25T10:00:00Z', '2027-01-25T20:00:00Z');
  const p6 = projekt('Später fest', 'Bestätigt', '2027-01-25T12:00:00Z', '2027-01-25T18:00:00Z');
  pos(p1, a100, 1); pos(p2, a100, 2); pos(p3, a100, 1); pos(p4, a100, 1); pos(p5, a100, 1); pos(p6, a100, 1);
  const r = bel();
  assert.deepEqual(r.map(e => [e.stufe, e.fest, e.mitOptionen, e.projekte.map(p => p.name)]), [
    ['ueberbucht', 3, 3, ['März A', 'März B']],
    ['ueberbucht', 2, 2, ['Mai A', 'Mai B']],
    ['knapp', 1, 2, ['Später', 'Später fest']],
  ]);
  assert.deepEqual([Date.parse(r[1].von), Date.parse(r[1].bis)], [Date.parse('2027-01-20T18:00:00Z'), Date.parse('2027-01-20T23:00:00Z')]);
  const w = B.warnungenJeProjekt(db, new Date(VON));
  assert.deepEqual([p1, p2, p3, p4].map(id => w.get(id)), Array(4).fill({ ueberbucht: 1, knapp: 0 }));
  assert.deepEqual(B.belegungFuerProjekt(db, p3).map(e => e.stufe), ['ueberbucht']);
});

test('Anzahl 0 aus der App: jede feste Buchung ist überbucht, Option ist knapp', () => {
  const { a100, projekt, pos, anzahl, bel } = setup();
  anzahl(a100, 0);
  pos(projekt('Fest', 'Bestätigt', '2027-01-05T14:00:00Z', '2027-01-05T23:00:00Z'), a100, 1);
  pos(projekt('Vielleicht', 'Option', '2027-01-10T14:00:00Z', '2027-01-10T23:00:00Z'), a100, 1);
  assert.deepEqual(bel().map(e => [e.stufe, e.anzahl, e.projekte[0].name]), [['ueberbucht', 0, 'Fest'], ['knapp', 0, 'Vielleicht']]);
});

test('Warnungen zählen Artikel, nicht Engpässe: ein langes Projekt mit zwei Engpässen desselben Artikels', () => {
  const { db, a100, projekt, pos, anzahl } = setup();
  anzahl(a100, 1);
  const lang = projekt('Messe', 'Bestätigt', '2027-01-05T08:00:00Z', '2027-01-09T20:00:00Z');
  const k1 = projekt('Kurz 1', 'Bestätigt', '2027-01-05T10:00:00Z', '2027-01-05T12:00:00Z');
  const k2 = projekt('Kurz 2', 'Option', '2027-01-08T10:00:00Z', '2027-01-08T12:00:00Z');
  pos(lang, a100, 1); pos(k1, a100, 1); pos(k2, a100, 1);
  assert.equal(B.belegungFuerProjekt(db, lang).length, 2);
  assert.deepEqual(B.warnungenJeProjekt(db, new Date(VON)).get(lang), { ueberbucht: 1, knapp: 0 });
  assert.deepEqual(B.warnungenJeProjekt(db, new Date(VON)).get(k2), { ueberbucht: 0, knapp: 1 });
});

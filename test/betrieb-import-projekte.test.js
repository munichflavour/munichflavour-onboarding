'use strict';
// Rentman-Ablösung, Phase 2a: Import der Projekte (Status, Projektarten, Köpfe, Zeitraum) und des Materials.
// Nur erfundene Daten.
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { migrate } = require('../modules/betrieb/schema');
const { runImport } = require('../modules/betrieb/import/run');
const { lager } = require('../modules/betrieb/import/lager');
const { kontakte } = require('../modules/betrieb/import/kontakte');
const { projekte } = require('../modules/betrieb/import/projekte');
const { LEER } = require('../modules/betrieb/import/fetch');
const { createFakeRentman, lagerDaten, kontakteDaten, projekteDaten } = require('./betrieb-fake-rentman');

const JETZT = new Date('2026-12-13T03:00:00Z');

function setup() {
  const db = new Database(':memory:');
  migrate(db);
  const fake = createFakeRentman({ ...lagerDaten(), ...kontakteDaten(), ...projekteDaten() });
  const run = (opts = {}) => runImport({ db, get: fake.get, teile: [lager, kontakte, projekte], pause: 0, jetzt: () => JETZT, ...opts });
  return { db, fake, run };
}
const projekt = (db, rid) => db.prepare('SELECT * FROM bt_projekte WHERE rentman_id = ?').get(rid);
const kontaktId = (db, rid) => db.prepare('SELECT id FROM bt_kontakte WHERE rentman_id = ?').get(rid).id;
const apId = (db, rid) => db.prepare('SELECT id FROM bt_ansprechpartner WHERE rentman_id = ?').get(rid).id;
const statusName = (db, id) => (db.prepare('SELECT name FROM bt_status WHERE id = ?').get(id) || {}).name;
const rentmanIds = db => db.prepare("SELECT rentman_id FROM bt_projekte WHERE herkunft = 'rentman' ORDER BY rentman_id").all().map(p => p.rentman_id);

test('erster Lauf legt Status, Projektarten und Projekte im Zeitraum an', async () => {
  const { db, run } = setup();
  const r = await run();
  assert.equal(r.ergebnis, 'ok', r.fehler);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bt_status').get().n, 11);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bt_projektarten').get().n, 2);
  assert.deepEqual(rentmanIds(db), [1, 2, 4, 5, 6]);
  const p = projekt(db, 1);
  assert.equal(p.name, 'Sommerfest Beispiel GmbH');
  assert.equal(p.nummer, '1001');
  assert.equal(p.kunde_id, kontaktId(db, 200));
  assert.equal(p.kunde_ap_id, apId(db, 300));
  assert.equal(p.ort_id, kontaktId(db, 205));
  assert.equal(p.ort_ap_id, null);
  assert.equal(statusName(db, p.status_id), 'Bestätigt');
  assert.equal(db.prepare('SELECT name FROM bt_projektarten WHERE id = ?').get(p.projektart_id).name, 'Cocktailbar');
  assert.equal(p.projektleitung, 'Pia Planer');
  assert.equal(p.schlagworte, 'Sommer');
  assert.equal(p.hinweise, 'ca. 120 Gäste, Firmenfeier');
  assert.equal(p.plan_von, '2026-06-01T14:00:00+02:00');
  assert.equal(p.nutzung_bis, '2026-06-01T23:00:00+02:00');
  assert.equal(p.gaeste, null);
  assert.equal(p.anlass, null);
  assert.equal(p.unterprojekte, 1);
  assert.equal(p.fehlende_verweise, null);
  assert.match(p.suchtext, /sommerfest/);
  assert.match(p.suchtext, /gartenhalle/);
  assert.equal(r.zahlen.projekte.rentman, 6);
  assert.equal(r.zahlen.projekte.neu, 5);
  assert.deepEqual(r.zahlen.projekte.nicht_uebernommen, { 'älter als 3 Jahre': 1 });
  assert.equal(r.zahlen.status.neu, 11);
});

test('mehrere Unterprojekte: Status aus dem ersten nach Reihenfolge', async () => {
  const { db, run } = setup();
  await run();
  const p = projekt(db, 4);
  assert.equal(statusName(db, p.status_id), 'Anfrage');
  assert.equal(p.unterprojekte, 2);
});

test('fehlender Kunde bleibt leer und wird vermerkt', async () => {
  const { db, run } = setup();
  await run();
  const p = projekt(db, 5);
  assert.equal(p.kunde_id, null);
  assert.equal(p.fehlende_verweise, 'kunde');
});

test('zweiter Lauf ändert nichts', async () => {
  const { db, run } = setup();
  await run();
  const vorher = projekt(db, 1).geaendert_am;
  const r = await run({ jetzt: () => new Date('2026-12-14T03:00:00Z') });
  assert.equal(r.ergebnis, 'ok', r.fehler);
  assert.equal(r.zahlen.projekte.unveraendert, 5);
  assert.equal(r.zahlen.projekte.geaendert, 0);
  assert.equal(projekt(db, 1).geaendert_am, vorher);
});

test('Projekt fällt aus dem Zeitraum und wird gelöscht', async () => {
  const { db, fake, run } = setup();
  await run();
  const id = projekt(db, 2).id;
  fake.data['/projects'].find(p => p.id === 2).planperiod_end = '2023-01-01T23:00:00+01:00';
  fake.data['/projects'].find(p => p.id === 2).created = '2022-12-01T10:00:00+01:00';
  const r = await run();
  assert.equal(r.ergebnis, 'ok', r.fehler);
  assert.equal(projekt(db, 2), undefined);
  assert.equal(r.zahlen.projekte.geloescht, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bt_projekt_material WHERE projekt_id = ?').get(id).n, 0);
});

test('in Rentman gelöschtes Projekt wird markiert', async () => {
  const { db, fake, run } = setup();
  await run();
  fake.data['/projects'] = fake.data['/projects'].filter(p => p.id !== 6);
  const r = await run();
  assert.equal(r.ergebnis, 'ok', r.fehler);
  assert.ok(projekt(db, 6).verschwunden_am);
  assert.equal(r.zahlen.projekte.verschwunden, 1);
});

test('leere Projektliste bei vorhandenen Projekten bricht ab', async () => {
  const { db, fake, run } = setup();
  await run();
  fake.data['/projects'] = [];
  const r = await run();
  assert.equal(r.ergebnis, 'fehler');
  assert.equal(r.fehler, LEER);
  assert.deepEqual(rentmanIds(db), [1, 2, 4, 5, 6]);
  assert.equal(projekt(db, 1).verschwunden_am, null);
});

test('Testprojekte fasst der Import nie an', async () => {
  const { db, run } = setup();
  db.prepare("INSERT INTO bt_projekte (herkunft, test, name, plan_von, plan_bis) VALUES ('app', 1, 'Testfeier', '2027-01-01T10:00:00Z', '2027-01-01T20:00:00Z')").run();
  await run();
  await run();
  const t = db.prepare("SELECT * FROM bt_projekte WHERE herkunft = 'app'").get();
  assert.equal(t.name, 'Testfeier');
  assert.equal(t.verschwunden_am, null);
});

test('fetchAll ohne fields schickt keinen Schlüssel fields', async () => {
  const { fake, run } = setup();
  await run();
  const calls = fake.calls.filter(c => c.path === '/projects');
  assert.ok(calls.length >= 2);
  assert.ok(calls.some(c => !('fields' in c.params)), 'Projektliste des Teils projekte ohne fields');
});

// ---- Material je Projekt ----
const { istVollerLauf } = require('../modules/betrieb/import/nachts');
const { AUSFALL, PAGE } = require('../modules/betrieb/import/fetch');
const materialAufrufe = (fake, rid) => fake.calls.filter(c => c.path === `/projects/${rid}/projectequipment`).length;
const materialStand = db => db.prepare('SELECT rentman_id, projekt_id, gruppe_id IS NOT NULL g, eltern_id IS NOT NULL e, menge, menge_gesamt FROM bt_projekt_material ORDER BY rentman_id').all();

test('Material: Gruppen, Positionen, Set mit Inhalt, Preise verborgen gespeichert', async () => {
  const { db, run } = setup();
  const r = await run();
  assert.equal(r.ergebnis, 'ok', r.fehler);
  const p = projekt(db, 1);
  const pos = db.prepare('SELECT * FROM bt_projekt_material WHERE projekt_id = ? ORDER BY rang, id').all(p.id);
  const by = rid => pos.find(x => x.rentman_id === rid);
  assert.equal(by(902).eltern_id, by(901).id);
  assert.equal(by(903).eltern_id, by(901).id);
  assert.equal(by(903).menge, 4);
  assert.equal(by(903).menge_gesamt, 8);
  assert.equal(by(902).artikel_id, db.prepare('SELECT id FROM bt_artikel WHERE rentman_id = 100').get().id);
  assert.equal(by(902).zeit_von, null);
  assert.equal(by(905).zeit_von, '2026-06-01T10:00:00+02:00');
  assert.equal(by(905).zeit_bis, '2026-06-02T02:00:00+02:00');
  assert.equal(by(904).name, 'Maximal-Abnahmemenge');
  assert.equal(by(904).menge, 1600);
  assert.equal(by(901).preis_cent, 1000);
  assert.equal(by(902).gruppe_id, db.prepare('SELECT id FROM bt_projekt_gruppen WHERE rentman_id = 801').get().id);
  assert.equal(db.prepare('SELECT bemerkung FROM bt_projekt_gruppen WHERE rentman_id = 802').get().bemerkung, 'Abnahme 400 bis 1600');
  assert.ok(p.material_gelesen_am);
  assert.equal(r.zahlen.projekt_material.gelesen, 5);
  assert.equal(r.zahlen.projekt_material.uebersprungen, 0);
  assert.equal(r.zahlen.projekt_material.positionen, 7);
});

test('Kind ohne Eltern bleibt oben stehen', async () => {
  const { db, run } = setup();
  const r = await run();
  const kind = db.prepare('SELECT * FROM bt_projekt_material WHERE rentman_id = 906').get();
  assert.ok(kind);
  assert.equal(kind.eltern_id, null);
  assert.deepEqual(r.zahlen.projekt_material.nicht_uebernommen, {});
});

test('vergangenes unverändertes Projekt wird übersprungen', async () => {
  const { fake, run } = setup();
  await run();
  const vorher = materialAufrufe(fake, 2);
  const r = await run({ jetzt: () => new Date('2026-12-14T03:00:00Z') });
  assert.equal(r.ergebnis, 'ok', r.fehler);
  assert.equal(materialAufrufe(fake, 2), vorher);
  assert.equal(r.zahlen.projekt_material.uebersprungen, 4); // 1, 2, 4 und 5 liegen mehr als 14 Tage zurück
  assert.equal(r.zahlen.projekt_material.gelesen, 1);
});

test('geändertes vergangenes Projekt wird neu gelesen', async () => {
  const { db, fake, run } = setup();
  await run();
  const vorher = materialAufrufe(fake, 2);
  fake.data['/projects'].find(p => p.id === 2).modified = '2026-12-13T20:00:00+01:00';
  fake.data['/projects/2/projectequipment'][0].quantity = 3;
  await run({ jetzt: () => new Date('2026-12-14T03:00:00Z') });
  assert.equal(materialAufrufe(fake, 2), vorher + 1);
  assert.equal(db.prepare('SELECT menge FROM bt_projekt_material WHERE rentman_id = 911').get().menge, 3);
});

test('kommendes Projekt wird immer gelesen', async () => {
  const { fake, run } = setup();
  await run();
  await run({ jetzt: () => new Date('2026-12-14T03:00:00Z') });
  assert.equal(materialAufrufe(fake, 6), 2);
});

test('voller Lauf liest alles', async () => {
  const { run } = setup();
  await run();
  const r = await run({ jetzt: () => new Date('2026-12-14T03:00:00Z'), voll: true });
  assert.equal(r.zahlen.projekt_material.uebersprungen, 0);
  assert.equal(r.zahlen.projekt_material.gelesen, 5);
});

test('Fehler mitten im Material behält den alten Stand', async () => {
  const { db, fake, run } = setup();
  const viele = [];
  for (let i = 0; i < PAGE; i++) viele.push({ ...fake.data['/projects/1/projectequipment'][3], id: 10000 + i, order: 10 + i });
  fake.data['/projects/1/projectequipment'].push(...viele);
  assert.equal((await run()).ergebnis, 'ok');
  const vorher = materialStand(db);
  const gruppen = db.prepare('SELECT * FROM bt_projekt_gruppen ORDER BY id').all();
  assert.equal(materialAufrufe(fake, 1), 2);
  fake.data['/projects/1/projectequipment'][0].quantity = 7;
  fake.data['/projects'].find(p => p.id === 1).modified = '2026-12-13T02:00:00+01:00';
  fake.fail('/projects/1/projectequipment', 4, Object.assign(new Error('x'), { status: 500 }));
  const r = await run();
  assert.equal(r.ergebnis, 'fehler');
  assert.equal(r.fehler, AUSFALL);
  assert.deepEqual(materialStand(db), vorher);
  assert.deepEqual(db.prepare('SELECT * FROM bt_projekt_gruppen ORDER BY id').all(), gruppen);
});

test('Material eines gelöschten Projekts wird mitgelöscht', async () => {
  const { db, fake, run } = setup();
  await run();
  const id = projekt(db, 2).id;
  assert.ok(db.prepare('SELECT COUNT(*) n FROM bt_projekt_material WHERE projekt_id = ?').get(id).n > 0);
  Object.assign(fake.data['/projects'].find(p => p.id === 2), { planperiod_end: '2023-01-01T23:00:00+01:00', created: '2022-12-01T10:00:00+01:00' });
  await run();
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bt_projekt_material WHERE projekt_id = ?').get(id).n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bt_projekt_gruppen WHERE projekt_id = ?').get(id).n, 0);
});

test('istVollerLauf: Sonntag in Berlin', () => {
  assert.equal(istVollerLauf(new Date('2026-12-13T03:30:00Z')), true);
  assert.equal(istVollerLauf(new Date('2026-12-14T03:30:00Z')), false);
  assert.equal(istVollerLauf(new Date('2026-12-12T23:30:00Z')), true);
});

// Nach der abschließenden Prüfung: Das Material vieler Projekte kommt mit Pausen, damit Eventabschluss und Anfragen
// (derselbe Rentman-Schlüssel) nicht ausgebremst werden.
test('Pause vor jeder Material-Anfrage, auch zwischen den Projekten', async () => {
  const db = new Database(':memory:');
  migrate(db);
  const fake = createFakeRentman({ ...lagerDaten(), ...kontakteDaten(), ...projekteDaten() });
  const zeiten = [];
  const get = async (path, params) => { if (/^\/projects\/\d+\//.test(path)) zeiten.push(Date.now()); return fake.get(path, params); };
  const r = await runImport({ db, get, teile: [lager, kontakte, projekte], pause: 40, jetzt: () => JETZT });
  assert.equal(r.ergebnis, 'ok', r.fehler);
  assert.equal(zeiten.length, 10, 'je 5 Projekte Gruppen und Positionen');
  for (let i = 1; i < zeiten.length; i++) assert.ok(zeiten[i] - zeiten[i - 1] >= 35, `Abstand ${i}: ${zeiten[i] - zeiten[i - 1]} ms`);
});

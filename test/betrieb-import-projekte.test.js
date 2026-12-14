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

'use strict';
// Rentman-Ablösung, Phase 1: Import der Kontakte, Einteilung in Kunden und Orte, 3-Jahres-Regel. Nur erfundene Daten.
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { migrate } = require('../modules/betrieb/schema');
const { runImport } = require('../modules/betrieb/import/run');
const { lager } = require('../modules/betrieb/import/lager');
const { kontakte } = require('../modules/betrieb/import/kontakte');
const { einteilen } = require('../modules/betrieb/import/einteilen');
const { mapKontakt } = require('../modules/betrieb/import/map');
const { LEER } = require('../modules/betrieb/import/fetch');
const { createFakeRentman, lagerDaten, kontakteDaten } = require('./betrieb-fake-rentman');

const JETZT = new Date('2026-12-13T12:00:00Z');
const GRUND = 'privat, ohne Projekt in 3 Jahren';

function setup() {
  const db = new Database(':memory:');
  migrate(db);
  const fake = createFakeRentman({ ...lagerDaten(), ...kontakteDaten() });
  const run = (jetzt = JETZT) => runImport({ db, get: fake.get, teile: [lager, kontakte], pause: 0, jetzt: () => jetzt });
  return { db, fake, run };
}
const kontakt = (db, rid) => db.prepare('SELECT * FROM bt_kontakte WHERE rentman_id = ?').get(rid);
const personen = (db, rid) => db.prepare('SELECT p.* FROM bt_ansprechpartner p JOIN bt_kontakte k ON k.id = p.kontakt_id WHERE k.rentman_id = ?').all(rid);

test('einteilen: Kunden, Orte, 3-Jahres-Regel', () => {
  const d = kontakteDaten();
  const e = einteilen(d['/contacts'], d['/projects'], { jetzt: JETZT, ortsOrdnerId: 35 });
  const get = id => e.get(id);
  assert.deepEqual(get(200), { uebernehmen: true, istKunde: true, istOrt: false, mitPersonen: true, grund: null });
  assert.deepEqual([get(201).istKunde, get(201).istOrt], [true, true]);
  assert.equal(get(202).uebernehmen, true);
  assert.deepEqual(get(203), { uebernehmen: false, istKunde: true, istOrt: false, mitPersonen: false, grund: GRUND });
  assert.equal(get(204).uebernehmen, true);
  assert.deepEqual([get(205).istKunde, get(205).istOrt], [false, true]);
  assert.deepEqual([get(206).uebernehmen, get(206).istKunde, get(206).istOrt, get(206).mitPersonen], [true, true, false, false]);
  assert.equal(get(207).uebernehmen, true);
  assert.deepEqual([get(209).uebernehmen, get(209).mitPersonen], [true, false]);
  assert.deepEqual([get(210).uebernehmen, get(210).istKunde, get(210).istOrt], [true, false, true]);
});

test('falsches Projektdatum zählt mit Anlagedatum', () => {
  const d = kontakteDaten();
  const e = einteilen(d['/contacts'], d['/projects'], { jetzt: JETZT, ortsOrdnerId: 35 });
  assert.equal(e.get(208).uebernehmen, true);
  assert.equal(e.get(208).mitPersonen, true);
});

test('mapKontakt nimmt visit vor mailing und füllt die Rechnungsanschrift', () => {
  const d = kontakteDaten()['/contacts'];
  const firma = mapKontakt(d.find(c => c.id === 200));
  assert.deepEqual([firma.art, firma.name, firma.strasse, firma.hausnummer, firma.plz, firma.ort, firma.land], ['firma', 'Beispiel GmbH', 'Hauptstraße', '1', '80331', 'München', 'de']);
  assert.deepEqual([firma.re_strasse, firma.re_plz], ['Postfach', '80332']);
  assert.equal(firma.ust_id, 'DE 123 456 789');
  assert.equal(firma.leitweg_id, null);
  assert.equal(firma.zahlungsziel_tage, null);
  const privat = mapKontakt(d.find(c => c.id === 202));
  assert.deepEqual([privat.art, privat.name, privat.vorname, privat.nachname, privat.strasse, privat.ort], ['privat', 'Erika Müller', 'Erika', 'Müller', 'Lindenweg', 'München']);
  assert.equal(privat.email, 'Erika.Mueller@example.org');
});

test('Import legt Kunden, Orte und Ansprechpartner an', async () => {
  const { db, run } = setup();
  const r = await run();
  assert.equal(r.ergebnis, 'ok', r.fehler);
  assert.equal(kontakt(db, 203), undefined);
  assert.equal(kontakt(db, 200).ist_kunde, 1);
  assert.deepEqual([kontakt(db, 201).ist_kunde, kontakt(db, 201).ist_ort], [1, 1]);
  assert.deepEqual([kontakt(db, 205).ist_kunde, kontakt(db, 205).ist_ort], [0, 1]);
  assert.equal(kontakt(db, 205).ordner_id, db.prepare('SELECT id FROM bt_ordner WHERE rentman_id = 35').get().id);
  assert.equal(kontakt(db, 200).herkunft, 'rentman');
  assert.ok(kontakt(db, 202).suchtext.includes('muller'));
  assert.deepEqual(personen(db, 200).map(p => [p.vorname, p.nachname, p.funktion, p.email]), [['Anna', 'Probe', 'Assistenz', 'anna@beispiel-gmbh.example']]);
  assert.equal(personen(db, 202).length, 1);
  assert.equal(personen(db, 206).length, 0);
  assert.equal(personen(db, 209).length, 0);
  assert.equal(r.zahlen.kontakte.rentman, 11);
  assert.equal(r.zahlen.kontakte.neu, 10);
  assert.deepEqual(r.zahlen.kontakte.nicht_uebernommen, { [GRUND]: 1 });
  assert.equal(r.zahlen.ansprechpartner.rentman, 6);
  assert.equal(r.zahlen.ansprechpartner.neu, 3);
  assert.deepEqual(r.zahlen.ansprechpartner.nicht_uebernommen, { 'Firma ohne Projekt in 3 Jahren': 2, 'Kontakt nicht übernommen': 1 });
  const second = await run();
  assert.equal(second.zahlen.kontakte.unveraendert, 10);
  assert.equal(second.zahlen.ansprechpartner.unveraendert, 3);
});

test('fällt ein Privatkunde aus dem Zeitraum, wird er mit Ansprechpartnern gelöscht', async () => {
  const { db, run } = setup();
  await run();
  assert.ok(kontakt(db, 202));
  // Ein Jahr später: Projekt von Erika Müller (Ende 10.01.2024) liegt mehr als 3 Jahre zurück
  const r = await run(new Date('2027-12-13T12:00:00Z'));
  assert.equal(r.ergebnis, 'ok', r.fehler);
  assert.equal(kontakt(db, 202), undefined);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM bt_ansprechpartner WHERE vorname = 'Erika'").get().n, 0);
  assert.ok(r.zahlen.kontakte.geloescht >= 1);
  assert.ok(r.zahlen.ansprechpartner.geloescht >= 1);
});

test('Ansprechpartner einer Firma, die aus dem Zeitraum fällt, werden gelöscht, die Firma bleibt', async () => {
  const { db, fake, run } = setup();
  await run();
  assert.equal(personen(db, 201).length, 1);
  // Hotel Seeblick: alle Projekte bekommen ein altes Ende
  for (const p of fake.data['/projects']) {
    if (p.customer === '/contacts/201' || p.location === '/contacts/201') { p.planperiod_end = '2021-01-01T10:00:00+01:00'; p.created = '2021-01-01T10:00:00+01:00'; }
  }
  const r = await run();
  assert.equal(r.ergebnis, 'ok', r.fehler);
  assert.ok(kontakt(db, 201));
  assert.equal(kontakt(db, 201).verschwunden_am, null);
  assert.equal(personen(db, 201).length, 0);
});

test('in Rentman gelöschter Kontakt wird markiert, nicht gelöscht', async () => {
  const { db, fake, run } = setup();
  await run();
  fake.data['/contacts'] = fake.data['/contacts'].filter(c => c.id !== 200);
  const r = await run();
  assert.equal(r.ergebnis, 'ok', r.fehler);
  assert.ok(kontakt(db, 200).verschwunden_am);
  assert.equal(r.zahlen.kontakte.verschwunden, 1);
});

test('leere Kontaktliste löscht nichts', async () => {
  const { db, fake, run } = setup();
  await run();
  const vorher = db.prepare('SELECT COUNT(*) n FROM bt_kontakte').get().n;
  fake.data['/contacts'] = [];
  const r = await run();
  assert.equal(r.ergebnis, 'fehler');
  assert.equal(r.fehler, LEER);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bt_kontakte WHERE verschwunden_am IS NULL').get().n, vorher);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bt_ansprechpartner').get().n, 3);
});

test('leere Projektliste löscht keine Privatkunden', async () => {
  const { db, fake, run } = setup();
  await run();
  fake.data['/projects'] = [];
  const r = await run();
  assert.equal(r.ergebnis, 'fehler');
  assert.equal(r.fehler, LEER);
  assert.ok(kontakt(db, 202));
});

test('Testkunde bleibt unberührt', async () => {
  const { db, run } = setup();
  db.prepare("INSERT INTO bt_kontakte (herkunft, test, art, name, ist_kunde) VALUES ('app', 1, 'privat', 'Testkunde Muster', 1)").run();
  const vorher = db.prepare("SELECT * FROM bt_kontakte WHERE herkunft = 'app'").get();
  await run();
  await run(new Date('2030-01-01T00:00:00Z'));
  assert.deepEqual(db.prepare("SELECT * FROM bt_kontakte WHERE herkunft = 'app'").get(), vorher);
});

test('Protokoll enthält keine Namen', async () => {
  const { db, run } = setup();
  await run();
  const text = db.prepare('SELECT zahlen FROM bt_import_laeufe').all().map(r => r.zahlen).join(' ');
  for (const name of ['Müller', 'Beispiel', 'Seeblick', 'Anna', 'Alt', 'example']) assert.ok(!text.includes(name), name);
});

test('in Rentman gelöschter Privatkontakt wird gelöscht, sobald er aus dem Zeitraum fällt', async () => {
  const { db, fake, run } = setup();
  await run();
  fake.data['/contacts'] = fake.data['/contacts'].filter(c => c.id !== 202);
  fake.data['/contactpersons'] = fake.data['/contactpersons'].filter(p => p.id !== 302);
  fake.data['/projects'] = fake.data['/projects'].filter(p => p.id !== 4);
  const r = await run();
  assert.equal(r.ergebnis, 'ok', r.fehler);
  assert.equal(kontakt(db, 202), undefined);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM bt_ansprechpartner WHERE vorname = 'Erika'").get().n, 0);
  assert.ok(r.zahlen.kontakte.geloescht >= 1);
  // In Rentman gelöschte Firma bleibt markiert stehen
  fake.data['/contacts'] = fake.data['/contacts'].filter(c => c.id !== 209);
  await run();
  assert.ok(kontakt(db, 209).verschwunden_am);
});

test('in Rentman gelöschter Privatkontakt mit aktuellem Projekt bleibt markiert', async () => {
  const { db, fake, run } = setup();
  await run();
  fake.data['/contacts'] = fake.data['/contacts'].filter(c => c.id !== 204);
  await run();
  assert.ok(kontakt(db, 204).verschwunden_am);
});

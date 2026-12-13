'use strict';
// Rentman-Ablösung, Phase 1: Import des Lagers (Steuerklassen, Ordner, Artikel, Sets, Bestand). Nur erfundene Daten.
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { migrate } = require('../modules/betrieb/schema');
const { runImport } = require('../modules/betrieb/import/run');
const { lager } = require('../modules/betrieb/import/lager');
const { LEER, AUSFALL } = require('../modules/betrieb/import/fetch');
const { createFakeRentman, lagerDaten } = require('./betrieb-fake-rentman');

function setup() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  migrate(db);
  const fake = createFakeRentman(lagerDaten());
  const run = (opts = {}) => runImport({ db, get: fake.get, teile: [lager], pause: 0, ...opts });
  return { db, fake, run };
}
const artikel = (db, rid) => db.prepare('SELECT * FROM bt_artikel WHERE rentman_id = ?').get(rid);

test('erster Lauf legt Steuerklassen, Ordner, Artikel und Sets an', async () => {
  const { db, run } = setup();
  const r = await run();
  assert.equal(r.ergebnis, 'ok');
  assert.deepEqual(db.prepare('SELECT prozent FROM bt_steuerklassen ORDER BY rentman_id').all().map(x => x.prozent), [19, 7, 0]);
  const bar = artikel(db, 100);
  assert.equal(bar.menge, 8);
  assert.equal(bar.rentman_art, 'Rental');
  assert.equal(bar.herkunft, 'rentman');
  assert.equal(bar.bemerkung, 'Aufbau 30 Minuten');
  const gw = artikel(db, 101);
  assert.equal(gw.menge, null);
  assert.equal(gw.preis_cent, 1250);
  assert.equal(gw.einheit, 'Liter');
  assert.equal(gw.steuerklasse_id, db.prepare('SELECT id FROM bt_steuerklassen WHERE rentman_id = 1').get().id);
  assert.equal(gw.ordner_id, db.prepare('SELECT id FROM bt_ordner WHERE rentman_id = 12').get().id);
  assert.equal(artikel(db, 103).ordner_id, null);
  const mobile = db.prepare('SELECT * FROM bt_ordner WHERE rentman_id = 11').get();
  assert.equal(mobile.parent_id, db.prepare('SELECT id FROM bt_ordner WHERE rentman_id = 10').get().id);
  assert.equal(mobile.liste, 'equipment');
  const set = artikel(db, 104);
  assert.equal(set.ist_set, 1);
  const inhalt = db.prepare('SELECT artikel_id, menge FROM bt_set_inhalt WHERE set_id = ? ORDER BY rang').all(set.id);
  assert.deepEqual(inhalt, [{ artikel_id: bar.id, menge: 1 }, { artikel_id: artikel(db, 102).id, menge: 4 }]);
  assert.equal(r.zahlen.artikel.neu, 5);
  assert.equal(r.zahlen.artikel.rentman, 5);
  assert.equal(r.zahlen.set_inhalt.neu, 2);
  assert.equal(r.zahlen.steuerklassen.neu, 3);
  assert.equal(r.zahlen.ordner.neu, 6);
  const lauf = db.prepare('SELECT * FROM bt_import_laeufe').get();
  assert.equal(lauf.ergebnis, 'ok');
  assert.ok(lauf.beendet_am);
});

test('gleicher Stand ändert nichts', async () => {
  const { db, run } = setup();
  await run({ jetzt: () => new Date('2026-12-13T03:00:00Z') });
  const vorher = artikel(db, 101).geaendert_am;
  const r = await run({ jetzt: () => new Date('2026-12-14T03:00:00Z') });
  assert.equal(r.zahlen.artikel.neu, 0);
  assert.equal(r.zahlen.artikel.geaendert, 0);
  assert.equal(r.zahlen.artikel.unveraendert, 5);
  assert.equal(r.zahlen.set_inhalt.unveraendert, 2);
  assert.equal(artikel(db, 101).geaendert_am, vorher);
});

test('geänderter Preis wird übernommen, verschwundener Artikel markiert, wiederkehrender entmarkiert', async () => {
  const { db, fake, run } = setup();
  await run();
  fake.data['/equipment'].find(a => a.id === 101).price = 13;
  const weg = fake.data['/equipment'].splice(fake.data['/equipment'].findIndex(a => a.id === 103), 1)[0];
  let r = await run();
  assert.equal(artikel(db, 101).preis_cent, 1300);
  assert.equal(r.zahlen.artikel.geaendert, 1);
  assert.equal(r.zahlen.artikel.verschwunden, 1);
  assert.ok(artikel(db, 103).verschwunden_am);
  fake.data['/equipment'].push(weg);
  r = await run();
  assert.equal(artikel(db, 103).verschwunden_am, null);
  assert.equal(r.zahlen.artikel.wieder, 1);
});

test('Testartikel bleibt unberührt', async () => {
  const { db, run } = setup();
  db.prepare("INSERT INTO bt_artikel (name, herkunft, test, art, preis_cent) VALUES ('Testartikel Probe', 'app', 1, 'verbrauch', 100)").run();
  const vorher = db.prepare("SELECT * FROM bt_artikel WHERE herkunft = 'app'").get();
  await run();
  await run();
  assert.deepEqual(db.prepare("SELECT * FROM bt_artikel WHERE herkunft = 'app'").get(), vorher);
});

test('Abbruch auf Seite 2 ändert nichts', async () => {
  const { db, fake, run } = setup();
  // Mehr als eine Seite Artikel, damit es eine zweite Seite gibt
  for (let i = 0; i < 320; i++) fake.data['/equipment'].push({ id: 2000 + i, name: `Artikel ${i}`, type: 'item', rental_sales: 'Sale', price: 1, folder: null, taxclass: null });
  await run();
  const vorher = db.prepare('SELECT COUNT(*) n FROM bt_artikel').get().n;
  fake.data['/equipment'].find(a => a.id === 101).price = 99;
  fake.fail('/equipment', 4, Object.assign(new Error('Rentman antwortet mit Fehler 500'), { status: 500 }));
  const r = await run();
  assert.equal(r.ergebnis, 'fehler');
  assert.equal(r.fehler, AUSFALL);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bt_artikel').get().n, vorher);
  assert.equal(artikel(db, 101).preis_cent, 1250);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM bt_import_laeufe WHERE ergebnis = 'fehler'").get().n, 1);
  assert.equal((await run()).ergebnis, 'ok');
});

test('leere Liste trotz vorhandener Artikel bricht ab', async () => {
  const { db, fake, run } = setup();
  await run();
  fake.data['/equipment'] = [];
  const r = await run();
  assert.equal(r.ergebnis, 'fehler');
  assert.equal(r.fehler, LEER);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bt_artikel WHERE verschwunden_am IS NOT NULL').get().n, 0);
});

test('nur GET mit fields und Seiten zu 300', async () => {
  const { fake, run } = setup();
  await run();
  assert.ok(fake.calls.length > 0);
  for (const c of fake.calls) {
    assert.ok(c.params.fields, `${c.path} ohne fields`);
    assert.equal(c.params.limit, 300);
  }
});

test('leere Set-Inhalte oder Lagerbewegungen trotz vorhandener Daten brechen ab', async () => {
  for (const pfad of ['/equipmentsetscontent', '/stockmovements']) {
    const { db, fake, run } = setup();
    assert.equal((await run()).ergebnis, 'ok');
    fake.data[pfad] = [];
    const r = await run();
    assert.equal(r.ergebnis, 'fehler', pfad);
    assert.equal(r.fehler, LEER, pfad);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM bt_set_inhalt').get().n, 2, pfad);
    assert.equal(artikel(db, 100).menge, 8, pfad);
  }
});

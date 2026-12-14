'use strict';
// Rentman-Ablösung, Phase 2a: Projekte ansehen, Testprojekte, Belegung über die API. Nur erfundene Daten.
process.env.PORTAL_ENTWICKLER = 'entwickler';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');
const { createFakeRentman, lagerDaten, kontakteDaten, projekteDaten } = require('./betrieb-fake-rentman');
const { runImport } = require('../modules/betrieb/import/run');
const { lager } = require('../modules/betrieb/import/lager');
const { kontakte } = require('../modules/betrieb/import/kontakte');
const { projekte } = require('../modules/betrieb/import/projekte');

const JETZT = new Date('2026-12-13T12:00:00Z');
let P, dev, buero, max, anon, fake;
const pid = rid => P.db.prepare('SELECT id FROM bt_projekte WHERE rentman_id = ?').get(rid).id;
const kid = rid => P.db.prepare('SELECT id FROM bt_kontakte WHERE rentman_id = ?').get(rid).id;
const aid = rid => P.db.prepare('SELECT id FROM bt_artikel WHERE rentman_id = ?').get(rid).id;
const importieren = (jetzt = JETZT) => runImport({ db: P.db, get: fake.get, teile: [lager, kontakte, projekte], pause: 0, jetzt: () => jetzt });

test.before(async () => {
  P = await startPortal();
  P.addUser('entwickler', 'passwort-dev-1', 'admin', 'Entwickler Konto');
  P.addUser('buero', 'passwort-buero-1', 'admin', 'Buero Konto');
  P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  dev = P.client(); assert.equal((await dev.login('entwickler', 'passwort-dev-1')).status, 200);
  buero = P.client(); assert.equal((await buero.login('buero', 'passwort-buero-1')).status, 200);
  max = P.client(); assert.equal((await max.login('max', 'passwort-max-1')).status, 200);
  anon = P.client();
  fake = createFakeRentman({ ...lagerDaten(), ...kontakteDaten(), ...projekteDaten() });
  assert.equal((await importieren()).ergebnis, 'ok');
  P.app.locals.betriebJetzt = JETZT;
});
test.after(() => P.close());

async function assertInvisible(client, method, path, body) {
  const f = '/api/gibt-es-nicht-xyz';
  const ref = await client.call(method, f, body);
  const r = await client.call(method, path, body);
  assert.equal(r.status, 404, `${method} ${path}`);
  assert.equal(r.text, ref.text.split(f).join(path), `${method} ${path} verrät sich`);
}

test('Projekte sind für alle anderen unsichtbar', async () => {
  for (const c of [anon, max, buero]) {
    await assertInvisible(c, 'GET', '/api/betrieb/projekte');
    await assertInvisible(c, 'GET', '/api/betrieb/projekte/listen');
    await assertInvisible(c, 'GET', `/api/betrieb/projekte/${pid(1)}`);
  }
});

test('Liste kommend, vergangen, alle, Suche über Ort', async () => {
  let r = (await dev.call('GET', '/api/betrieb/projekte?filter=kommend')).json;
  assert.deepEqual(r.projekte.map(p => p.nummer), ['1006']);
  r = (await dev.call('GET', '/api/betrieb/projekte?filter=vergangen')).json;
  assert.deepEqual(r.projekte.map(p => p.nummer), ['1001', '1002', '1005', '1004']);
  assert.equal(r.projekte[0].status, 'Bestätigt');
  assert.equal(r.projekte[0].ort, 'Gartenhalle');
  r = (await dev.call('GET', `/api/betrieb/projekte?filter=alle&q=${encodeURIComponent('seeblick')}`)).json;
  assert.ok(r.projekte.length >= 1);
  assert.ok(r.projekte.every(p => ['1002', '1006'].includes(p.nummer)));
  r = (await dev.call('GET', '/api/betrieb/projekte?filter=alle&q=1004')).json;
  assert.deepEqual(r.projekte.map(p => p.nummer), ['1004']);
  const listen = (await dev.call('GET', '/api/betrieb/projekte/listen')).json;
  const bestaetigt = listen.status.find(s => s.name === 'Bestätigt').id;
  r = (await dev.call('GET', `/api/betrieb/projekte?filter=alle&status=${bestaetigt}`)).json;
  assert.deepEqual(r.projekte.map(p => p.nummer).sort(), ['1001', '1005', '1006']);
  assert.ok(listen.arten.some(a => a.name === 'Cocktailbar'));
});

test('Detail mit Zeitplan, Hinweisen und Material ohne Preise', async () => {
  const r = await dev.call('GET', `/api/betrieb/projekte/${pid(1)}`);
  assert.equal(r.status, 200);
  const d = r.json;
  assert.deepEqual(d.zeitplan.map(z => z.abschnitt), ['Aufbau', 'Service', 'Abbau']);
  assert.equal(d.zeitplan[0].von, '2026-06-01T14:00:00+02:00');
  assert.equal(d.zeitplan[0].bis, '2026-06-01T18:00:00+02:00');
  assert.equal(d.hinweise, 'ca. 120 Gäste, Firmenfeier');
  assert.equal(d.kunde.name, 'Beispiel GmbH');
  assert.equal(d.kundeAp.name, 'Anna Probe');
  assert.equal(d.ort.name, 'Gartenhalle');
  assert.equal(d.status.name, 'Bestätigt');
  assert.equal(d.art.name, 'Cocktailbar');
  assert.equal(d.test, false);
  assert.deepEqual(d.gruppen.map(g => g.name), ['Bar', 'Drinks']);
  const set = d.gruppen[0].positionen[0];
  assert.equal(set.name, 'Cocktailbar 4 Stunden');
  assert.deepEqual(set.kinder.map(k => k.menge), [2, 8]);
  assert.equal(d.gruppen[1].bemerkung, 'Abnahme 400 bis 1600');
  assert.ok(d.gruppen[1].positionen.some(p => p.name === 'Eiswürfel'));
  const text = JSON.stringify(d);
  assert.ok(!text.includes('preis'));
  assert.ok(!text.includes('rabatt'));
  assert.ok(!text.includes('faktor'));
});

test('Zeitplan ohne Aufbau und Abbau, wenn Planung gleich Nutzung', async () => {
  const d = (await dev.call('GET', `/api/betrieb/projekte/${pid(6)}`)).json;
  assert.deepEqual(d.zeitplan.map(z => z.abschnitt), ['Service']);
});

test('unbekanntes Projekt ergibt 404 mit Text', async () => {
  const r = await dev.call('GET', '/api/betrieb/projekte/999999');
  assert.equal(r.status, 404);
  assert.equal(r.json.error, 'Projekt nicht gefunden.');
});

'use strict';
// Rentman-Ablösung, Phase 1: Abgleich der Anzahlen, Stichprobe, Testprotokoll, nächtlicher Lauf. Nur erfundene Daten.
process.env.PORTAL_ENTWICKLER = 'entwickler';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');
const { createFakeRentman, lagerDaten, kontakteDaten, ref } = require('./betrieb-fake-rentman');
const { runImport } = require('../modules/betrieb/import/run');
const { lager } = require('../modules/betrieb/import/lager');
const { kontakte } = require('../modules/betrieb/import/kontakte');
const { istFaellig } = require('../modules/betrieb/import/nachts');
const { abgleich, TESTPROTOKOLL_1 } = require('../modules/betrieb/abgleich');

let P, dev, buero, max, anon, fake;
const JETZT = () => new Date('2026-12-13T12:00:00Z');
const daten = () => {
  const d = { ...lagerDaten(), ...kontakteDaten() };
  // Zweiter Privatkontakt ohne jedes Projekt: wird nicht übernommen
  d['/contacts'].push({ id: 211, type: 'private', displayname: 'Gustav Ohne', name: '', firstname: 'Gustav', surname: 'Ohne', code: 'K211', folder: ref('folders', 33), country: 'de', email_1: '', phone_1: '', VAT_code: '' });
  return d;
};
const importieren = () => runImport({ db: P.db, get: fake.get, teile: [lager, kontakte], pause: 0, jetzt: JETZT });

test.before(async () => {
  P = await startPortal();
  P.addUser('entwickler', 'passwort-dev-1', 'admin', 'Entwickler Konto');
  P.addUser('buero', 'passwort-buero-1', 'admin', 'Buero Konto');
  P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  dev = P.client(); assert.equal((await dev.login('entwickler', 'passwort-dev-1')).status, 200);
  buero = P.client(); assert.equal((await buero.login('buero', 'passwort-buero-1')).status, 200);
  max = P.client(); assert.equal((await max.login('max', 'passwort-max-1')).status, 200);
  anon = P.client();
  P.app.locals.betriebImportPause = 0;
});
test.after(() => P.close());

async function assertInvisible(client, method, path, body) {
  const f = '/api/gibt-es-nicht-xyz';
  const r0 = await client.call(method, f, body);
  const r = await client.call(method, path, body);
  assert.equal(r.status, 404, `${method} ${path}`);
  assert.equal(r.text, r0.text.split(f).join(path), `${method} ${path} verrät sich`);
}

function withRentman(t, get) {
  const before = process.env.RENTMAN_API;
  process.env.RENTMAN_API = 'geheim-token-789';
  P.app.locals.betriebRentmanGet = get;
  t.after(() => { delete P.app.locals.betriebRentmanGet; if (before === undefined) delete process.env.RENTMAN_API; else process.env.RENTMAN_API = before; });
}

test('alle neuen Routen sind für alle anderen unsichtbar', async () => {
  for (const c of [anon, max, buero]) {
    await assertInvisible(c, 'GET', '/api/betrieb/abgleich');
    await assertInvisible(c, 'POST', '/api/betrieb/abgleich/stichprobe', {});
    await assertInvisible(c, 'GET', '/api/betrieb/testprotokoll/1');
    await assertInvisible(c, 'PUT', '/api/betrieb/testprotokoll/1', { key: 'anzahlen', erledigt: true });
  }
});

test('Abgleich ohne Lauf', async () => {
  const r = await dev.call('GET', '/api/betrieb/abgleich');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { lauf: null, listen: [] });
});

test('Abgleich nach einem Lauf ist erklärt', async () => {
  fake = createFakeRentman(daten());
  const lauf = await importieren();
  assert.equal(lauf.ergebnis, 'ok', lauf.fehler);
  const r = (await dev.call('GET', '/api/betrieb/abgleich')).json;
  assert.equal(r.lauf.id, lauf.id);
  assert.ok(r.lauf.beendetAm);
  assert.deepEqual(r.listen.map(l => l.liste), ['steuerklassen', 'ordner', 'artikel', 'set_inhalt', 'kontakte', 'ansprechpartner']);
  const k = r.listen.find(l => l.liste === 'kontakte');
  assert.deepEqual(k, { liste: 'kontakte', rentman: 12, app: 10, nichtUebernommen: { 'privat, ohne Projekt in 3 Jahren': 2 }, differenz: 0, erklaert: true });
  const a = r.listen.find(l => l.liste === 'ansprechpartner');
  assert.deepEqual([a.rentman, a.app, a.differenz, a.erklaert], [6, 3, 0, true]);
  assert.ok(r.listen.every(l => l.erklaert), JSON.stringify(r.listen));
  assert.ok(!JSON.stringify(r).includes('Müller'));
});

test('ungeklärte Differenz', async () => {
  P.db.prepare("UPDATE bt_artikel SET verschwunden_am = '2026-12-13' WHERE rentman_id = 101").run();
  try {
    const l = abgleich(P.db).listen.find(x => x.liste === 'artikel');
    assert.deepEqual([l.differenz, l.erklaert], [1, false]);
  } finally { P.db.prepare('UPDATE bt_artikel SET verschwunden_am = NULL WHERE rentman_id = 101').run(); }
});

test('Testdaten zählen im Abgleich nicht', async () => {
  const vorher = abgleich(P.db);
  const k = await dev.call('POST', '/api/betrieb/kontakte', { name: 'Testkunde Abgleich', art: 'privat', istKunde: true });
  const a = await dev.call('POST', '/api/betrieb/artikel', { name: 'Testartikel Abgleich', art: 'verbrauch' });
  assert.equal(k.status, 200);
  assert.equal(a.status, 200);
  assert.deepEqual(abgleich(P.db), vorher);
  await dev.call('DELETE', `/api/betrieb/kontakte/${k.json.id}`);
  await dev.call('DELETE', `/api/betrieb/artikel/${a.json.id}`);
});

test('Stichprobe ohne Rentman 503, während eines Imports 409', async (t) => {
  const before = process.env.RENTMAN_API;
  delete process.env.RENTMAN_API;
  const r = await dev.call('POST', '/api/betrieb/abgleich/stichprobe', {});
  if (before !== undefined) process.env.RENTMAN_API = before;
  assert.equal(r.status, 503);
  let release;
  const gate = new Promise(res => { release = res; });
  withRentman(t, async (...args) => { await gate; return fake.get(...args); });
  assert.equal((await dev.call('POST', '/api/betrieb/import', {})).status, 202);
  const busy = await dev.call('POST', '/api/betrieb/abgleich/stichprobe', {});
  assert.equal(busy.status, 409);
  release();
  for (let i = 0; i < 200 && (await dev.call('GET', '/api/betrieb/import')).json.laeuft; i++) await new Promise(res => setTimeout(res, 25));
});

test('Stichprobe findet einen geänderten Preis und einen in Rentman gelöschten Kontakt', async (t) => {
  const geaendert = createFakeRentman(daten());
  geaendert.data['/equipment'].find(e => e.id === 101).price = 13;
  geaendert.data['/contacts'] = geaendert.data['/contacts'].filter(c => c.id !== 200);
  withRentman(t, geaendert.get);
  const r = await dev.call('POST', '/api/betrieb/abgleich/stichprobe', {});
  assert.equal(r.status, 200, r.text);
  const art = r.json.find(l => l.liste === 'artikel');
  assert.equal(art.geprueft, 5);
  assert.deepEqual(art.unterschiede.map(u => [u.name, u.feld, u.app, u.rentman]), [['Glühwein', 'preis_cent', 1250, 1300]]);
  const kon = r.json.find(l => l.liste === 'kontakte');
  assert.equal(kon.geprueft, 10);
  assert.deepEqual(kon.unterschiede.map(u => [u.name, u.feld]), [['Beispiel GmbH', 'vorhanden']]);
  const per = r.json.find(l => l.liste === 'ansprechpartner');
  assert.deepEqual([per.geprueft, per.unterschiede.length], [3, 0]);
  assert.ok(geaendert.calls.length > 0);
  assert.ok(geaendert.calls.every(c => /^\/(contacts|contactpersons|equipment)\/\d+$/.test(c.path)), JSON.stringify(geaendert.calls.map(c => c.path)));
});

test('Stichprobe meldet Rentman-Ausfall mit eigenem Text', async (t) => {
  withRentman(t, async () => { throw Object.assign(new Error('geheim-token-789 kaputt'), { status: 500 }); });
  const r = await dev.call('POST', '/api/betrieb/abgleich/stichprobe', {});
  assert.equal(r.status, 502);
  assert.equal(r.json.error, 'Rentman antwortet gerade nicht. Bitte später erneut versuchen.');
  assert.ok(!r.text.includes('geheim'));
});

test('Testprotokoll speichern und zurücknehmen', async () => {
  let r = (await dev.call('GET', '/api/betrieb/testprotokoll/1')).json;
  assert.equal(r.punkte.length, 8);
  assert.deepEqual(r.punkte.map(p => p.key), TESTPROTOKOLL_1.map(p => p.key));
  assert.equal(r.punkte.find(p => p.key === 'zweiter_lauf').text, 'Zweiter Lauf ändert nichts');
  assert.ok(r.punkte.every(p => p.erledigtAm === null));
  assert.equal(r.vollstaendig, false);
  assert.equal((await dev.call('PUT', '/api/betrieb/testprotokoll/1', { key: 'gibt-es-nicht', erledigt: true })).status, 400);
  assert.equal((await dev.call('PUT', '/api/betrieb/testprotokoll/1', { key: 'anzahlen', erledigt: 'ja' })).status, 400);
  assert.equal((await dev.call('PUT', '/api/betrieb/testprotokoll/1', { key: 'anzahlen', erledigt: true })).status, 200);
  r = (await dev.call('GET', '/api/betrieb/testprotokoll/1')).json;
  assert.match(r.punkte.find(p => p.key === 'anzahlen').erledigtAm, /^\d{4}-\d{2}-\d{2}$/);
  for (const p of TESTPROTOKOLL_1) await dev.call('PUT', '/api/betrieb/testprotokoll/1', { key: p.key, erledigt: true });
  assert.equal((await dev.call('GET', '/api/betrieb/testprotokoll/1')).json.vollstaendig, true);
  await dev.call('PUT', '/api/betrieb/testprotokoll/1', { key: 'anzahlen', erledigt: false });
  r = (await dev.call('GET', '/api/betrieb/testprotokoll/1')).json;
  assert.equal(r.punkte.find(p => p.key === 'anzahlen').erledigtAm, null);
  assert.equal(r.vollstaendig, false);
});

test('istFaellig: nachts zwischen 3 und 6 Uhr Berliner Zeit, einmal je Nacht', () => {
  assert.equal(istFaellig(null, new Date('2026-12-14T02:10:00Z')), true);
  assert.equal(istFaellig('2026-12-13T02:05:00.000Z', new Date('2026-12-14T02:10:00Z')), true);
  assert.equal(istFaellig('2026-12-14T02:00:00.000Z', new Date('2026-12-14T02:10:00Z')), false);
  // Lauf von Hand kurz vor 3 Uhr zählt nicht als nächtlicher Lauf
  assert.equal(istFaellig('2026-12-14T01:30:00.000Z', new Date('2026-12-14T02:10:00Z')), true);
  assert.equal(istFaellig(null, new Date('2026-12-14T01:50:00Z')), false);
  assert.equal(istFaellig(null, new Date('2026-12-14T05:00:00Z')), false);
  assert.equal(istFaellig(null, new Date('2026-07-01T01:10:00Z')), true);
  assert.equal(istFaellig(null, new Date('2026-07-01T02:10:00Z')), true);
  assert.equal(istFaellig(null, new Date('2026-07-01T04:10:00Z')), false);
});

test('nachtsPruefen startet den Import nur, wenn er fällig ist', async (t) => {
  const { createImporter } = require('../modules/betrieb/import/importer');
  withRentman(t, fake.get);
  const importer = createImporter({ db: P.db, app: P.app, teile: [] });
  assert.equal(importer.nachtsPruefen(new Date('2030-01-10T12:00:00Z')), false);
  assert.equal(importer.nachtsPruefen(new Date('2030-01-10T02:10:00Z')), true);
  assert.equal(importer.nachtsPruefen(new Date('2030-01-10T02:20:00Z')), false, 'läuft schon');
  for (let i = 0; i < 200 && importer.zustand.laeuft; i++) await new Promise(res => setTimeout(res, 10));
});

test('Fehler beim nächtlichen Prüfen bringt den Server nicht zum Absturz', () => {
  const { createImporter } = require('../modules/betrieb/import/importer');
  const kaputt = { prepare() { throw new Error('Datenbank kaputt'); } };
  const importer = createImporter({ db: kaputt, app: P.app, teile: [] });
  const orig = console.error;
  const logs = [];
  console.error = (...a) => logs.push(a.join(' '));
  try { assert.equal(importer.nachtsTick(new Date('2030-01-10T02:10:00Z')), false); } finally { console.error = orig; }
  assert.deepEqual(logs, ['Nächtlicher Import: Prüfen fehlgeschlagen.']);
});

'use strict';
// Rentman-Ablösung, Phase 1: Import über die API (Hintergrundlauf, Sperre, Fehlertexte, unsichtbar für alle anderen).
process.env.PORTAL_ENTWICKLER = 'entwickler';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');
const { createFakeRentman, lagerDaten } = require('./betrieb-fake-rentman');

let P, dev, buero, max, anon;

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
  const fake = path.startsWith('/api/') ? '/api/gibt-es-nicht-xyz' : '/gibt-es-nicht-xyz/';
  const ref = await client.call(method, fake, body);
  const r = await client.call(method, path, body);
  assert.equal(r.status, 404, `${method} ${path}`);
  assert.equal(r.text, ref.text.split(fake).join(path), `${method} ${path} verrät sich`);
}

function withRentman(t, get) {
  const before = process.env.RENTMAN_API;
  process.env.RENTMAN_API = 'geheim-token-456';
  P.app.locals.betriebRentmanGet = get;
  t.after(() => { delete P.app.locals.betriebRentmanGet; if (before === undefined) delete process.env.RENTMAN_API; else process.env.RENTMAN_API = before; });
}

async function waitForImport() {
  for (let i = 0; i < 200; i++) {
    const r = await dev.call('GET', '/api/betrieb/import');
    if (!r.json.laeuft) return r;
    await new Promise(res => setTimeout(res, 25));
  }
  throw new Error('Import endet nicht');
}

test('Import ist für alle anderen unsichtbar', async () => {
  for (const c of [anon, max, buero]) {
    await assertInvisible(c, 'GET', '/api/betrieb/import');
    await assertInvisible(c, 'POST', '/api/betrieb/import', {});
  }
});

test('ohne RENTMAN_API 503', async () => {
  const before = process.env.RENTMAN_API;
  delete process.env.RENTMAN_API;
  const r = await dev.call('POST', '/api/betrieb/import', {});
  if (before !== undefined) process.env.RENTMAN_API = before;
  assert.equal(r.status, 503);
  assert.equal(r.json.error, 'Rentman ist nicht eingerichtet.');
});

test('Import läuft im Hintergrund, nur einmal gleichzeitig, und schreibt das Protokoll', async (t) => {
  const fake = createFakeRentman(lagerDaten());
  let release;
  const gate = new Promise(r => { release = r; });
  withRentman(t, async (...args) => { await gate; return fake.get(...args); });
  const first = await dev.call('POST', '/api/betrieb/import', {});
  assert.equal(first.status, 202);
  assert.deepEqual(first.json, { laeuft: true });
  const second = await dev.call('POST', '/api/betrieb/import', {});
  assert.equal(second.status, 409);
  assert.equal(second.json.error, 'Der Import läuft schon.');
  release();
  const done = await waitForImport();
  assert.equal(done.json.fehler, null);
  assert.equal(done.json.laeufe[0].ergebnis, 'ok');
  assert.equal(done.json.laeufe[0].zahlen.artikel.rentman, 5);
  assert.equal(P.db.prepare("SELECT COUNT(*) n FROM bt_artikel WHERE herkunft = 'rentman'").get().n, 5);
});

test('Fehlermeldung verrät nichts', async (t) => {
  withRentman(t, async () => { throw new Error('https://api.rentman.net geheim-token-456'); });
  assert.equal((await dev.call('POST', '/api/betrieb/import', {})).status, 202);
  const done = await waitForImport();
  assert.equal(done.json.fehler, 'Rentman antwortet gerade nicht. Bitte später erneut versuchen.');
  assert.equal(done.json.laeufe[0].ergebnis, 'fehler');
  assert.ok(!done.text.includes('rentman.net'));
  assert.ok(!done.text.includes('geheim-token-456'));
});

test('Alles neu lesen startet einen vollen Lauf', async (t) => {
  const { kontakteDaten, projekteDaten } = require('./betrieb-fake-rentman');
  const fake = createFakeRentman({ ...lagerDaten(), ...kontakteDaten(), ...projekteDaten() });
  withRentman(t, fake.get);
  assert.equal((await dev.call('POST', '/api/betrieb/import', {})).status, 202);
  assert.equal((await waitForImport()).json.laeufe[0].ergebnis, 'ok');
  assert.equal((await dev.call('POST', '/api/betrieb/import', {})).status, 202);
  let done = await waitForImport();
  assert.ok(done.json.laeufe[0].zahlen.projekt_material.uebersprungen > 0);
  assert.equal((await dev.call('POST', '/api/betrieb/import', { voll: true })).status, 202);
  done = await waitForImport();
  assert.equal(done.json.laeufe[0].ergebnis, 'ok');
  assert.equal(done.json.laeufe[0].zahlen.projekt_material.uebersprungen, 0);
});

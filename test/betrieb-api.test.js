'use strict';
// Rentman-Ablösung, Phase 0: Das Modul modules/betrieb ist für alle außer dem Entwickler-Admin unsichtbar
// (gleiche 404 wie eine Adresse, die es nicht gibt). Der Entwickler verwaltet Zugang und Testkonto. Nur Testpersonen.
process.env.PORTAL_ENTWICKLER = 'entwickler';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, dev, buero, testMa, max, anon, ids;

test.before(async () => {
  P = await startPortal();
  ids = {
    dev: P.addUser('entwickler', 'passwort-dev-1', 'admin', 'Entwickler Konto'),
    buero: P.addUser('buero', 'passwort-buero-1', 'admin', 'Buero Konto'),
    testMa: P.addUser('test-ma', 'passwort-test-1', 'employee', 'Test Person'),
    max: P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel'),
  };
  dev = P.client(); assert.equal((await dev.login('entwickler', 'passwort-dev-1')).status, 200);
  buero = P.client(); assert.equal((await buero.login('buero', 'passwort-buero-1')).status, 200);
  testMa = P.client(); assert.equal((await testMa.login('test-ma', 'passwort-test-1')).status, 200);
  max = P.client(); assert.equal((await max.login('max', 'passwort-max-1')).status, 200);
  anon = P.client();
});
test.after(() => P.close());

// Antwort muss genauso aussehen wie für eine Adresse, die es gar nicht gibt (nur der Pfad im Text unterscheidet sich).
async function assertInvisible(client, method, path, body) {
  const fake = path.startsWith('/api/') ? '/api/gibt-es-nicht-xyz' : '/gibt-es-nicht-xyz/';
  const ref = await client.call(method, fake, body);
  const r = await client.call(method, path, body);
  assert.equal(ref.status, 404);
  assert.equal(r.status, 404, `${method} ${path}`);
  assert.equal(r.text, ref.text.split(fake).join(path), `${method} ${path} verrät sich`);
}

test('ohne Entwickler-Stufe sieht niemand etwas', async () => {
  for (const c of [anon, max, testMa, buero]) {
    await assertInvisible(c, 'GET', '/betrieb/');
    await assertInvisible(c, 'GET', '/betrieb/index.html');
    await assertInvisible(c, 'GET', '/api/betrieb/status');
    await assertInvisible(c, 'GET', '/api/betrieb/users');
    await assertInvisible(c, 'PUT', `/api/betrieb/users/${ids.testMa}`, { access: true });
  }
});

test('Entwickler sieht Seite, Status und Konten', async () => {
  const page = await dev.call('GET', '/betrieb/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.deepEqual((await dev.call('GET', '/api/betrieb/status')).json, { modus: 'schatten' });
  const users = (await dev.call('GET', '/api/betrieb/users')).json;
  const tm = users.find(u => u.id === ids.testMa);
  assert.deepEqual(tm, { id: ids.testMa, name: 'Test Person', role: 'employee', access: false, test: false, developer: false });
  const me = users.find(u => u.id === ids.dev);
  assert.equal(me.developer, true);
  assert.equal(me.access, true);
  assert.deepEqual(users.map(u => u.name), [...users.map(u => u.name)].sort((a, b) => a.localeCompare(b, 'de')));
});

test('Zugang und Testkonto setzen und zurücknehmen', async () => {
  const { hasAccess } = require('../modules/betrieb/access');
  let r = await dev.call('PUT', `/api/betrieb/users/${ids.testMa}`, { access: true, test: true });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true });
  let tm = (await dev.call('GET', '/api/betrieb/users')).json.find(u => u.id === ids.testMa);
  assert.equal(tm.access, true);
  assert.equal(tm.test, true);
  assert.equal(hasAccess(P.db, ids.testMa), true);
  assert.equal(P.db.prepare('SELECT is_test FROM users WHERE id = ?').get(ids.testMa).is_test, 1);
  // Mit Zugang bleiben die Entwicklerseiten trotzdem verborgen
  await assertInvisible(testMa, 'GET', '/api/betrieb/status');

  r = await dev.call('PUT', `/api/betrieb/users/${ids.testMa}`, { access: false, test: false });
  assert.equal(r.status, 200);
  tm = (await dev.call('GET', '/api/betrieb/users')).json.find(u => u.id === ids.testMa);
  assert.equal(tm.access, false);
  assert.equal(tm.test, false);
  assert.equal(hasAccess(P.db, ids.testMa), false);
  // Wieder einschalten für die folgenden Tests (Probe-Nachricht)
  await dev.call('PUT', `/api/betrieb/users/${ids.testMa}`, { access: true, test: true });
});

test('Testkonto nur für Mitarbeiter, unbekannte Konten und falsche Werte', async () => {
  let r = await dev.call('PUT', `/api/betrieb/users/${ids.buero}`, { test: true });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'Nur Mitarbeiterkonten können Testkonto sein.');
  assert.equal(P.db.prepare('SELECT is_test FROM users WHERE id = ?').get(ids.buero).is_test, 0);
  r = await dev.call('PUT', '/api/betrieb/users/99999', { access: true });
  assert.equal(r.status, 404);
  r = await dev.call('PUT', `/api/betrieb/users/${ids.max}`, { access: 'ja' });
  assert.equal(r.status, 400);
  r = await dev.call('PUT', '/api/betrieb/users/abc', { access: true });
  assert.equal(r.status, 404);
  // Der Entwickler hat immer Zugang, auch wenn er ihn abschalten will
  r = await dev.call('PUT', `/api/betrieb/users/${ids.dev}`, { access: false });
  assert.equal(r.status, 200);
  assert.equal((await dev.call('GET', '/api/betrieb/users')).json.find(u => u.id === ids.dev).access, true);
});

test('/api/me meldet die Entwickler-Stufe', async () => {
  assert.equal((await dev.call('GET', '/api/me')).json.developer, true);
  assert.equal((await buero.call('GET', '/api/me')).json.developer, false);
  assert.equal((await max.call('GET', '/api/me')).json.developer, false);
});

test('Entwickler mit fälligem neuen Passwort kommt erst nach dem Wechsel auf die Seite', async () => {
  P.db.prepare('UPDATE users SET must_change_password = 1 WHERE id = ?').run(ids.dev);
  try {
    const r = await dev.call('GET', '/betrieb/');
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), '/neues-passwort.html');
    assert.equal((await dev.call('GET', '/api/betrieb/status')).status, 403);
  } finally {
    P.db.prepare('UPDATE users SET must_change_password = 0 WHERE id = ?').run(ids.dev);
  }
});

test('Probe-Nachricht geht nur an Konten mit Zugang, nie an echte Mitarbeiter', async (t) => {
  const calls = [];
  P.app.locals.betriebSendPush = async (userId, title, body, url) => { calls.push({ userId, title, body, url }); return { gesendet: 1, fehler: 0 }; };
  t.after(() => { delete P.app.locals.betriebSendPush; });
  await assertInvisible(buero, 'POST', '/api/betrieb/probe', {});
  await assertInvisible(testMa, 'POST', '/api/betrieb/probe', {});
  assert.equal(calls.length, 0);
  const r = await dev.call('POST', '/api/betrieb/probe', {});
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { empfaenger: 2, gesendet: 2, fehler: 0 });
  assert.deepEqual(calls.map(c => c.userId).sort(), [ids.dev, ids.testMa].sort());
  assert.ok(!calls.some(c => c.userId === ids.max || c.userId === ids.buero));
  assert.deepEqual({ title: calls[0].title, body: calls[0].body, url: calls[0].url },
    { title: 'Probe-Nachricht', body: 'Der Schattenbetrieb kann dir Nachrichten schicken.', url: '/' });
});

// ---- Bestandsaufnahme der Rentman-Daten ----
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitForBestand() {
  for (let i = 0; i < 100; i++) {
    const r = await dev.call('GET', '/api/betrieb/bestand');
    if (!r.json.laeuft) return r;
    await sleep(20);
  }
  throw new Error('Bestandsaufnahme wird nicht fertig');
}

test('Bestandsaufnahme: nur für den Entwickler, ohne Rentman-Zugang 503', async (t) => {
  const before = process.env.RENTMAN_API;
  delete process.env.RENTMAN_API;
  t.after(() => { if (before !== undefined) process.env.RENTMAN_API = before; });
  await assertInvisible(buero, 'GET', '/api/betrieb/bestand');
  await assertInvisible(buero, 'POST', '/api/betrieb/bestand', {});
  const empty = await dev.call('GET', '/api/betrieb/bestand');
  assert.deepEqual(empty.json, { laeuft: false, stand: null, bericht: null, text: '', fehler: null });
  const r = await dev.call('POST', '/api/betrieb/bestand', {});
  assert.equal(r.status, 503);
  assert.equal(r.json.error, 'Rentman ist nicht eingerichtet.');
});

test('Bestandsaufnahme: läuft nur einmal gleichzeitig, Bericht ohne Namen und ohne Token', async (t) => {
  const before = process.env.RENTMAN_API;
  process.env.RENTMAN_API = 'geheimer-test-token-123';
  let release;
  const gate = new Promise(r => { release = r; });
  const { ENDPOINTS } = require('../modules/betrieb/bestand');
  P.app.locals.betriebRentmanGet = async (path, params) => {
    await gate;
    return { data: path === '/contacts' && params.offset === 0 ? [{ id: 1, displayname: 'Erika Beispiel', type: 'company' }] : [] };
  };
  t.after(() => { delete P.app.locals.betriebRentmanGet; if (before === undefined) delete process.env.RENTMAN_API; else process.env.RENTMAN_API = before; });

  const first = await dev.call('POST', '/api/betrieb/bestand', {});
  assert.equal(first.status, 202);
  assert.deepEqual(first.json, { laeuft: true });
  const second = await dev.call('POST', '/api/betrieb/bestand', {});
  assert.equal(second.status, 409);
  const during = await dev.call('GET', '/api/betrieb/bestand');
  assert.equal(during.json.laeuft, true);
  assert.equal(during.json.stand, '/contacts');
  release();
  const done = await waitForBestand();
  assert.equal(done.json.fehler, null);
  assert.equal(done.json.bericht.endpoints.length, ENDPOINTS.length);
  assert.equal(done.json.bericht.endpoints.find(e => e.path === '/contacts').count, 1);
  assert.match(done.json.text, /\/contacts: 1 Datensätze/);
  assert.ok(!done.text.includes('geheimer-test-token-123'));
  assert.ok(!done.text.includes('Erika'));
  // Der Bericht überlebt einen Neustart: er steht in der Datenbank
  assert.ok(P.db.prepare("SELECT value FROM bt_meta WHERE key = 'bestand'").get());
});

test('Bestandsaufnahme: lehnt Rentman den Zugang ab, steht das als Fehler da und der alte Bericht bleibt', async (t) => {
  const before = process.env.RENTMAN_API;
  process.env.RENTMAN_API = 'geheimer-test-token-123';
  P.app.locals.betriebRentmanGet = async () => { throw Object.assign(new Error('Rentman antwortet mit Fehler 401'), { status: 401 }); };
  t.after(() => { delete P.app.locals.betriebRentmanGet; if (before === undefined) delete process.env.RENTMAN_API; else process.env.RENTMAN_API = before; });
  assert.equal((await dev.call('POST', '/api/betrieb/bestand', {})).status, 202);
  const done = await waitForBestand();
  assert.equal(done.json.fehler, 'Rentman hat den Zugang abgelehnt.');
  assert.equal(done.json.bericht.endpoints.find(e => e.path === '/contacts').count, 1);
  // Danach lässt sie sich erneut starten
  P.app.locals.betriebRentmanGet = async () => ({ data: [] });
  assert.equal((await dev.call('POST', '/api/betrieb/bestand', {})).status, 202);
  const again = await waitForBestand();
  assert.equal(again.json.fehler, null);
  assert.equal(again.json.bericht.endpoints.find(e => e.path === '/contacts').count, 0);
});

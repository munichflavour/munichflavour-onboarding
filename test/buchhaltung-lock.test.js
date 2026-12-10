// Passwortschutz für die Buchhaltung (wie beim Catering-Kalkulator): Admins müssen die App pro Sitzung entsperren.
// Mitarbeiter-Scan, Admin-Scan und der Auslagen-Zähler auf der Admin-Startseite bleiben ohne Passwort erreichbar.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const seen = [];
const target = http.createServer((req, res) => { seen.push(req.url); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); });
let P, admin, emp;

test.before(async () => {
  await new Promise(r => target.listen(0, '127.0.0.1', r));
  process.env.BUCHHALTUNG_URL = `http://127.0.0.1:${target.address().port}`;
  process.env.BUCHHALTUNG_TOKEN = 'test-token-0123456789';
  process.env.BUCHHALTUNG_PASSWORT = 'richtiges-test-passwort';
  const { startPortal } = require('./portal-helpers');
  P = await startPortal();
  P.addUser('chef', 'geheim-passwort-1', 'admin');
  P.addUser('mit', 'geheim-passwort-2', 'employee');
  admin = P.client(); emp = P.client();
  await admin.login('chef', 'geheim-passwort-1');
  await emp.login('mit', 'geheim-passwort-2');
});
test.after(async () => { delete process.env.BUCHHALTUNG_PASSWORT; target.close(); await P.close(); });

test('gesperrt: Seiten zeigen die Passwortabfrage, API 423, die App sieht nichts', async () => {
  seen.length = 0;
  for (const p of ['/buchhaltung/', '/buchhaltung/index.html']) {
    const r = await admin.call('GET', p, undefined, { headers: { accept: 'text/html,application/xhtml+xml' } });
    assert.equal(r.status, 200, p);
    assert.match(r.text, /Passwort erforderlich/);
    assert.match(r.text, /\/api\/buchhaltung\/unlock/);
    assert.equal(r.headers.get('cache-control'), 'no-store');
  }
  const ohneHtml = await admin.call('GET', '/buchhaltung/');   // kein Seitenaufruf (z. B. Service Worker): 423 statt Sperrseite
  assert.equal(ohneHtml.status, 423);
  const api = await admin.call('GET', '/buchhaltung/api/documents');
  assert.equal(api.status, 423);
  assert.equal(api.json.locked, true);
  assert.deepEqual(seen, []);
});

test('ohne Passwort erreichbar: Scan (Admin und Mitarbeiter) und Auslagen-Zähler', async () => {
  seen.length = 0;
  assert.equal((await admin.call('GET', '/buchhaltung/scan')).status, 200);
  assert.equal((await admin.call('GET', '/buchhaltung/api/auslagen/count')).status, 200);
  assert.equal((await emp.call('GET', '/buchhaltung/scan')).status, 200);
  assert.deepEqual(seen, ['/scan', '/api/auslagen/count', '/scan']);
});

test('Finanzen ohne Passwort: Seite, App-Dateien, Finanz-API und Beleg-Ansicht; die Buchhaltung bleibt zu', async () => {
  seen.length = 0;
  const html = { headers: { accept: 'text/html' } };
  const offen = [
    ['GET', '/buchhaltung/finanzen'], ['GET', '/buchhaltung/finanzen/'], ['GET', '/buchhaltung/app.js'], ['GET', '/buchhaltung/finance-view.js'],
    ['GET', '/buchhaltung/icon-192.png'], ['GET', '/buchhaltung/auth/me'], ['GET', '/buchhaltung/api/settings'], ['GET', '/buchhaltung/api/finanzen'],
    ['POST', '/buchhaltung/api/finanzen/settings'], ['POST', '/buchhaltung/api/finanzen/reason-category'],
    ['GET', '/buchhaltung/api/documents/12/file'], ['POST', '/buchhaltung/api/documents/12/category'],
    ['POST', '/buchhaltung/api/documents/12/finance-exclude'],
  ];
  for (const [m, p] of offen) {
    const r = await admin.call(m, p, m === 'POST' ? {} : undefined, html);
    assert.equal(r.status, 200, `${m} ${p}`);
  }
  assert.equal(seen.length, offen.length);
  const zu = [
    ['GET', '/buchhaltung/'], ['GET', '/buchhaltung/index.html'], ['GET', '/buchhaltung/api/documents'], ['GET', '/buchhaltung/api/months'],
    ['GET', '/buchhaltung/api/backup'], ['POST', '/buchhaltung/api/settings'], ['GET', '/buchhaltung/api/documents/12'],
    ['POST', '/buchhaltung/api/documents/12/approve'], ['GET', '/buchhaltung/api/finanzen/../documents'],
  ];
  seen.length = 0;
  for (const [m, p] of zu) {
    const r = await admin.call(m, p, m === 'POST' ? {} : undefined, html);
    assert.ok(r.status === 423 || /Passwort erforderlich/.test(r.text), `${m} ${p} -> ${r.status}`);
  }
  assert.deepEqual(seen, []);
});

test('Entsperren: falsches Passwort 401, Mitarbeiter 403, richtiges öffnet die App für die Sitzung', async () => {
  assert.equal((await admin.call('POST', '/api/buchhaltung/unlock', { password: 'falsch' })).status, 401);
  assert.equal((await emp.call('POST', '/api/buchhaltung/unlock', { password: 'richtiges-test-passwort' })).status, 403);
  const ok = await admin.call('POST', '/api/buchhaltung/unlock', { password: 'richtiges-test-passwort' });
  assert.equal(ok.status, 200);
  seen.length = 0;
  assert.equal((await admin.call('GET', '/buchhaltung/api/documents')).status, 200);
  assert.deepEqual(seen, ['/api/documents']);
  // neue Sitzung ist wieder gesperrt
  const admin2 = P.client();
  await admin2.login('chef', 'geheim-passwort-1');
  assert.equal((await admin2.call('GET', '/buchhaltung/api/documents')).status, 423);
});

test('nach 5 Fehlversuchen Pause (429), auch mit richtigem Passwort', async () => {
  const c = P.client();
  await c.login('chef', 'geheim-passwort-1');
  for (let i = 0; i < 5; i++) assert.equal((await c.call('POST', '/api/buchhaltung/unlock', { password: `falsch-${i}` })).status, 401);
  const r = await c.call('POST', '/api/buchhaltung/unlock', { password: 'richtiges-test-passwort' });
  assert.equal(r.status, 429);
  assert.match(r.json.error, /Fehlversuche/);
});

test('ohne Variable BUCHHALTUNG_PASSWORT keine Sperre', async () => {
  const saved = process.env.BUCHHALTUNG_PASSWORT;
  delete process.env.BUCHHALTUNG_PASSWORT;
  try {
    const c = P.client();
    await c.login('chef', 'geheim-passwort-1');
    assert.equal((await c.call('GET', '/buchhaltung/api/documents')).status, 200);
    assert.deepEqual((await c.call('GET', '/api/buchhaltung/lock-status')).json, { protected: false, unlocked: true });
  } finally { process.env.BUCHHALTUNG_PASSWORT = saved; }
});

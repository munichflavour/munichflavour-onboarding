// T6: Solange ein neues Passwort fällig ist, kommt ein Mitarbeiter auch mit Freigabe nicht in die Programme:
// Seiten leiten zur Seite "Neues Passwort", APIs (auch über die Proxys) antworten 403, die Ziele sehen nichts.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startPortal } = require('./portal-helpers');

let P, karten, buchhaltung, paul, paulId;
const stub = () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (!req.url.startsWith('/internal')) seen.push(`${req.method} ${req.url}`);
      res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}');
    });
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ seen, server, url: `http://127.0.0.1:${server.address().port}` })));
};

test.before(async () => {
  karten = await stub(); buchhaltung = await stub();
  process.env.KARTEN_URL = karten.url;
  process.env.BUCHHALTUNG_URL = buchhaltung.url;
  process.env.BUCHHALTUNG_TOKEN = 'test-buchhaltung-token-0123456789abcdef';
  P = await startPortal();
  paulId = P.addUser('test.paul', 'pw-paul-start1');
  for (const prog of ['karten', 'catering']) P.db.prepare('INSERT INTO user_programs (user_id, program) VALUES (?, ?)').run(paulId, prog);
  P.db.prepare('UPDATE users SET must_change_password = 1 WHERE id = ?').run(paulId);
  paul = P.client();
  assert.equal((await paul.login('test.paul', 'pw-paul-start1')).json.mustChangePassword, true);
});
test.after(async () => {
  for (const k of ['KARTEN_URL', 'BUCHHALTUNG_URL', 'BUCHHALTUNG_TOKEN']) delete process.env[k];
  for (const s of [karten, buchhaltung]) { s.server.closeAllConnections(); s.server.close(); }
  await P.close();
});

const NEUES_PASSWORT = '/neues-passwort.html';

test('Programmseiten leiten zur Seite Neues Passwort', async () => {
  for (const p of ['/catering/', '/karten/', '/buchhaltung/scan', '/anfragen/']) {
    const r = await paul.call('GET', p);
    assert.equal(r.status, 302, p);
    assert.equal(r.headers.get('location'), NEUES_PASSWORT, p);
  }
});

test('Programm-APIs und Proxys antworten 403, die Ziele sehen nichts', async () => {
  const calls = [
    ['GET', '/karten/api/stand'],
    ['POST', '/karten/api/entwurf', { karte: 'bar' }],
    ['GET', '/buchhaltung/api/scanner/status'],
    ['POST', '/buchhaltung/api/scanner/upload', { test: 1 }],
    ['GET', '/api/catering/status'],
  ];
  for (const [m, p, body] of calls) {
    const r = await paul.call(m, p, body);
    assert.equal(r.status, 403, `${m} ${p}`);
    assert.equal(r.json && r.json.mustChangePassword, true, `${m} ${p}`);
  }
  assert.deepEqual(karten.seen, []);
  assert.deepEqual(buchhaltung.seen, []);
});

test('nach dem Passwortwechsel kommen dieselben Anfragen bei den Zielen an', async () => {
  assert.equal((await paul.call('PUT', '/api/me/password', { current: 'pw-paul-start1', password: 'PaulNeu-12345' })).status, 200);
  assert.equal((await paul.call('GET', '/karten/api/stand')).status, 200);
  assert.equal((await paul.call('GET', '/buchhaltung/api/scanner/status')).status, 200);
  assert.deepEqual(karten.seen, ['GET /api/stand']);
  assert.deepEqual(buchhaltung.seen, ['GET /api/scanner/status']);
});

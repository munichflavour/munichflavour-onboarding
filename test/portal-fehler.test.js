// S7: Ungültige Anmeldedaten und unerwartete Fehler zeigen nie Programmpfade, sondern eine kurze JSON-Meldung.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P;
test.before(async () => { P = await startPortal(); P.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef'); });
test.after(() => P.close());

const noTrace = r => {
  assert.match(r.headers.get('content-type'), /application\/json/);
  assert.ok(!/\bat \S+ \(|server\.js|node_modules/.test(r.text), 'keine Programmpfade: ' + r.text.slice(0, 200));
};

test('Anmeldedaten, die kein Text sind, ergeben 400 ohne Programmpfade', async () => {
  for (const body of [{ username: { a: 1 }, password: 'x' }, { username: 'chef', password: ['x'] }, { username: 5, password: 6 }]) {
    const r = await P.client().call('POST', '/api/login', body);
    assert.equal(r.status, 400, JSON.stringify(body));
    noTrace(r);
  }
});

test('kaputtes JSON: 400 mit kurzer Meldung', async () => {
  const bad = await fetch(P.base + '/api/login', { method: 'POST', headers: { origin: P.base, 'content-type': 'application/json' }, body: '{"username":' });
  const text = await bad.text();
  assert.equal(bad.status, 400);
  noTrace({ headers: bad.headers, text });
});

test('unerwarteter Fehler: 500 mit kurzer JSON-Meldung', async () => {
  const admin = P.client();
  await admin.login('chef', 'geheim-passwort-1');
  // Mehr Dateien als erlaubt: multer bricht mit einem Fehler ab
  const fd = new FormData();
  fd.append('title', 'Test');
  for (let i = 0; i < 11; i++) fd.append('files', new Blob(['x']), `d${i}.txt`);
  const r = await admin.call('POST', '/api/admin/announcements', fd);
  assert.equal(r.status, 500);
  noTrace(r);
  assert.ok(r.json && r.json.error);
});

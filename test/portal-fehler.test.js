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
  // Fehlende Tabelle: die Datenbankabfrage wirft einen Fehler, den keine Route erwartet
  P.db.exec('ALTER TABLE settings RENAME TO settings_weg');
  const realErr = console.error;
  console.error = () => {};
  let r;
  try { r = await admin.call('GET', '/api/admin/settings'); }
  finally { console.error = realErr; P.db.exec('ALTER TABLE settings_weg RENAME TO settings'); }
  assert.equal(r.status, 500);
  noTrace(r);
  assert.ok(r.json && r.json.error);
});

// M1: Upload-Grenzen von multer sind kein interner Fehler: verständliche Meldung, 413 bzw. 400, kein Fehler-Log.
test('Datei über 50 MB: 413 mit Meldung; zu viele Anhänge: 400 mit Meldung', async () => {
  const admin = P.client(); await admin.login('chef', 'geheim-passwort-1');
  const logs = [];
  const realErr = console.error;
  console.error = (...a) => logs.push(a.join(' '));
  try {
    const gross = new FormData();
    gross.append('files', new Blob([Buffer.alloc(50 * 1024 * 1024 + 1)], { type: 'application/pdf' }), 'gross.pdf');
    gross.append('title', 'Test');
    const r1 = await admin.call('POST', '/api/admin/documents', gross);
    assert.equal(r1.status, 413, r1.text);
    assert.equal(r1.json.error, 'Die Datei ist zu groß (höchstens 50 MB).');

    const viele = new FormData();
    viele.append('title', 'Info'); viele.append('body', 'Text');
    for (let i = 0; i < 11; i++) viele.append('files', new Blob(['x'], { type: 'text/plain' }), `d${i}.txt`);
    const r2 = await admin.call('POST', '/api/admin/announcements', viele);
    assert.equal(r2.status, 400, r2.text);
    assert.match(r2.json.error, /Zu viele Dateien/);
  } finally { console.error = realErr; }
  assert.deepEqual(logs, []);
});

// Passwortschutz der Anfragen: dasselbe Passwort wie Buchhaltung und Finanzen (BUCHHALTUNG_PASSWORT), ein Entsperren
// gilt für alle. Offen bleiben der Zähler der Admin-Startseite und der Eingang vom Website-Formular.
const test = require('node:test');
const assert = require('node:assert/strict');

let P, admin;
test.before(async () => {
  process.env.BUCHHALTUNG_PASSWORT = 'richtiges-test-passwort';
  const { startPortal } = require('./portal-helpers');
  P = await startPortal();
  P.addUser('chef', 'geheim-passwort-1', 'admin');
  admin = P.client();
  await admin.login('chef', 'geheim-passwort-1');
  P.db.prepare("INSERT INTO anfragen (quelle, eingang_at, felder, status) VALUES ('hand', ?, '[]', 'neu')").run(new Date().toISOString());
});
test.after(async () => { delete process.env.BUCHHALTUNG_PASSWORT; await P.close(); });

test('gesperrt: Seite zeigt die Passwortabfrage, API 423, Zähler bleibt offen', async () => {
  for (const p of ['/anfragen/', '/anfragen/index.html']) {
    const r = await admin.call('GET', p, undefined, { headers: { accept: 'text/html' } });
    assert.equal(r.status, 200, p);
    assert.match(r.text, /Passwort erforderlich/);
    assert.match(r.text, /Anfragen/);
    assert.equal(r.headers.get('cache-control'), 'no-store');
  }
  for (const [m, p] of [['GET', '/api/anfragen'], ['GET', '/api/anfragen/1'], ['POST', '/api/anfragen/1/ablehnen'],
    ['POST', '/api/anfragen/1/loeschen'], ['POST', '/api/anfragen', { felder: [] }]]) {
    const r = await admin.call(m, p, m === 'POST' ? {} : undefined);
    assert.equal(r.status, 423, `${m} ${p}`);
    assert.equal(r.json.locked, true);
  }
  const count = await admin.call('GET', '/api/anfragen/count');
  assert.equal(count.status, 200);
  assert.equal(count.json.neu, 1);
});

test('ein Entsperren öffnet Anfragen und Buchhaltung', async () => {
  const c = P.client();
  await c.login('chef', 'geheim-passwort-1');
  assert.equal((await c.call('POST', '/api/buchhaltung/unlock', { password: 'richtiges-test-passwort' })).status, 200);
  const page = await c.call('GET', '/anfragen/', undefined, { headers: { accept: 'text/html' } });
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.text, /Passwort erforderlich/);
  const list = await c.call('GET', '/api/anfragen');
  assert.equal(list.status, 200);
  assert.equal(list.json.anfragen.length, 1);
  assert.equal((await c.call('GET', '/api/buchhaltung/lock-status')).json.unlocked, true);
});

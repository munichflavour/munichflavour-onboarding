// Q8: Überstunden: leere oder unsinnige Stundenwerte und Bemerkungen, die kein Text sind, ergeben 400 statt 0 oder Absturz.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, admin, empId;
test.before(async () => {
  P = await startPortal();
  P.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  empId = P.addUser('test.eins', 'pw-eins-12345', 'employee', 'Testperson Eins');
  admin = P.client(); await admin.login('chef', 'geheim-passwort-1');
});
test.after(() => P.close());

// Ohne Antwort nach 3 Sekunden gilt die Anfrage als abgestürzt (vorher blieb sie bei einer Zahl als Bemerkung hängen).
const put = body => Promise.race([admin.call('PUT', `/api/admin/employees/${empId}/overtime`, body),
  new Promise((_, reject) => setTimeout(() => reject(new Error('keine Antwort, Server abgestürzt')), 3000).unref())]);
const stand = () => P.db.prepare('SELECT hours FROM overtime_balances WHERE user_id = ?').get(empId);

test('leere, fehlende oder unsinnige Stunden: 400, nichts gespeichert', async () => {
  for (const hours of ['', '  ', null, undefined, 'abc', true, [], {}]) {
    assert.equal((await put({ hours, note: '' })).status, 400, JSON.stringify(hours));
  }
  assert.equal(stand(), undefined);
});

test('Bemerkung, die kein Text ist: 400 statt Absturz', async () => {
  for (const note of [5, { a: 1 }, ['x'], true]) {
    assert.equal((await put({ hours: 2, note })).status, 400, JSON.stringify(note));
  }
  assert.equal(stand(), undefined);
});

test('gültige Werte: Zahl oder Zahl als Text, Bemerkung leer oder fehlend', async () => {
  assert.equal((await put({ hours: 2.5, note: 'Testnotiz' })).status, 200);
  assert.equal(stand().hours, 2.5);
  assert.equal((await put({ hours: '-1.25' })).status, 200);
  assert.equal(stand().hours, -1.25);
  assert.equal((await put({ hours: 0, note: null })).status, 200);
  assert.equal(stand().hours, 0);
});

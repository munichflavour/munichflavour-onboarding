// Push-Mitteilung „Neue Auslage“: das Portal fragt die Buchhaltung intern ab und meldet neue Auslagen den Admins.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const Database = require('better-sqlite3');
const { createAuslagenPoller } = require('../modules/buchhaltung/auslagenPush');

async function fakeBuchhaltung(handler) {
  const calls = [];
  const server = http.createServer((req, res) => {
    calls.push({ url: req.url, token: req.headers['x-buchhaltung-token'], user: req.headers['x-buchhaltung-user'] });
    const { status = 200, body } = handler(req);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise(r => server.listen(0, r));
  return { url: `http://127.0.0.1:${server.address().port}`, calls, close: () => new Promise(r => server.close(r)) };
}
function setup(fake) {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  const sent = [];
  const poller = createAuslagenPoller({ db, url: fake.url, token: 'geheim', send: async (t, b, u) => sent.push([t, b, u]) });
  return { db, sent, poller };
}

test('Erster Lauf merkt sich nur die Stelle, danach eine Mitteilung pro neuer Auslage', async () => {
  let answer = { items: [], next: 7 };
  const fake = await fakeBuchhaltung(() => ({ body: answer }));
  const { sent, poller } = setup(fake);
  try {
    await poller.poll();
    assert.deepEqual(sent, []);
    assert.equal(fake.calls[0].url, '/internal/auslagen-neu');
    assert.equal(fake.calls[0].token, 'geheim');
    assert.equal(fake.calls[0].user, 'portal-system');

    answer = { items: [
      { id: 8, person: 'Erika Mustermann', amountCents: 1250, supplier: 'Markt Beispiel' },
      { id: 9, person: 'Max Beispiel', amountCents: null, supplier: null },
    ], next: 9 };
    await poller.poll();
    assert.equal(fake.calls[1].url, '/internal/auslagen-neu?after=7');
    assert.deepEqual(sent, [
      ['Neue Auslage', 'Erika Mustermann hat 12,50 EUR privat ausgelegt (Markt Beispiel). Bitte zurücküberweisen.', '/buchhaltung/#auslagen'],
      ['Neue Auslage', 'Max Beispiel hat einen privat bezahlten Beleg hochgeladen. Bitte zurücküberweisen.', '/buchhaltung/#auslagen'],
    ]);
    answer = { items: [], next: 9 };
    await poller.poll();
    assert.equal(fake.calls[2].url, '/internal/auslagen-neu?after=9');
    assert.equal(sent.length, 2);
  } finally { await fake.close(); }
});

test('Viele auf einmal: eine Sammelmitteilung', async () => {
  const items = [1, 2, 3, 4].map(id => ({ id, person: 'Erika Mustermann', amountCents: 100, supplier: null }));
  const fake = await fakeBuchhaltung(() => ({ body: { items, next: 4 } }));
  const { db, sent, poller } = setup(fake);
  db.prepare("INSERT INTO settings VALUES ('buchhaltung_auslagen_seen', '0')").run();
  try {
    await poller.poll();
    assert.deepEqual(sent, [['Neue Auslagen', '4 neue privat bezahlte Belege. Bitte zurücküberweisen.', '/buchhaltung/#auslagen']]);
  } finally { await fake.close(); }
});

test('Fehler der Buchhaltung: nichts gesendet, Stelle bleibt', async () => {
  const fake = await fakeBuchhaltung(() => ({ status: 503, body: { error: 'x' } }));
  const { db, sent, poller } = setup(fake);
  db.prepare("INSERT INTO settings VALUES ('buchhaltung_auslagen_seen', '5')").run();
  try {
    await poller.poll();
    assert.deepEqual(sent, []);
    assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'buchhaltung_auslagen_seen'").get().value, '5');
  } finally { await fake.close(); }
  // Nicht eingerichtet: kein Aufruf, kein Fehler
  const db2 = new Database(':memory:');
  db2.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  await createAuslagenPoller({ db: db2, url: '', token: '', send: async () => { throw new Error('nein'); } }).poll();
});

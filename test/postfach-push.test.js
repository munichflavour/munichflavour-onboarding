// Push-Mitteilung „Postfach-Abruf gestört“: das Portal fragt die Buchhaltung intern ab und meldet eine Störung
// einmal je Beginn an die Admins. Nur erfundene Daten.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const Database = require('better-sqlite3');
const { createPostfachPoller } = require('../modules/buchhaltung/postfachPush');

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
function setup(fake, send) {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  const sent = [];
  const poller = createPostfachPoller({ db, url: fake.url, token: 'geheim', send: send || (async (t, b, u) => { sent.push([t, b, u]); }) });
  return { db, sent, poller };
}
const MELDUNG = ['Postfach-Abruf gestört', 'Rechnungsmails kommen gerade nicht in der Buchhaltung an. Bitte nachsehen.', '/buchhaltung/#postfach'];
const STOERUNG = { gestoert: true, brokenSince: '2026-12-17T08:00:00.000Z', grund: 'AADSTS7000222: geheimer Microsoft-Text' };

test('Gestört mit neuem Beginn: genau eine Mitteilung, gleicher Beginn: keine weitere', async () => {
  let answer = STOERUNG;
  const fake = await fakeBuchhaltung(() => ({ body: answer }));
  const { db, sent, poller } = setup(fake);
  try {
    await poller.poll();
    assert.deepEqual(sent, [MELDUNG]);
    assert.equal(fake.calls[0].url, '/internal/postfach');
    assert.equal(fake.calls[0].token, 'geheim');
    assert.equal(fake.calls[0].user, 'portal-system');
    assert.ok(!JSON.stringify(sent).includes('AADSTS'), 'der Grund steht nie in der Mitteilung');
    assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'buchhaltung_postfach_gemeldet'").get().value, STOERUNG.brokenSince);
    await poller.poll();
    assert.equal(sent.length, 1);
    answer = { gestoert: true, brokenSince: '2026-12-18T10:00:00.000Z', grund: null };
    await poller.poll();
    assert.equal(sent.length, 2);
  } finally { await fake.close(); }
});

test('Nicht gestört: keine Mitteilung', async () => {
  const fake = await fakeBuchhaltung(() => ({ body: { gestoert: false, brokenSince: '2026-12-17T08:00:00.000Z', grund: null } }));
  const { sent, poller } = setup(fake);
  try {
    await poller.poll();
    assert.deepEqual(sent, []);
  } finally { await fake.close(); }
});

test('Versand scheitert an allen Geräten: der nächste Lauf sendet erneut; ohne Admin-Gerät gilt es als gemeldet', async () => {
  const fake = await fakeBuchhaltung(() => ({ body: STOERUNG }));
  let result = { gesendet: 0, fehler: 2 };
  let calls = 0;
  const { poller } = setup(fake, async () => { calls++; return result; });
  try {
    await poller.poll();
    await poller.poll();
    assert.equal(calls, 2);
    result = { gesendet: 1, fehler: 1 };
    await poller.poll();
    assert.equal(calls, 3);
    await poller.poll();
    assert.equal(calls, 3);
  } finally { await fake.close(); }
  const fake2 = await fakeBuchhaltung(() => ({ body: STOERUNG }));
  let n = 0;
  const s2 = setup(fake2, async () => { n++; return { gesendet: 0, fehler: 0 }; });
  try {
    await s2.poller.poll();
    await s2.poller.poll();
    assert.equal(n, 1);
  } finally { await fake2.close(); }
});

test('Antwort 500: nichts gesendet, eine Logzeile beim Wechsel, eine beim Zurückkehren', async () => {
  let status = 500;
  const fake = await fakeBuchhaltung(() => ({ status, body: status === 200 ? { gestoert: false, brokenSince: null, grund: null } : { error: 'x' } }));
  const { sent, poller } = setup(fake);
  const logged = [];
  const orig = console.error;
  console.error = (...a) => logged.push(a.join(' '));
  try {
    await poller.poll();
    await poller.poll();
    assert.deepEqual(sent, []);
    assert.equal(logged.length, 1);
    assert.match(logged[0], /Postfach-Abfrage fehlgeschlagen/);
    status = 200;
    await poller.poll();
    assert.equal(logged.length, 2);
    assert.match(logged[1], /klappt wieder/);
  } finally { console.error = orig; await fake.close(); }
});

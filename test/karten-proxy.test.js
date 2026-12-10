// T5: Weiterleitung zum Kartengenerator. Das Portal setzt sein eigenes Token (ein mitgeschicktes wird
// überschrieben), entfernt Cookie, Origin und Referer, reicht JSON vollständig weiter und meldet 503,
// wenn der Dienst nicht erreichbar ist. Ziel ist ein Stub-Server, der jede Anfrage protokolliert.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startPortal } = require('./portal-helpers');

const TOKEN = 'test-karten-token-0123456789abcdef';
let P, target, admin;
const seen = [];
test.before(async () => {
  target = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise(r => target.listen(0, '127.0.0.1', r));
  process.env.KARTEN_URL = `http://127.0.0.1:${target.address().port}`;
  process.env.KARTEN_TOKEN = TOKEN;
  P = await startPortal();
  P.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  admin = P.client(); await admin.login('chef', 'geheim-passwort-1');
});
test.after(async () => {
  delete process.env.KARTEN_URL; delete process.env.KARTEN_TOKEN;
  target.closeAllConnections(); target.close(); await P.close();
});

test('Token gesetzt und fremdes überschrieben, Cookie/Origin/Referer entfernt, JSON kommt vollständig an', async () => {
  const body = { karte: 'bar', items: [{ name: 'Testgetränk äöü', preis: 1 }] };
  const r = await admin.call('POST', '/karten/api/entwurf?x=1', body,
    { headers: { 'x-karten-token': 'vom-browser-untergeschoben', referer: P.base + '/karten/' } });
  assert.equal(r.status, 200, r.text);
  const got = seen.at(-1);
  assert.equal(got.method, 'POST');
  assert.equal(got.url, '/api/entwurf?x=1');
  assert.equal(got.headers['x-karten-token'], TOKEN);
  for (const h of ['cookie', 'origin', 'referer']) assert.equal(got.headers[h], undefined, h);
  assert.deepEqual(JSON.parse(got.body), body);
  assert.equal(Number(got.headers['content-length']), Buffer.byteLength(got.body));
});

test('GET bekommt ebenfalls das Token, ohne Cookie', async () => {
  assert.equal((await admin.call('GET', '/karten/api/stand', undefined, { headers: { 'x-karten-token': 'falsch' } })).status, 200);
  const got = seen.at(-1);
  assert.equal(got.url, '/api/stand');
  assert.equal(got.headers['x-karten-token'], TOKEN);
  assert.equal(got.headers.cookie, undefined);
});

test('Ziel nicht erreichbar: 503 mit Hinweis statt Hänger', async () => {
  target.closeAllConnections();
  await new Promise(r => target.close(r));
  const err = console.error; console.error = () => {};
  try {
    const r = await admin.call('POST', '/karten/api/entwurf', { karte: 'bar' });
    assert.equal(r.status, 503);
    assert.match(r.json.fehler, /nicht erreichbar/);
    assert.equal((await admin.call('GET', '/karten/api/stand')).status, 503);
  } finally { console.error = err; }
});

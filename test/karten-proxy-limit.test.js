// S10: Der Proxy zum Kartengenerator lässt höchstens 10 MB durch, auch bei Inhaltstypen, die das Portal nicht selbst
// liest (sie werden durchgereicht). Ziel ist ein Stub-Server, der zählt, was ankommt.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startPortal } = require('./portal-helpers');

const MB = 1024 * 1024;
let P, target, cookie, received = [];
test.before(async () => {
  target = http.createServer((req, res) => {
    let bytes = 0;
    req.on('data', c => { bytes += c.length; });
    req.on('end', () => { received.push(bytes); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ bytes })); });
    req.on('error', () => {});
    req.on('aborted', () => received.push(-bytes));
  });
  await new Promise(r => target.listen(0, '127.0.0.1', r));
  process.env.KARTEN_URL = `http://127.0.0.1:${target.address().port}`;
  P = await startPortal();
  P.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  const c = P.client(); await c.login('chef', 'geheim-passwort-1');
  cookie = c.cookie;
});
test.after(async () => { delete process.env.KARTEN_URL; target.closeAllConnections(); target.close(); await P.close(); });

// Rohe Anfrage: mit Content-Length oder gestreamt (chunked), Body aus Blöcken zu 1 MB
function send({ size, chunked }) {
  return new Promise((resolve) => {
    const u = new URL(P.base);
    const headers = { cookie, origin: P.base, 'content-type': 'application/octet-stream' };
    if (!chunked) headers['content-length'] = String(size);
    const req = http.request({ host: u.hostname, port: u.port, method: 'POST', path: '/karten/api/hochladen', headers }, res => {
      let text = ''; res.on('data', c => { text += c; }); res.on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.on('error', err => resolve({ error: err.code }));
    let sent = 0;
    const block = Buffer.alloc(MB, 1);
    const write = () => {
      while (sent < size) {
        const n = Math.min(MB, size - sent);
        sent += n;
        if (!req.write(n === MB ? block : block.subarray(0, n))) return req.once('drain', write);
      }
      req.end();
    };
    write();
  });
}

test('kleiner Upload mit fremdem Inhaltstyp kommt vollständig an', async () => {
  received = [];
  const r = await send({ size: 2 * MB });
  assert.equal(r.status, 200);
  assert.deepEqual(received, [2 * MB]);
});

test('über 10 MB mit Content-Length: 413, das Ziel sieht nichts', async () => {
  received = [];
  const r = await send({ size: 11 * MB });
  assert.equal(r.status, 413);
  assert.deepEqual(received, []);
});

test('über 10 MB gestreamt ohne Content-Length: Abbruch nach höchstens 10 MB', async () => {
  received = [];
  const r = await send({ size: 30 * MB, chunked: true });
  assert.ok(r.error || r.status === 413, JSON.stringify(r));
  await new Promise(res => setTimeout(res, 100));
  assert.ok(received.every(b => Math.abs(b) <= 10 * MB), 'am Ziel angekommen: ' + received.join(', '));
});

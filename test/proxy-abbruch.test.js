// Q14: Weiterleitungen zu Kartengenerator und Buchhaltung loggen, warum sie scheitern (nur den Fehlercode),
// und brechen eine Antwort ab, wenn das Ziel mitten im Download wegbricht, statt den Download hängen zu lassen.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const Database = require('better-sqlite3');
const { startPortal } = require('./portal-helpers');
const createBuchhaltungProxy = require('../modules/buchhaltung/proxy');

// Ziel: /halb schickt Kopfzeilen und einen Teil der Datei und bricht dann ab, /tot schließt sofort ohne Antwort.
function startTarget() {
  const server = http.createServer((req, res) => {
    req.resume();
    if (req.url.endsWith('/halb')) {
      res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': '100000' });
      res.write(Buffer.alloc(1000, 1));
      return setTimeout(() => req.socket.destroy(), 30);
    }
    if (req.url.endsWith('/tot')) return req.socket.destroy();
    res.end('ok');
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}

// Rohe Anfrage; Ergebnis: Status und ob die Antwort abgebrochen wurde. Ohne Abbruch nach 3 Sekunden: hängt.
function get(port, path, headers = {}) {
  return new Promise(resolve => {
    const timer = setTimeout(() => { req.destroy(); resolve({ haengt: true }); }, 3000);
    const req = http.get({ host: '127.0.0.1', port, path, headers }, res => {
      res.on('data', () => {});
      res.on('end', () => { clearTimeout(timer); resolve({ status: res.statusCode, abgebrochen: false }); });
      res.on('aborted', () => { clearTimeout(timer); resolve({ status: res.statusCode, abgebrochen: true }); });
      res.on('error', () => { clearTimeout(timer); resolve({ status: res.statusCode, abgebrochen: true }); });
    });
    req.on('error', () => { clearTimeout(timer); resolve({ abgebrochen: true }); });
  });
}

async function withLogs(fn) {
  const logs = [];
  const real = console.error;
  console.error = (...a) => logs.push(a.join(' '));
  try { return { result: await fn(), logs }; } finally { console.error = real; }
}

let target, P, cookie;
test.before(async () => {
  target = await startTarget();
  process.env.KARTEN_URL = `http://127.0.0.1:${target.address().port}`;
  P = await startPortal();
  P.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  const c = P.client(); await c.login('chef', 'geheim-passwort-1');
  cookie = c.cookie;
});
test.after(async () => { delete process.env.KARTEN_URL; target.closeAllConnections(); target.close(); await P.close(); });

test('Kartengenerator bricht mitten im Download ab: Antwort wird abgebrochen, Logzeile mit Fehlercode', async () => {
  const port = new URL(P.base).port;
  const { result, logs } = await withLogs(() => get(port, '/karten/api/pdf/halb', { cookie }));
  assert.equal(result.haengt, undefined, 'Download hängt');
  assert.equal(result.abgebrochen, true);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /Kartengenerator/);
  assert.match(logs[0], /ECONNRESET|ERR_STREAM_PREMATURE_CLOSE|aborted/i);
});

test('Kartengenerator antwortet nicht: 503 und Logzeile mit Fehlercode', async () => {
  const port = new URL(P.base).port;
  const { result, logs } = await withLogs(() => get(port, '/karten/api/tot', { cookie }));
  assert.equal(result.status, 503);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /ECONNRESET/);
});

async function buchhaltung(url) {
  const db = new Database(':memory:');
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, full_name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'employee')");
  db.prepare("INSERT INTO users VALUES (1, 'admin', 'Test Admin', 'admin')").run();
  const app = express();
  app.use((req, res, next) => { req.session = { userId: 1, role: 'admin' }; next(); });
  app.use('/buchhaltung', createBuchhaltungProxy({ db, url, token: 'test-token-0123456789abcdef-0123456789' }));
  const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  return { port: server.address().port, close: () => new Promise(r => { server.closeAllConnections(); server.close(r); }) };
}

test('Buchhaltung: Abbruch mitten in der Antwort und nicht erreichbar stehen im Log, nur mit Fehlercode', async () => {
  const b = await buchhaltung(`http://127.0.0.1:${target.address().port}`);
  try {
    let { result, logs } = await withLogs(() => get(b.port, '/buchhaltung/api/halb'));
    assert.equal(result.haengt, undefined, 'Antwort hängt');
    assert.equal(result.abgebrochen, true);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /Buchhaltung/);
    ({ result, logs } = await withLogs(() => get(b.port, '/buchhaltung/api/tot')));
    assert.equal(result.status, 503);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /ECONNRESET/);
    assert.doesNotMatch(logs.join(' '), /test-token|127\.0\.0\.1/);
  } finally { await b.close(); }
});

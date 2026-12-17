// Tests für die Anbindung der Buchhaltungs-App unter /buchhaltung (modules/buchhaltung/proxy.js).
// Aufbau wie in den übrigen Tests: minimaler Portal-Ersatz, Sitzung aus der Kopfzeile x-test-user (Benutzer-ID),
// dazu ein Fake-Zielserver auf einem lokalen Port, der jede ankommende Anfrage protokolliert.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const Database = require('better-sqlite3');
const createBuchhaltungProxy = require('../modules/buchhaltung/proxy');

const TOKEN = 'test-token-0123456789abcdef-0123456789';
const ROOT = path.join(__dirname, '..');

function startTarget() {
  const seen = [];
  let resolveFirstData;
  const firstData = new Promise(r => { resolveFirstData = r; });
  const server = http.createServer((req, res) => {
    const hash = crypto.createHash('sha256');
    let bytes = 0;
    req.on('data', chunk => { if (bytes === 0) resolveFirstData(); bytes += chunk.length; hash.update(chunk); });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, bytes, sha: hash.digest('hex') });
      if (req.url.startsWith('/slow')) return;                       // antwortet nie (Zeitlimit-Test)
      res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'connect.sid=fremd; Path=/' });
      res.end(JSON.stringify({ ok: true, url: req.url }));
    });
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () =>
    r({ seen, firstData, url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } })));
}

// Benutzer wie in der Portal-Tabelle users (Benutzername, Anzeigename, Rolle)
const USERS = [
  [1, 'admin', 'Chef Admin', 'admin'],
  [2, 'max.muster', 'Max Müster & Söhne', 'employee'],
  [3, 'Anna', 'Anna Beispiel', 'employee'],
  [4, 'ADMIN', 'Doppelgänger', 'employee'],                         // kollidiert kleingeschrieben mit "admin"
  [5, 'jürgen', 'Jürgen', 'employee'],                               // für die Buchhaltung ungültiger Benutzername
  [6, 'Max Straßer', 'Max Straßer', 'employee'],                     // Leerzeichen und ß
  [7, 'kim.ok-u8', 'Kim Echt', 'employee'],                         // heißt zufällig wie der Ersatzname von 8
  [8, 'kim ok', 'Kim Ersatz', 'employee'],
  [9, '***', 'Nur Zeichen', 'employee'],                            // nichts Verwertbares im Namen
];

async function setup(options = {}) {
  const target = await startTarget();
  const db = new Database(':memory:');
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, full_name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'employee')");
  const ins = db.prepare('INSERT INTO users (id, username, full_name, role) VALUES (?, ?, ?, ?)');
  USERS.forEach(u => ins.run(...u));
  const app = express();
  app.use((req, res, next) => {                                      // Sitzung wie im Portal: userId und role
    const id = Number(req.get('x-test-user'));
    const u = USERS.find(x => x[0] === id);
    req.session = id ? { userId: id, role: u ? u[3] : 'employee' } : {};
    next();
  });
  app.use('/buchhaltung', createBuchhaltungProxy({
    db: options.wrapDb ? options.wrapDb(db) : db,
    url: 'url' in options ? options.url : target.url,
    token: 'token' in options ? options.token : TOKEN,
    timeoutMs: options.timeoutMs,
    ...(options.adminMayUse ? { adminMayUse: options.adminMayUse } : {}),
  }));
  app.use(express.json());
  app.get('/api/ping', (req, res) => res.json({ ok: true }));       // Rest des Portals
  const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const port = server.address().port;
  // Rohe Anfrage (kein fetch), damit Pfadtricks wie ".." und "//" unverändert beim Portal ankommen.
  const request = ({ method = 'GET', path: p, user, headers = {}, body }) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p,
      headers: { ...(user ? { 'x-test-user': String(user) } : {}), ...headers } }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null; try { json = JSON.parse(text); } catch { /* keine JSON-Antwort */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (typeof body === 'function') body(req);
    else req.end(body);
  });
  const sameOrigin = { origin: `http://127.0.0.1:${port}` };
  return { db, target, request, port, sameOrigin,
    close: () => { server.closeAllConnections(); server.close(); target.close(); db.close(); } };
}

test('ohne Sitzung: Seiten leiten zum Login, API 401, Ziel sieht nichts', async () => {
  const t = await setup();
  try {
    const page = await t.request({ path: '/buchhaltung/scan' });
    assert.equal(page.status, 302);
    assert.equal(page.headers.location, '/login.html');
    assert.equal((await t.request({ method: 'POST', path: '/buchhaltung/api/scanner/upload', headers: t.sameOrigin })).status, 401);
    assert.equal((await t.request({ path: '/buchhaltung/auth/me' })).status, 401);
    assert.equal((await t.request({ path: '/buchhaltung/scan', user: 99 })).status, 302);   // Benutzer gelöscht
    assert.equal(t.target.seen.length, 0);
  } finally { t.close(); }
});

test('Admin erreicht das Ziel mit Token, Benutzername und URL-codiertem Namen', async () => {
  const t = await setup();
  try {
    const r = await t.request({ path: '/buchhaltung/api/documents?monat=2026-11', user: 1 });
    assert.equal(r.status, 200);
    assert.equal(t.target.seen.length, 1);
    const s = t.target.seen[0];
    assert.equal(s.url, '/api/documents?monat=2026-11');
    assert.equal(s.headers['x-buchhaltung-token'], TOKEN);
    assert.equal(s.headers['x-buchhaltung-user'], 'admin');
    assert.equal(s.headers['x-buchhaltung-name'], 'Chef%20Admin');
    assert.equal(s.headers.host, new URL(t.target.url).host);
    assert.equal(r.headers['set-cookie'], undefined, 'Cookies der App dürfen das Portal-Cookie nicht überschreiben');
    assert.equal((await t.request({ path: '/buchhaltung/', user: 1 })).status, 200);
    assert.equal((await t.request({ path: '/buchhaltung/app.js', user: 1 })).status, 200);
    const exact = await t.request({ path: '/buchhaltung', user: 1 });
    assert.equal(exact.status, 302);
    assert.equal(exact.headers.location, '/buchhaltung/');
  } finally { t.close(); }
});

test('Kopfzeilen vom Browser: x-buchhaltung-* überschrieben/entfernt, Cookie/Origin/Referer/Authorization entfernt', async () => {
  const t = await setup();
  try {
    const fremd = { 'x-buchhaltung-user': 'admin', 'x-buchhaltung-role': 'admin', 'x-buchhaltung-token': 'gefaelscht',
      'x-buchhaltung-name': 'Boss', 'x-buchhaltung-sonstwas': '1', cookie: 'connect.sid=geheim', referer: `http://127.0.0.1:${t.port}/employee.html`,
      authorization: 'Bearer geheim', ...t.sameOrigin };
    assert.equal((await t.request({ method: 'POST', path: '/buchhaltung/api/scanner/upload', user: 2, headers: fremd, body: 'x' })).status, 200);
    assert.equal((await t.request({ path: '/buchhaltung/api/documents', user: 1, headers: fremd })).status, 200);
    const [emp, adm] = t.target.seen;
    assert.equal(emp.headers['x-buchhaltung-user'], 'max.muster');
    assert.equal(emp.headers['x-buchhaltung-name'], 'Max%20M%C3%BCster%20%26%20S%C3%B6hne');
    assert.equal(adm.headers['x-buchhaltung-user'], 'admin');
    assert.equal(adm.headers['x-buchhaltung-name'], 'Chef%20Admin');
    assert.equal(emp.headers['x-buchhaltung-role'], 'scanner', 'Rolle vom Portal, nicht vom Browser');
    assert.equal(adm.headers['x-buchhaltung-role'], 'admin');
    for (const s of [emp, adm]) {
      assert.equal(s.headers['x-buchhaltung-token'], TOKEN);
      for (const h of ['x-buchhaltung-sonstwas', 'cookie', 'origin', 'referer', 'authorization']) {
        assert.equal(s.headers[h], undefined, h);
      }
    }
  } finally { t.close(); }
});

test('Benutzername: kleingeschrieben; ungültig oder nicht eindeutig -> Ersatzname mit Konto-Nummer', async () => {
  const t = await setup();
  try {
    const user = async id => {
      const r = await t.request({ path: '/buchhaltung/scan', user: id });
      assert.equal(r.status, 200, `Konto ${id}`);
      return t.target.seen.at(-1).headers['x-buchhaltung-user'];
    };
    assert.equal(await user(3), 'anna');                              // gültige Namen bleiben wie bisher
    assert.equal(await user(2), 'max.muster');
    assert.equal(await user(4), 'admin-u4');                          // Namensvetter von "admin" bekommt eigenen Namen
    assert.equal(await user(5), 'juergen-u5');
    assert.equal(await user(6), 'max.strasser-u6');
    assert.equal(await user(9), 'konto-u9');
    assert.equal(await user(5), 'juergen-u5');                        // stabil bei jedem Aufruf
    for (const id of [4, 5, 6, 9]) assert.match(await user(id), /^[a-z0-9._-]{1,64}$/);
  } finally { t.close(); }
});

test('Benutzername: Ersatzname, den schon ein anderes Konto trägt -> 403 ohne Weiterleitung', async () => {
  const t = await setup();
  try {
    const r = await t.request({ path: '/buchhaltung/scan', user: 8 });
    assert.equal(r.status, 403);
    assert.equal(t.target.seen.length, 0);
    assert.equal((await t.request({ path: '/buchhaltung/scan', user: 7 })).status, 200);
    assert.equal(t.target.seen[0].headers['x-buchhaltung-user'], 'kim.ok-u8');
  } finally { t.close(); }
});

test('Benutzername: sehr langer ungültiger Name wird auf 64 Zeichen gekürzt', async () => {
  const lang = 'ä'.repeat(80);
  const t = await setup({ wrapDb: db => { db.prepare('INSERT INTO users (id, username, full_name, role) VALUES (?, ?, ?, ?)').run(12, lang, 'Lang', 'employee'); return db; } });
  try {
    USERS.push([12, lang, 'Lang', 'employee']);
    assert.equal((await t.request({ path: '/buchhaltung/scan', user: 12 })).status, 200);
    const key = t.target.seen.at(-1).headers['x-buchhaltung-user'];
    assert.match(key, /^[a-z0-9._-]{1,64}$/);
    assert.ok(key.endsWith('-u12'));
  } finally { USERS.pop(); t.close(); }
});

test('Mitarbeiter: Scan-Seite und Scanner-API erlaubt', async () => {
  const t = await setup();
  try {
    for (const p of ['/scan', '/scan.js', '/style.css', '/amount.js', '/theme.js', '/auth/me', '/api/scanner/uploads', '/api/scanner/jobs/42']) {
      assert.equal((await t.request({ path: '/buchhaltung' + p, user: 2 })).status, 200, p);
    }
    assert.equal((await t.request({ method: 'HEAD', path: '/buchhaltung/scan', user: 2 })).status, 200);
    assert.equal((await t.request({ method: 'POST', path: '/buchhaltung/api/scanner/upload', user: 2, headers: t.sameOrigin, body: 'x' })).status, 200);
    // Doppelte Schrägstriche werden aufgelöst und der geprüfte Pfad wird weitergeleitet
    assert.equal((await t.request({ path: '/buchhaltung/api//scanner/uploads', user: 2 })).status, 200);
    assert.equal(t.target.seen.at(-1).url, '/api/scanner/uploads');
  } finally { t.close(); }
});

test('Mitarbeiter: alles andere 403, auch mit Pfadtricks; das Ziel sieht diese Anfragen nie', async () => {
  const t = await setup();
  try {
    const verboten = ['/app.js', '/index.html', '/api/documents', '/api/backup', '/auth/login', '/auth/callback', '/health',
      '/api/scanner', '/api/scanner/../documents', '/api/scanner/%2e%2e/documents', '/api/scanner/%2E%2E/documents',
      '/api/scanner/%2e%2e%2fdocuments', '/api/scanner%2f..%2f..%2fapi%2fbackup', '/api/scanner/./../../api/backup',
      '//api/documents', '//api//documents', '/scan/../app.js', '/scan.js/..%2fapp.js', '/SCAN', '/Scan.js', '/API/scanner/upload',
      '/Api/Scanner/jobs/1', '/scan/', '/scan?x=/api/scanner/', '/style.css/../api/backup'];
    for (const p of verboten) {
      const r = await t.request({ path: '/buchhaltung' + p, user: 2 });
      assert.ok(r.status === 403 || (p === '/scan?x=/api/scanner/' && r.status === 200), `${p}: ${r.status}`);
    }
    // "/scan?x=..." ist erlaubt (Abfrage zählt nicht zum Pfad); alle übrigen erreichten das Ziel nicht
    assert.deepEqual(t.target.seen.map(s => s.url), ['/scan?x=/api/scanner/']);
    // Nur GET/HEAD für die Seiten, nicht POST/DELETE
    for (const m of ['POST', 'PUT', 'DELETE']) {
      assert.equal((await t.request({ method: m, path: '/buchhaltung/scan', user: 2, headers: t.sameOrigin })).status, 403, m);
      assert.equal((await t.request({ method: m, path: '/buchhaltung/auth/me', user: 2, headers: t.sameOrigin })).status, 403, m);
    }
    assert.equal((await t.request({ method: 'POST', path: '/buchhaltung/api/documents', user: 2, headers: t.sameOrigin })).status, 403);
    assert.equal(t.target.seen.length, 1);
    const kaputt = await t.request({ path: '/buchhaltung/api/scanner/%E0%A4%A', user: 2 });
    assert.ok(kaputt.status === 400 || kaputt.status === 403);
    assert.equal(t.target.seen.length, 1);
  } finally { t.close(); }
});

test('Admin: Pfade werden aufgelöst weitergeleitet', async () => {
  const t = await setup();
  try {
    assert.equal((await t.request({ path: '/buchhaltung/api/scanner/%2e%2e/documents?a=1', user: 1 })).status, 200);
    assert.equal((await t.request({ path: '/buchhaltung//api//backup', user: 1 })).status, 200);
    assert.deepEqual(t.target.seen.map(s => s.url), ['/api/documents?a=1', '/api/backup']);
  } finally { t.close(); }
});

test('Unsichere Methoden nur mit passendem Origin oder Sec-Fetch-Site: same-origin', async () => {
  const t = await setup();
  try {
    const up = headers => t.request({ method: 'POST', path: '/buchhaltung/api/scanner/upload', user: 2, headers, body: 'x' });
    assert.equal((await up({ origin: 'http://boese.example' })).status, 403);
    assert.equal((await up({ origin: 'null' })).status, 403);
    assert.equal((await up({})).status, 403);
    assert.equal((await up({ 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await up({ referer: 'http://boese.example/x' })).status, 403);
    assert.equal((await up({ 'sec-fetch-site': 'same-origin' })).status, 200);
    assert.equal((await up(t.sameOrigin)).status, 200);
    // Hinter dem TLS-Proxy von Railway: Host ist intern, X-Forwarded-Host/-Proto tragen die öffentliche Adresse
    const hinterProxy = { host: 'portal-intern:8080', 'x-forwarded-host': 'portal.example.de', 'x-forwarded-proto': 'https' };
    assert.equal((await up({ ...hinterProxy, origin: 'https://portal.example.de' })).status, 200);
    assert.equal((await up({ ...hinterProxy, origin: 'http://portal.example.de' })).status, 403);
    assert.equal((await up({ ...hinterProxy, origin: 'https://boese.example' })).status, 403);
    assert.equal((await up({ host: 'portal.example.de', origin: 'https://portal.example.de' })).status, 200);
    for (const m of ['PUT', 'PATCH', 'DELETE']) {
      assert.equal((await t.request({ method: m, path: '/buchhaltung/api/documents/1', user: 1, headers: { origin: 'http://boese.example' } })).status, 403, m);
    }
    assert.equal(t.target.seen.length, 4);
  } finally { t.close(); }
});

test('Upload von 20 MB wird gestreamt und kommt vollständig an', async () => {
  const t = await setup();
  try {
    const data = crypto.randomBytes(20 * 1024 * 1024);
    const sha = crypto.createHash('sha256').update(data).digest('hex');
    const r = await t.request({ method: 'POST', path: '/buchhaltung/api/scanner/upload', user: 2,
      headers: { ...t.sameOrigin, 'content-type': 'multipart/form-data; boundary=xyz', 'content-length': String(data.length) },
      body: async req => {
        req.write(data.subarray(0, 1024 * 1024));
        await t.target.firstData;                                   // Ziel erhält Daten, bevor der Rest gesendet ist
        req.end(data.subarray(1024 * 1024));
      } });
    assert.equal(r.status, 200);
    const s = t.target.seen.at(-1);
    assert.equal(s.bytes, data.length);
    assert.equal(s.sha, sha);
    assert.equal(s.headers['content-type'], 'multipart/form-data; boundary=xyz');
  } finally { t.close(); }
});

test('fehlende Konfiguration -> 503 mit Hinweis, Rest des Portals läuft', async () => {
  for (const opts of [{ url: '' }, { token: '' }, { url: '', token: '' }]) {
    const t = await setup(opts);
    try {
      const r = await t.request({ path: '/buchhaltung/', user: 1 });
      assert.equal(r.status, 503);
      assert.match(r.text, /nicht eingerichtet/);
      assert.equal((await t.request({ path: '/buchhaltung/scan' })).status, 302);   // Anmeldung zuerst
      assert.equal((await t.request({ path: '/api/ping' })).status, 200);
      assert.equal(t.target.seen.length, 0);
    } finally { t.close(); }
  }
});

test('Ziel nicht erreichbar -> 503, Zeitlimit -> 504', async () => {
  const t = await setup({ url: 'http://127.0.0.1:1' });
  try {
    const r = await t.request({ path: '/buchhaltung/scan', user: 2 });
    assert.equal(r.status, 503);
    assert.match(r.text, /nicht erreichbar/);
  } finally { t.close(); }
  const t2 = await setup({ timeoutMs: 200 });
  try {
    assert.equal((await t2.request({ path: '/buchhaltung/slow', user: 1 })).status, 504);
  } finally { t2.close(); }
});

test('server.js: Proxy vor Body-Parsern und CSRF-Prüfung eingebunden', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const mount = src.indexOf("app.use('/buchhaltung'");
  assert.ok(mount > 0, 'app.use(\'/buchhaltung\', ...) fehlt');
  assert.match(src, /require\('\.\/modules\/buchhaltung\/proxy'\)/);
  for (const later of ['app.use(express.json', 'app.use(express.urlencoded', 'app.use(express.static', 'app.use(csrfProtection)']) {
    assert.ok(mount < src.indexOf(later), `/buchhaltung muss vor ${later} stehen`);
  }
});

test('Programmkarten, Mitarbeiter-Eintrag und Service Worker', () => {
  const admin = fs.readFileSync(path.join(ROOT, 'public/js/admin.js'), 'utf8');
  const programs = admin.slice(admin.indexOf('const PROGRAMS'), admin.indexOf('];', admin.indexOf('const PROGRAMS')));
  assert.match(programs, /title: 'Buchhaltung'[^}]*href: '\/buchhaltung\/'/);
  // Der Scanner steht beim Admin als Schnellaktion, nicht zusätzlich als Programm-Kachel
  assert.doesNotMatch(programs, /Belege hochladen/);
  // Finanzen ist ein eigenes Programm (dieselbe App, eigener Eingang), direkt hinter der Buchhaltung
  assert.match(programs, /title: 'Finanzen'[^}]*href: '\/buchhaltung\/finanzen'/);
  assert.ok(programs.indexOf("title: 'Finanzen'") > programs.indexOf("title: 'Buchhaltung'"));
  // Schnellaktion „Belege scannen“ ersetzt „Dokument hochladen“ (das bleibt im Reiter Dokumente)
  const quick = admin.slice(admin.indexOf('const QUICK_ACTIONS'), admin.indexOf('];', admin.indexOf('const QUICK_ACTIONS')));
  assert.match(quick, /title: 'Belege scannen'[^}]*\/buchhaltung\/scan/);
  assert.doesNotMatch(quick, /Dokument hochladen/);
  // Offener Punkt „Auslagen offen“ fragt die Buchhaltung und führt zur Liste
  assert.match(admin, /fetch\('\/buchhaltung\/api\/auslagen\/count'/);
  assert.match(admin, /'Auslagen'\} offen`[\s\S]*\/buchhaltung\/#auslagen/);
  const emp = fs.readFileSync(path.join(ROOT, 'public/employee.html'), 'utf8');
  // Genau eine Kachel „Belege scannen“; dort wählt man Kamera oder Datei
  assert.strictEqual((emp.match(/href="\/buchhaltung\/scan[^"]*"/g) || []).length, 1);
  assert.match(emp, /href="\/buchhaltung\/scan"/);
  assert.match(emp, /Belege scannen/);
  assert.doesNotMatch(emp, /Belege hochladen/);
  const sw = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
  assert.match(sw, /url\.pathname\.startsWith\('\/buchhaltung'\)\) return;/);
  assert.doesNotMatch(sw, /'mf-portal-static-v1'/);
  // Anfragen: immer live, Cache-Version erhöht
  assert.match(sw, /url\.pathname\.startsWith\('\/anfragen'\) \|\| url\.pathname\.startsWith\('\/api\/anfragen'\)\) return;/);
  assert.ok(Number((sw.match(/STATIC_CACHE = 'mf-portal-static-v(\d+)'/) || [])[1]) >= 25);
});

test('M4: Mitarbeiter auf /buchhaltung/ werden (GET/HEAD) zur Scan-Seite umgeleitet, das Ziel sieht nichts', async () => {
  const t = await setup();
  try {
    for (const method of ['GET', 'HEAD']) {
      const r = await t.request({ method, path: '/buchhaltung/', user: 2 });
      assert.equal(r.status, 302, method);
      assert.equal(r.headers.location, '/buchhaltung/scan', method);
    }
    const q = await t.request({ path: '/buchhaltung/?x=1', user: 2 });
    assert.equal(q.status, 302);
    assert.equal(q.headers.location, '/buchhaltung/scan');
    // Andere Methoden auf der Wurzel und alle übrigen gesperrten Pfade bleiben 403
    assert.equal((await t.request({ method: 'POST', path: '/buchhaltung/', user: 2, headers: t.sameOrigin })).status, 403);
    assert.equal((await t.request({ path: '/buchhaltung/index.html', user: 2 })).status, 403);
    assert.equal(t.target.seen.length, 0);
    // Admins erreichen die Wurzel wie bisher
    assert.equal((await t.request({ path: '/buchhaltung/', user: 1 })).status, 200);
    assert.equal(t.target.seen.at(-1).url, '/');
  } finally { t.close(); }
});

test('M5: Anzeigename mit einzelnem Surrogat -> kein 500, Benutzername als Name', async () => {
  // SQLite speichert ein einzelnes Surrogat als U+FFFD; damit der Fall trotzdem geprüft wird, liefert die
  // Benutzerabfrage hier den Namen unverändert aus JavaScript.
  const wrapDb = db => ({
    prepare(sql) {
      const st = db.prepare(sql);
      if (!/full_name/.test(sql)) return st;
      return { get: (...a) => { const u = st.get(...a); return u && u.username === 'max.muster' ? { ...u, full_name: 'Max \uD800 Kaputt' } : u; } };
    },
  });
  const t = await setup({ wrapDb });
  try {
    const r = await t.request({ path: '/buchhaltung/scan', user: 2 });
    assert.equal(r.status, 200);
    const h = t.target.seen.at(-1).headers;
    assert.equal(h['x-buchhaltung-user'], 'max.muster');
    assert.equal(h['x-buchhaltung-name'], 'max.muster');
  } finally { t.close(); }
});

test('/internal ist nur für den Portal-Server: Proxy sperrt es für alle, auch Admins und Pfadtricks', async () => {
  const t = await setup();
  try {
    for (const p of ['/buchhaltung/internal/auslagen-neu', '/buchhaltung/internal', '/buchhaltung/x/../internal/auslagen-neu',
      '/buchhaltung//internal/auslagen-neu', '/buchhaltung/%69nternal/auslagen-neu']) {
      assert.equal((await t.request({ path: p, user: 1 })).status, 404, p);
      assert.equal((await t.request({ path: p, user: 2 })).status, 404, p);
    }
    assert.equal(t.target.seen.length, 0);
  } finally { t.close(); }
});

test('/internal in jeder Schreibweise gesperrt, Benutzer portal-system kommt nie durch (S8)', async () => {
  const t = await setup();
  try {
    for (const p of ['/buchhaltung/INTERNAL/auslagen-neu', '/buchhaltung/Internal', '/buchhaltung/%49nternal/auslagen-neu']) {
      assert.equal((await t.request({ path: p, user: 1 })).status, 404, p);
    }
    const ins = t.db.prepare("INSERT INTO users (id, username, full_name, role) VALUES (?, ?, 'System', 'admin')");
    ins.run(20, 'portal-system');
    ins.run(21, 'Portal-System');
    for (const id of [20, 21]) {
      assert.equal((await t.request({ path: '/buchhaltung/api/scanner/upload', method: 'POST', user: id, headers: t.sameOrigin })).status, 403);
      assert.equal((await t.request({ path: '/buchhaltung/auth/me', user: id })).status, 403);
    }
    assert.equal(t.target.seen.length, 0);
  } finally { t.close(); }
});

// Programm-Freigaben für Admins: Buchhaltung und Finanzen sind dieselbe App, werden aber getrennt freigegeben.
const nur = (...programs) => ({ adminMayUse: (id, p) => programs.includes(p) });
const get = (t, p, extra = {}) => t.request({ path: '/buchhaltung' + p, user: 1, ...extra });

test('Admin nur mit Buchhaltung: Finanzen-Seite und Finanzen-Schnittstellen sind zu, alles andere offen', async () => {
  const t = await setup(nur('buchhaltung'));
  try {
    assert.equal((await get(t, '/api/documents')).status, 200);
    assert.equal((await get(t, '/api/auslagen/count')).status, 200);
    assert.equal((await get(t, '/api/finanzen/nachtragen')).status, 200, 'Nachtragen gehört zu den Einstellungen der Buchhaltung');
    assert.equal((await get(t, '/api/finanzen')).status, 403);
    assert.equal((await get(t, '/API/Finanzen/edit', { method: 'POST', headers: t.sameOrigin })).status, 403, 'Groß/Klein egal');
    assert.equal((await get(t, '/api/documents/7/finance-exclude', { method: 'POST', headers: t.sameOrigin })).status, 403);
    const seite = await get(t, '/finanzen');
    assert.equal(seite.status, 302);
    assert.equal(seite.headers.location, '/buchhaltung/');
    assert.ok(!t.target.seen.some(s => /finanz|finance/i.test(s.url) && !s.url.includes('nachtragen')));
  } finally { t.close(); }
});

test('Admin nur mit Finanzen: Finanzen-Seite, ihre Schnittstellen und die gemeinsamen Belege, sonst nichts', async () => {
  const t = await setup(nur('finanzen'));
  try {
    assert.equal((await get(t, '/finanzen')).status, 200);
    assert.equal((await get(t, '/app.js')).status, 200);
    assert.equal((await get(t, '/auth/me')).status, 200);
    assert.equal((await get(t, '/api/finanzen')).status, 200);
    assert.equal((await get(t, '/api/documents/7/file')).status, 200);
    assert.equal((await get(t, '/api/documents/7/vat', { method: 'POST', headers: t.sameOrigin })).status, 200);
    assert.equal((await get(t, '/api/documents')).status, 403);
    assert.equal((await get(t, '/api/months')).status, 403);
    assert.equal((await get(t, '/api/auslagen/count')).status, 403);
    assert.equal((await get(t, '/api/finanzen/nachtragen')).status, 403);
    const start = await get(t, '/');
    assert.equal(start.status, 302);
    assert.equal(start.headers.location, '/buchhaltung/finanzen');
  } finally { t.close(); }
});

test('Admin ohne Buchhaltung und Finanzen: nur noch Belege scannen wie ein Mitarbeiter', async () => {
  const t = await setup(nur('karten'));
  try {
    assert.equal((await get(t, '/scan')).status, 200);
    assert.equal((await get(t, '/api/documents')).status, 403);
    assert.equal((await get(t, '/api/finanzen')).status, 403);
    assert.equal((await get(t, '/api/auslagen/count')).status, 403);
    const start = await get(t, '/');
    assert.equal(start.status, 302);
    assert.equal(start.headers.location, '/buchhaltung/scan');
    const fin = await get(t, '/finanzen');
    assert.equal(fin.status, 302);
    assert.equal(fin.headers.location, '/buchhaltung/scan');
  } finally { t.close(); }
});

// Die Rolle für die Buchhaltung bestimmt das Portal (x-buchhaltung-role), damit dort keine eigene Admin-Liste
// gepflegt werden muss: admin nur für Admins mit Buchhaltung oder Finanzen, sonst scanner.
const rolle = (t) => t.target.seen[t.target.seen.length - 1].headers['x-buchhaltung-role'];

test('Rolle: Admin mit Buchhaltung oder Finanzen kommt als admin an', async () => {
  for (const programme of [['buchhaltung'], ['finanzen'], ['buchhaltung', 'finanzen']]) {
    const t = await setup(nur(...programme));
    try {
      assert.equal((await get(t, '/auth/me')).status, 200);
      assert.equal(rolle(t), 'admin', programme.join('+'));
    } finally { t.close(); }
  }
});

test('Rolle: Admin ohne Buchhaltung und Finanzen und Mitarbeiter kommen als scanner an', async () => {
  const t = await setup(nur('karten'));
  try {
    assert.equal((await get(t, '/scan')).status, 200);
    assert.equal(rolle(t), 'scanner');
    assert.equal((await t.request({ path: '/buchhaltung/scan', user: 2 })).status, 200);
    assert.equal(rolle(t), 'scanner');
  } finally { t.close(); }
});

test('Rolle: eine mitgeschickte Rollen-Kopfzeile des Besuchers zählt nie', async () => {
  const t = await setup();
  try {
    const r = await t.request({ path: '/buchhaltung/scan', user: 2, headers: { 'x-buchhaltung-role': 'admin' } });
    assert.equal(r.status, 200);
    assert.equal(rolle(t), 'scanner');
  } finally { t.close(); }
});

// S6: Anmeldesperre hinter Railway je IP und zusätzlich je Benutzername; unbekannte Namen verraten sich nicht
// durch eine kürzere Antwortzeit. Eigene Datei, weil die Sperre im Speicher des Prozesses liegt.
const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { startPortal } = require('./portal-helpers');

let P;
const logs = [];
const realLog = console.log;
test.before(async () => {
  process.env.RAILWAY_ENVIRONMENT = 'test';
  delete process.env.TRUST_PROXY;
  console.log = (...a) => { logs.push(a.join(' ')); };
  try { P = await startPortal(); } finally { console.log = realLog; }
  // Wie im Betrieb: Prüfwert mit Kostenfaktor 10
  P.db.prepare("INSERT INTO users (username, password_hash, full_name, role) VALUES ('anna.test', ?, 'Anna Test', 'employee')")
    .run(bcrypt.hashSync('richtiges-passwort-1', 10));
});
test.after(() => { delete process.env.RAILWAY_ENVIRONMENT; return P.close(); });

const addTestUser = (username, password) => P.db.prepare("INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, 'employee')")
  .run(username, bcrypt.hashSync(password, 4), username);
const loginFrom = (ip, username, password) =>
  P.client().call('POST', '/api/login', { username, password }, { headers: { 'x-forwarded-for': ip } });

test('auf Railway gilt trust proxy automatisch und steht einmal im Log', () => {
  assert.equal(P.app.get('trust proxy'), 1);
  assert.equal(logs.filter(l => /trust proxy/i.test(l)).length, 1);
});

test('Sperre je IP: fünf Fehlversuche sperren nur diese Adresse', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await loginFrom('203.0.113.1', 'anna.test', 'falsch')).status, 401);
  assert.equal((await loginFrom('203.0.113.1', 'anna.test', 'richtiges-passwort-1')).status, 429);
  assert.equal((await loginFrom('203.0.113.2', 'anna.test', 'richtiges-passwort-1')).status, 200, 'andere Adresse nicht gesperrt');
});

// I1: 100 je Stunde, damit wenige Adressen den Admin nicht aussperren können (bei 5 je Adresse und 15 Minuten
// braucht es dafür mindestens 5 Adressen gleichzeitig). Beim Eintreten der Sperre steht einmal eine Logzeile im Log.
test('Sperre je Benutzername: erst nach 100 Fehlversuchen aus wechselnden Adressen 429, einmal im Log', async () => {
  addTestUser('erik.test', 'richtiges-passwort-5');
  const warnings = [];
  const realWarn = console.warn;
  console.warn = (...a) => { warnings.push(a.join(' ')); };
  try {
    for (let i = 0; i < 100; i++) {
      const r = await loginFrom(`198.51.100.${i + 1}`, i % 2 ? 'ERIK.test' : 'erik.test', 'falsch');
      assert.equal(r.status, 401, `Versuch ${i + 1}`); // auch nach 20 noch nicht gesperrt
    }
    const locked = await loginFrom('198.51.100.200', 'erik.test', 'richtiges-passwort-5');
    assert.equal(locked.status, 429);
    assert.match(locked.json.error, /Zu viele Fehlversuche/);
    await loginFrom('198.51.100.202', 'erik.test', 'falsch');
  } finally { console.warn = realWarn; }
  const lines = warnings.filter(l => /erik\.test/.test(l));
  assert.equal(lines.length, 1, 'genau eine Logzeile');
  assert.doesNotMatch(lines[0], /falsch|richtiges-passwort/);
  // andere Namen bleiben frei
  assert.equal((await loginFrom('198.51.100.201', 'jemand.anders', 'falsch')).status, 401);
});

test('unbekannter Benutzername braucht etwa so lange wie ein falsches Passwort', async () => {
  const time = async (u, ip) => { const t = process.hrtime.bigint(); await loginFrom(ip, u, 'falsch-falsch'); return Number(process.hrtime.bigint() - t) / 1e6; };
  P.db.prepare("INSERT INTO users (username, password_hash, full_name, role) VALUES ('bert.test', ?, 'Bert Test', 'employee')")
    .run(bcrypt.hashSync('richtiges-passwort-2', 10));
  const known = [], unknown = [];
  for (let i = 0; i < 3; i++) {
    known.push(await time('bert.test', `192.0.2.${i + 1}`));
    unknown.push(await time(`gibt.es.nicht${i}`, `192.0.2.${i + 50}`));
  }
  const median = a => a.sort((x, y) => x - y)[1];
  assert.ok(median(unknown) > median(known) * 0.5, `unbekannt ${median(unknown).toFixed(1)} ms, bekannt ${median(known).toFixed(1)} ms`);
});

// T1: Erfolgreiche Anmeldung setzt den Zähler der Adresse zurück, nach 15 Minuten ist die Sperre vorbei.

test('Anmeldung mit richtigem Passwort vor dem 5. Fehlversuch setzt den Zähler zurück', async () => {
  addTestUser('carla.test', 'richtiges-passwort-3');
  const ip = '203.0.113.20';
  for (let i = 0; i < 4; i++) assert.equal((await loginFrom(ip, 'carla.test', 'falsch')).status, 401);
  assert.equal((await loginFrom(ip, 'carla.test', 'richtiges-passwort-3')).status, 200);
  for (let i = 0; i < 4; i++) assert.equal((await loginFrom(ip, 'carla.test', 'falsch')).status, 401, `Versuch ${i + 1} nach Erfolg`);
  assert.equal((await loginFrom(ip, 'carla.test', 'richtiges-passwort-3')).status, 200, 'vier neue Fehler sperren noch nicht');
});

test('nach 15 Minuten ist die Sperre der Adresse vorbei', async () => {
  addTestUser('dora.test', 'richtiges-passwort-4');
  const ip = '203.0.113.30';
  for (let i = 0; i < 5; i++) assert.equal((await loginFrom(ip, 'dora.test', 'falsch')).status, 401);
  assert.equal((await loginFrom(ip, 'dora.test', 'falsch')).status, 429);
  const realNow = Date.now;
  const start = realNow();
  try {
    Date.now = () => start + 14 * 60 * 1000;
    assert.equal((await loginFrom(ip, 'dora.test', 'richtiges-passwort-4')).status, 429, 'nach 14 Minuten noch gesperrt');
    Date.now = () => start + 15 * 60 * 1000 + 1000;
    assert.equal((await loginFrom(ip, 'dora.test', 'falsch')).status, 401, 'Fehlversuch zählt wieder normal');
    assert.equal((await loginFrom(ip, 'dora.test', 'richtiges-passwort-4')).status, 200);
  } finally { Date.now = realNow; }
});

// I2: Überlange Anmeldedaten werden sofort abgewiesen, nicht gezählt und nicht im Speicher gehalten.
test('Benutzername über 64 oder Passwort über 200 Zeichen: 400, zählt nicht als Fehlversuch', async () => {
  addTestUser('fritz.test', 'richtiges-passwort-6');
  const ip = '203.0.113.40';
  for (let i = 0; i < 6; i++) {
    const langName = await loginFrom(ip, 'n'.repeat(65), 'falsch');
    assert.equal(langName.status, 400);
    assert.match(langName.json.error, /zu lang/);
    assert.equal((await loginFrom(ip, 'fritz.test', 'p'.repeat(201))).status, 400);
  }
  assert.equal((await loginFrom(ip, 'n'.repeat(64), 'falsch')).status, 401, '64 Zeichen sind noch erlaubt');
  assert.equal((await loginFrom(ip, 'fritz.test', 'richtiges-passwort-6')).status, 200, 'Adresse nicht gesperrt');
});

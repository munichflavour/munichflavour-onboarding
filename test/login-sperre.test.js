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

test('Sperre je Benutzername: nach 20 Fehlversuchen aus wechselnden Adressen 429, egal welche Schreibweise', async () => {
  for (let i = 0; i < 20; i++) {
    const r = await loginFrom(`198.51.100.${i + 1}`, i % 2 ? 'ANNA.test' : 'anna.test', 'falsch');
    assert.equal(r.status, 401, `Versuch ${i + 1}`);
  }
  const locked = await loginFrom('198.51.100.200', 'anna.test', 'richtiges-passwort-1');
  assert.equal(locked.status, 429);
  assert.match(locked.json.error, /Zu viele Fehlversuche/);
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

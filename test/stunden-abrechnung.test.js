// Stundenerfassung: Abrechnung nur für Admins (Mitarbeiter sehen nichts, die App rechnet echt). Erfundene Personen.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, inhaber, buero, max, maxId, lisaId;
const pushes = [];
const NOW = Date.parse('2026-12-18T10:00:00Z');

const setting = k => (P.db.prepare('SELECT value FROM settings WHERE key = ?').get(k) || {}).value;
const meta = k => (P.db.prepare('SELECT value FROM st_meta WHERE key = ?').get(k) || {}).value;
const kontoOf = id => P.db.prepare('SELECT kind, min, probe FROM st_konto WHERE user_id = ? ORDER BY id').all(id);
const lager = (userId, day, start, end) =>
  inhaber.call('POST', '/api/admin/stunden/eintrag', { userId, day, start, end, pauseMin: 0, kind: 'sonstiges', label: 'Lager' });

test.before(async () => {
  P = await startPortal();
  P.app.locals.stundenNow = NOW;
  P.app.locals.stundenPush = (userId, title) => { pushes.push({ userId, title }); return { gesendet: 1, fehler: 0 }; };
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  const bueroId = P.addUser('buero', 'buero-passwort-12', 'admin', 'Büro Beispiel');
  P.db.prepare(`UPDATE users SET admin_programs = '["personal"]' WHERE id = ?`).run(bueroId);
  maxId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Beispiel');
  lisaId = P.addUser('lisa', 'lisa-passwort-12', 'employee', 'Lisa Muster');
  P.db.prepare('INSERT INTO personal_profiles (user_id, employment) VALUES (?, ?)').run(maxId, 'minijob');
  P.db.prepare('INSERT INTO personal_profiles (user_id, employment) VALUES (?, ?)').run(lisaId, 'aushilfe');
  P.db.prepare("INSERT INTO personal_wages (user_id, valid_from, cents) VALUES (?, '2026-01-01', 1500)").run(maxId);
  P.db.prepare('INSERT INTO overtime_balances (user_id, hours) VALUES (?, 2)').run(maxId);
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
  buero = P.client(); await buero.login('buero', 'buero-passwort-12');
  max = P.client(); await max.login('max', 'max-passwort-12');
});
test.after(() => P.close());

test('Nur der Inhaber schaltet die Abrechnung', async () => {
  const r = await buero.call('PUT', '/api/admin/stunden/abrechnung', { enabled: true });
  assert.equal(r.status, 403);
  assert.equal((await inhaber.call('PUT', '/api/admin/stunden/abrechnung', { enabled: 'ja' })).status, 400);
  assert.equal(setting('stunden_abrechnung'), undefined);
});

test('Abrechnung an: echt rechnen, Mitarbeiter sehen nichts', async () => {
  const r = await inhaber.call('PUT', '/api/admin/stunden/abrechnung', { enabled: true });
  assert.equal(r.status, 200, r.text);
  assert.equal(setting('stunden_abrechnung'), '1');
  assert.notEqual(setting('stunden_aktiv'), '1');
  assert.equal(meta('live_since'), '2026-12-18');
  assert.deepEqual(kontoOf(maxId), [{ kind: 'start', min: 120, probe: 0 }]);

  const st = (await inhaber.call('GET', '/api/admin/stunden/status')).json;
  assert.equal(st.abrechnung, true);
  assert.equal(st.enabled, false);
  assert.equal(st.visible, true);
  // Admin mit Freigabe Personal sieht die Seite wie bei Schalter an.
  assert.equal((await buero.call('GET', '/api/admin/stunden/status')).json.visible, true);
  assert.equal((await buero.call('GET', '/api/admin/stunden?month=2026-12')).status, 200);

  // Mitarbeiter: nichts zu sehen.
  assert.equal((await max.call('GET', '/api/me/stunden')).status, 404);
  assert.equal((await max.call('GET', '/api/me')).json.stunden, false);

  // Monat ist keine Probe: alle Mitarbeiter mit Art stehen drin.
  const m = (await inhaber.call('GET', '/api/admin/stunden?month=2026-12')).json;
  assert.deepEqual(m.rows.map(x => x.userId).sort(), [maxId, lisaId].sort());
  assert.equal(m.enabled, true, 'echt, keine Probe');
});

test('Keine Erinnerungen bei Abrechnung ohne Schalter', async () => {
  pushes.length = 0;
  await P.app.locals.stundenReminders.run();
  assert.deepEqual(pushes, []);
});

test('Freigabe bucht echt ins Konto', async () => {
  // November liegt vor dem Startmonat Dezember und wird nicht freigegeben.
  const nov = await inhaber.call('POST', '/api/admin/stunden/freigabe', { month: '2026-11' });
  assert.equal(nov.status, 409);
  assert.match(nov.json.error, /erst ab Dezember 2026/);
  assert.equal((await lager(maxId, '2026-12-02', '08:00', '18:00')).status, 200);
  P.app.locals.stundenNow = Date.parse('2027-01-02T10:00:00Z');
  try {
    const m = (await inhaber.call('GET', '/api/admin/stunden?month=2026-12')).json;
    const seen = Object.fromEntries(m.rows.map(r => [r.userId, r.workedMin]));
    const a = await inhaber.call('POST', '/api/admin/stunden/freigabe', { month: '2026-12', seen });
    assert.equal(a.status, 200, a.text);
    assert.equal(a.json.probe, false);
    assert.ok(P.db.prepare("SELECT 1 FROM st_konto WHERE user_id = ? AND kind = 'freigabe' AND probe = 0").get(maxId));
  } finally { P.app.locals.stundenNow = NOW; }
});

test('Später für alle einschalten behält den Start', async () => {
  const r = await inhaber.call('PUT', '/api/admin/stunden/schalter', { enabled: true });
  assert.equal(r.status, 200, r.text);
  assert.equal(meta('live_since'), '2026-12-18');
  assert.equal(kontoOf(maxId).filter(k => k.kind === 'start').length, 1);
  assert.equal((await max.call('GET', '/api/me')).json.stunden, true);
});

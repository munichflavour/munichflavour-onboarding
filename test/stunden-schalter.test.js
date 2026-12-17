// Stundenerfassung: Schalter umlegen, Testkonten, Handänderung am Konto, Löschsperre, Erinnerung. Erfundene Personen und Events.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, inhaber, buero, maxId, lisaId, altId, bueroId;
const pushes = [];
const NOW = Date.parse('2026-12-17T10:00:00Z');
const deliver = (userId, title, body, url) => { pushes.push({ userId, title, body, url }); return { gesendet: 1, fehler: 0 }; };

const set = (k, v) => P.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(k, v);
const setting = k => (P.db.prepare('SELECT value FROM settings WHERE key = ?').get(k) || {}).value;
const meta = k => (P.db.prepare('SELECT value FROM st_meta WHERE key = ?').get(k) || {}).value;
const kontoOf = id => P.db.prepare('SELECT kind, min, at, probe FROM st_konto WHERE user_id = ? ORDER BY id').all(id);
const lager = (userId, day, start, end, pauseMin = 0) =>
  inhaber.call('POST', '/api/admin/stunden/eintrag', { userId, day, start, end, pauseMin, kind: 'sonstiges', label: 'Lager' });
const run = () => P.app.locals.stundenReminders.run();

test.before(async () => {
  P = await startPortal();
  P.app.locals.stundenNow = NOW;
  P.app.locals.stundenPush = deliver;
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  bueroId = P.addUser('buero', 'buero-passwort-12', 'admin', 'Büro Beispiel');
  P.db.prepare(`UPDATE users SET admin_programs = '["personal"]' WHERE id = ?`).run(bueroId);
  maxId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Beispiel');
  lisaId = P.addUser('lisa', 'lisa-passwort-12', 'employee', 'Lisa Muster');
  altId = P.addUser('alt', 'alt-passwort-123', 'employee', 'Alt Ehemalig');
  P.db.prepare('INSERT INTO personal_profiles (user_id, employment) VALUES (?, ?)').run(maxId, 'minijob');
  P.db.prepare("INSERT INTO personal_wages (user_id, valid_from, cents) VALUES (?, '2026-01-01', 1500)").run(maxId);
  P.db.prepare('INSERT INTO overtime_balances (user_id, hours) VALUES (?, 6)').run(maxId);
  P.db.prepare('INSERT INTO overtime_balances (user_id, hours) VALUES (?, 0)').run(lisaId);
  P.db.prepare('INSERT INTO overtime_balances (user_id, hours) VALUES (?, 2.5)').run(altId);
  P.db.prepare("UPDATE users SET left_at = '2026-10-31' WHERE id = ?").run(altId);
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
  buero = P.client(); await buero.login('buero', 'buero-passwort-12');
});
test.after(() => P.close());

test('Testkonten nur Mitarbeiterkonten', async () => {
  for (const userIds of [[bueroId], [99999], ['x'], 'abc', [1.5], null]) {
    const r = await inhaber.call('PUT', '/api/admin/stunden/testkonten', { userIds });
    assert.equal(r.status, 400, JSON.stringify(userIds));
    assert.equal(r.json.error, 'Nur Mitarbeiterkonten.');
  }
  assert.equal((await inhaber.call('PUT', '/api/admin/stunden/testkonten', { userIds: [] })).status, 200);
  assert.equal(setting('stunden_test_users'), '[]');
  const r = await inhaber.call('PUT', '/api/admin/stunden/testkonten', { userIds: [maxId] });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(JSON.parse(setting('stunden_test_users')), [maxId]);
});

test('Einschalten löscht Probe und setzt Anfangsstand', async () => {
  // Probe-Freigabe November für das Testkonto Max (Schalter aus).
  assert.equal((await lager(maxId, '2026-11-02', '08:00', '21:45', 45)).status, 200);
  const a = await inhaber.call('POST', '/api/admin/stunden/freigabe', { month: '2026-11' });
  assert.equal(a.status, 200, a.text);
  assert.deepEqual(a.json, { ok: true, probe: true });
  assert.ok(P.db.prepare('SELECT 1 FROM st_konto WHERE probe = 1').get(), 'Probe gebucht');

  const r = await inhaber.call('PUT', '/api/admin/stunden/schalter', { enabled: true });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { ok: true, removedProbe: 1 });
  assert.equal(setting('stunden_aktiv'), '1');
  for (const t of ['st_months', 'st_month_rows', 'st_konto']) {
    assert.equal(P.db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE probe = 1`).get().n, 0, t);
  }
  assert.deepEqual(kontoOf(maxId), [{ kind: 'start', min: 360, at: '2026-12-17', probe: 0 }]);
  assert.deepEqual(kontoOf(lisaId), [], 'Stand 0: keine Zeile');
  assert.deepEqual(kontoOf(altId), [], 'Ausgeschiedene nicht');
  assert.equal(meta('live_since'), '2026-12-17');
  // Der Kontostand zählt nichts doppelt.
  const o = (await inhaber.call('GET', '/api/admin/stunden?month=2026-11')).json;
  assert.equal(o.rows.find(x => x.userId === maxId).balanceBeforeMin, 360);
});

test('Ausschalten und wieder Einschalten setzt keinen zweiten Anfangsstand', async () => {
  const off = await inhaber.call('PUT', '/api/admin/stunden/schalter', { enabled: false });
  assert.equal(off.status, 200, off.text);
  assert.deepEqual(off.json, { ok: true, removedProbe: 0 });
  assert.equal(setting('stunden_aktiv'), '0');
  P.app.locals.stundenNow = NOW + 2 * 86400000;
  const on = await inhaber.call('PUT', '/api/admin/stunden/schalter', { enabled: true });
  P.app.locals.stundenNow = NOW;
  assert.equal(on.status, 200, on.text);
  assert.equal(meta('live_since'), '2026-12-17');
  assert.deepEqual(kontoOf(maxId), [{ kind: 'start', min: 360, at: '2026-12-17', probe: 0 }]);
  assert.equal((await inhaber.call('PUT', '/api/admin/stunden/schalter', { enabled: 'ja' })).status, 400);
});

test('nur Inhaber schaltet', async () => {
  assert.equal((await buero.call('PUT', '/api/admin/stunden/schalter', { enabled: false })).status, 403);
  assert.equal((await buero.call('PUT', '/api/admin/stunden/testkonten', { userIds: [] })).status, 403);
  assert.equal(setting('stunden_aktiv'), '1');
  assert.deepEqual(JSON.parse(setting('stunden_test_users')), [maxId]);
});

test('Handänderung wird gebucht', async () => {
  const r = await buero.call('PUT', `/api/admin/employees/${maxId}/overtime`, { hours: 10 });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(kontoOf(maxId).at(-1), { kind: 'hand', min: 240, at: '2026-12-17', probe: 0 });
  // Gleicher Stand: keine Buchung.
  assert.equal((await buero.call('PUT', `/api/admin/employees/${maxId}/overtime`, { hours: '10' })).status, 200);
  assert.equal(kontoOf(maxId).length, 2);
  // Schalter aus: keine Buchung.
  set('stunden_aktiv', '0');
  assert.equal((await inhaber.call('PUT', `/api/admin/employees/${maxId}/overtime`, { hours: 7 })).status, 200);
  assert.equal(kontoOf(maxId).length, 2);
  set('stunden_aktiv', '1');
});

test('Erinnerung einmal am Tag nach dem Ende um 10 Uhr', async () => {
  P.db.prepare("UPDATE users SET rentman_crew_id = '9' WHERE id = ?").run(maxId);
  const ev = P.db.prepare(`INSERT INTO ea_events (project_id, number, name, confirmed_seen, first_start, last_start, last_end) VALUES (?, ?, ?, 1, ?, ?, ?)`);
  const asg = P.db.prepare('INSERT INTO ea_assignments (project_id, crew_id, start, end) VALUES (?, ?, ?, ?)');
  // Ende 11.12. 23:00 Berlin.
  ev.run('701', 'P701', 'Hochzeit Probe', '2026-12-11T16:00:00Z', '2026-12-11T16:00:00Z', '2026-12-11T22:00:00Z');
  asg.run('701', '9', '2026-12-11T16:00:00Z', '2026-12-11T22:00:00Z');
  pushes.length = 0;
  P.app.locals.stundenNow = Date.parse('2026-12-12T07:59:00Z'); // 08:59 Berlin
  assert.equal(await run(), 0);
  P.app.locals.stundenNow = Date.parse('2026-12-12T09:00:00Z'); // 10:00 Berlin
  assert.equal(await run(), 1);
  assert.deepEqual(pushes, [{ userId: maxId, title: 'Stunden eintragen', body: 'Bitte trage deine Stunden für Hochzeit Probe ein.', url: '/stunden.html' }]);
  assert.equal(await run(), 0, 'nur einmal');
  assert.equal(pushes.length, 1);

  // Nach 7 Tagen nicht mehr.
  P.app.locals.stundenNow = Date.parse('2026-12-19T09:00:00Z');
  ev.run('702', 'P702', 'Firmenfeier Probe', '2026-12-11T16:00:00Z', '2026-12-11T16:00:00Z', '2026-12-11T22:00:00Z');
  asg.run('702', '9', '2026-12-11T16:00:00Z', '2026-12-11T22:00:00Z');
  assert.equal(await run(), 0);

  // Fällig am 19.12.: Ende 18.12. 23:00 Berlin.
  ev.run('703', 'P703', 'Gartenfest Probe', '2026-12-18T16:00:00Z', '2026-12-18T16:00:00Z', '2026-12-18T22:00:00Z');
  asg.run('703', '9', '2026-12-18T16:00:00Z', '2026-12-18T22:00:00Z');
  // Schalter aus und kein Testkonto: nichts.
  set('stunden_aktiv', '0');
  set('stunden_test_users', '[]');
  assert.equal(await run(), 0);
  set('stunden_aktiv', '1');
  // Nicht zugestellt: nicht gemerkt, der nächste Lauf versucht es wieder.
  P.app.locals.stundenPush = () => ({ gesendet: 0, fehler: 0 });
  assert.equal(await run(), 0);
  P.app.locals.stundenPush = () => { throw new Error('kaputt'); };
  assert.equal(await run(), 0);
  P.app.locals.stundenPush = deliver;
  pushes.length = 0;
  assert.equal(await run(), 1);
  assert.equal(pushes[0].body, 'Bitte trage deine Stunden für Gartenfest Probe ein.');

  // Eingetragen oder ausgeblendet: keine Erinnerung.
  ev.run('704', 'P704', 'Sommerfest Probe', '2026-12-18T10:00:00Z', '2026-12-18T10:00:00Z', '2026-12-18T14:00:00Z');
  asg.run('704', '9', '2026-12-18T10:00:00Z', '2026-12-18T14:00:00Z');
  ev.run('705', 'P705', 'Weinfest Probe', '2026-12-18T10:00:00Z', '2026-12-18T10:00:00Z', '2026-12-18T14:00:00Z');
  asg.run('705', '9', '2026-12-18T10:00:00Z', '2026-12-18T14:00:00Z');
  const e = await inhaber.call('POST', '/api/admin/stunden/eintrag', { userId: maxId, day: '2026-12-18', start: '11:00', end: '15:00', pauseMin: 0, kind: 'event', projectId: '704' });
  assert.equal(e.status, 200, e.text);
  P.db.prepare("INSERT INTO st_dismissed (user_id, project_id, day) VALUES (?, '705', '2026-12-18')").run(maxId);
  assert.equal(await run(), 0);
  P.app.locals.stundenNow = NOW;
});

test('Löschen gesperrt bei Aufzeichnungen unter 2 Jahren', async () => {
  P.db.prepare("DELETE FROM st_entries WHERE user_id = ? AND day > '2026-12-11'").run(maxId);
  // Eingeschaltet am 17.12.: der Eintrag vom 11.12. ist Probe und zählt nicht, der vom 17.12. schon.
  assert.equal((await lager(maxId, '2026-12-11', '10:00', '14:00')).status, 200);
  assert.equal((await lager(maxId, '2026-12-17', '08:00', '09:00')).status, 200);
  P.db.prepare("UPDATE users SET left_at = '2026-12-15' WHERE id = ?").run(maxId);
  const r = await inhaber.call('DELETE', `/api/admin/employees/${maxId}`);
  assert.equal(r.status, 409, r.text);
  assert.equal(r.json.error, 'Stundenaufzeichnungen müssen bis 17.12.2028 aufbewahrt werden.');
  assert.ok(P.db.prepare('SELECT 1 FROM users WHERE id = ?').get(maxId));
});

test('Löschen erlaubt nach 2 Jahren, Stunden der Person weg', async () => {
  set('stunden_test_users', JSON.stringify([altId, lisaId]));
  P.db.prepare("UPDATE users SET left_at = NULL WHERE id = ?").run(altId);
  assert.equal((await lager(altId, '2024-12-16', '10:00', '14:00')).status, 200);
  P.db.prepare("INSERT INTO st_konto (user_id, at, min, kind, probe) VALUES (?, '2024-12-16', 30, 'hand', 0)").run(altId);
  P.db.prepare("INSERT INTO st_dismissed (user_id, project_id, day) VALUES (?, '701', '2024-12-16')").run(altId);
  P.db.prepare("INSERT INTO st_push (user_id, project_id, day) VALUES (?, '701', '2024-12-16')").run(altId);
  P.db.prepare("INSERT INTO st_month_rows (month, probe, user_id, mode, worked_min) VALUES ('2024-12', 0, ?, 'fest', 240)").run(altId);
  P.db.prepare("UPDATE users SET left_at = '2025-01-31' WHERE id = ?").run(altId);
  const r = await inhaber.call('DELETE', `/api/admin/employees/${altId}`);
  assert.equal(r.status, 200, r.text);
  for (const t of ['st_entries', 'st_dismissed', 'st_month_rows', 'st_konto', 'st_push', 'st_log']) {
    assert.equal(P.db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE user_id = ?`).get(altId).n, 0, t);
  }
  assert.deepEqual(JSON.parse(setting('stunden_test_users')), [lisaId]);
});

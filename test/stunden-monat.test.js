// Stundenerfassung, Admin: Monatsübersicht, Markierungen, Freigabe und Überstundenkonto. Erfundene Personen und Events.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, inhaber, buero, kasse, max, lisa, maxId, lisaId, benId, fritzId, fritzEntry, maxEntry;
const pushes = [];
const NOW = Date.parse('2026-12-17T10:00:00Z');

const set = (k, v) => P.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(k, v);
const hours = id => P.db.prepare('SELECT hours FROM overtime_balances WHERE user_id = ?').get(id).hours;
const lastNote = id => P.db.prepare('SELECT note FROM overtime_history WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(id).note;
const rowOf = (json, id) => json.rows.find(r => r.userId === id);
const lager = (userId, day, start, end, pauseMin = 0) =>
  inhaber.call('POST', '/api/admin/stunden/eintrag', { userId, day, start, end, pauseMin, kind: 'sonstiges', label: 'Lager' });

test.before(async () => {
  P = await startPortal();
  P.app.locals.stundenNow = NOW;
  P.app.locals.stundenPush = (userId, title, body, url) => { pushes.push({ userId, title, body, url }); };
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  const bueroId = P.addUser('buero', 'buero-passwort-12', 'admin', 'Büro Beispiel');
  const kasseId = P.addUser('kasse', 'kasse-passwort-12', 'admin', 'Kasse Beispiel');
  P.db.prepare(`UPDATE users SET admin_programs = '["personal"]' WHERE id = ?`).run(bueroId);
  P.db.prepare(`UPDATE users SET admin_programs = '[]' WHERE id = ?`).run(kasseId);
  maxId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Beispiel');
  lisaId = P.addUser('lisa', 'lisa-passwort-12', 'employee', 'Lisa Muster');
  benId = P.addUser('ben', 'ben-passwort-123', 'employee', 'Ben Neu');
  fritzId = P.addUser('fritz', 'fritz-passwort-1', 'employee', 'Fritz Fest');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE id = ?").run(lisaId);
  const prof = P.db.prepare('INSERT INTO personal_profiles (user_id, employment) VALUES (?, ?)');
  prof.run(maxId, 'minijob'); prof.run(lisaId, 'werkstudent'); prof.run(fritzId, 'vollzeit');
  P.db.prepare("INSERT INTO personal_wages (user_id, valid_from, cents) VALUES (?, '2026-01-01', 1500)").run(maxId);
  P.db.prepare("INSERT INTO overtime_balances (user_id, hours) VALUES (?, 6)").run(maxId);
  P.db.prepare("INSERT INTO st_meta (key, value) VALUES ('live_since', '2026-11-01')").run();
  const ev = P.db.prepare(`INSERT INTO ea_events (project_id, number, name, confirmed_seen, first_start, last_start, last_end) VALUES (?, ?, ?, 1, ?, ?, ?)`);
  ev.run('601', 'P601', 'Firmenfeier Probe', '2026-11-20T17:00:00Z', '2026-11-20T17:00:00Z', '2026-11-20T22:00:00Z');
  ev.run('602', 'P602', 'Gartenfest Probe', '2026-11-25T15:00:00Z', '2026-11-25T15:00:00Z', '2026-11-25T21:00:00Z');
  const asg = P.db.prepare('INSERT INTO ea_assignments (project_id, crew_id, start, end) VALUES (?, ?, ?, ?)');
  asg.run('601', '7', '2026-11-20T17:00:00Z', '2026-11-20T22:00:00Z');
  asg.run('602', '7', '2026-11-25T15:00:00Z', '2026-11-25T21:00:00Z');
  P.db.prepare(`INSERT INTO ea_reports (project_id, status, data) VALUES ('601', 'eingegangen', ?)`)
    .run(JSON.stringify({ times: [{ name: 'Lisa Muster', crewId: '7', day: '2026-11-20', arrive: '18:00', leave: '23:00' }] }));
  set('stunden_aktiv', '1');
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
  buero = P.client(); await buero.login('buero', 'buero-passwort-12');
  kasse = P.client(); await kasse.login('kasse', 'kasse-passwort-12');
  max = P.client(); await max.login('max', 'max-passwort-12');
  lisa = P.client(); await lisa.login('lisa', 'lisa-passwort-12');
  // Max: 4 x 13:00 h = 52:00 h im November.
  for (const day of ['2026-11-02', '2026-11-04', '2026-11-06', '2026-11-08']) {
    const r = await lager(maxId, day, '08:00', '21:45', 45);
    assert.equal(r.status, 200, r.text);
    maxEntry = r.json.id;
  }
  assert.equal((await lager(benId, '2026-11-10', '10:00', '14:00')).status, 200);
  const f = await lager(fritzId, '2026-11-11', '08:00', '16:30', 30);
  assert.equal(f.status, 200, f.text);
  fritzEntry = f.json.id;
});
test.after(() => P.close());

test('Übersicht rechnet je Art', async () => {
  const r = await buero.call('GET', '/api/admin/stunden?month=2026-11');
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.month, '2026-11');
  assert.equal(r.json.enabled, true);
  assert.equal(r.json.approved, null);
  const m = rowOf(r.json, maxId);
  assert.deepEqual({ mode: m.mode, limitMin: m.limitMin, workedMin: m.workedMin, paidMin: m.paidMin, deltaMin: m.deltaMin,
    balanceBeforeMin: m.balanceBeforeMin, balanceAfterMin: m.balanceAfterMin },
  { mode: 'konto', limitMin: 2400, workedMin: 3120, paidMin: 2400, deltaMin: 720, balanceBeforeMin: 360, balanceAfterMin: 1080 });
  assert.equal(m.name, 'Max Beispiel');
  assert.equal(m.employment, 'minijob');
  assert.deepEqual(m.warnings, []);
  const f = rowOf(r.json, fritzId);
  assert.equal(f.mode, 'fest');
  assert.equal(f.paidMin, null);
  assert.equal(f.workedMin, 480);
  const b = rowOf(r.json, benId);
  assert.equal(b.mode, 'fehlt');
  assert.equal(b.missing, 'art');
  assert.equal(r.json.canApprove, false, 'Ben ohne Art sperrt');
  assert.ok(rowOf(r.json, lisaId), 'Werkstudentin ohne Einträge steht in der Liste');
  assert.equal(r.json.rows.length, 4, 'keine Admin-Konten');
});

test('Markierungen nur für Admin', async () => {
  const r = await lisa.call('POST', '/api/me/stunden', { day: '2026-11-15', start: '14:00', end: '01:00', pauseMin: 45, kind: 'sonstiges', label: 'Aufbau' });
  assert.equal(r.status, 200, r.text);
  const p = await buero.call('GET', `/api/admin/stunden/person/${lisaId}?month=2026-11`);
  assert.equal(p.status, 200, p.text);
  const e = p.json.entries.find(x => x.id === r.json.id);
  assert.deepEqual(e.flags, ['ueber10']);
  assert.equal(e.onSite, null);
  assert.equal(e.minutes, 615);
  const me = await lisa.call('GET', '/api/me/stunden?month=2026-11');
  const entry = me.json.entries.find(x => x.id === r.json.id);
  assert.ok(!('flags' in entry));
  assert.ok(!('onSite' in entry));
  assert.ok(!('warnings' in me.json));
});

test('vor Ort aus Abschlussliste und fehlende Einträge', async () => {
  const r = await lisa.call('POST', '/api/me/stunden', { day: '2026-11-20', start: '18:00', end: '22:00', pauseMin: 0, kind: 'event', projectId: '601' });
  assert.equal(r.status, 200, r.text);
  const p = (await buero.call('GET', `/api/admin/stunden/person/${lisaId}?month=2026-11`)).json;
  const e = p.entries.find(x => x.id === r.json.id);
  assert.deepEqual(e.onSite, { start: '18:00', end: '23:00', minutes: 300 });
  assert.ok(e.flags.includes('vorort'));
  assert.deepEqual(p.missing, [{ projectId: '602', day: '2026-11-25', name: 'Gartenfest Probe' }]);
  const row = rowOf((await buero.call('GET', '/api/admin/stunden?month=2026-11')).json, lisaId);
  assert.equal(row.flags, 3, 'zwei markierte Einträge und eine fehlende Einteilung');
  assert.equal(row.workedMin, 855);
});

test('Freigabe gesperrt, solange Art fehlt', async () => {
  const r = await buero.call('POST', '/api/admin/stunden/freigabe', { month: '2026-11' });
  assert.equal(r.status, 409, r.text);
  assert.match(r.json.error, /Ben Neu/);
  assert.equal(hours(maxId), 6);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM st_months').get().n, 0);
});

test('auszahlen änderbar in Grenzen', async () => {
  P.db.prepare("INSERT INTO personal_profiles (user_id, employment) VALUES (?, 'aushilfe')").run(benId);
  for (const v of [9999, -1, 1.5, 'x']) {
    const r = await buero.call('POST', '/api/admin/stunden/freigabe', { month: '2026-11', paid: { [maxId]: v } });
    assert.equal(r.status, 400, `${v}: ${r.text}`);
  }
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM st_months').get().n, 0);
  assert.equal(hours(maxId), 6);
});

test('Admin-Einträge: nur Mitarbeiterkonten', async () => {
  const adminId = P.db.prepare("SELECT id FROM users WHERE username = 'kasse'").get().id;
  assert.equal((await lager(adminId, '2026-11-12', '10:00', '11:00')).status, 404);
  assert.equal((await inhaber.call('PUT', '/api/admin/stunden/eintrag/99999', { day: '2026-11-12', start: '10:00', end: '11:00', kind: 'sonstiges', label: 'Lager' })).status, 404);
  assert.equal((await lager(maxId, '2026-11-12', '10:00', '10:00')).status, 400, 'gleiche Prüfung wie bei Mitarbeitern');
});

test('Freigabe bucht Konto und sperrt', async () => {
  pushes.length = 0;
  const r = await buero.call('POST', '/api/admin/stunden/freigabe', { month: '2026-11' });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { ok: true, probe: false });
  assert.equal(hours(maxId), 18);
  assert.equal(lastNote(maxId), 'November 2026: 12:00 h aufs Konto');
  assert.deepEqual(pushes.map(p => [p.userId, p.title, p.body]), [[maxId, 'Überstunden aktualisiert', 'Dein Überstunden-Stand wurde auf 18 Std. aktualisiert.']]);
  const k = P.db.prepare('SELECT * FROM st_konto WHERE user_id = ?').all(maxId);
  assert.deepEqual(k.map(x => [x.at, x.min, x.kind, x.month, x.probe]), [['2026-11-30', 720, 'freigabe', '2026-11', 0]]);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM st_konto').get().n, 1, 'nur Bewegungen ungleich 0');
  const put = await max.call('PUT', `/api/me/stunden/${maxEntry}`, { day: '2026-11-08', start: '08:00', end: '20:00', pauseMin: 45, kind: 'sonstiges', label: 'Lager' });
  assert.equal(put.status, 409);
  const o = (await buero.call('GET', '/api/admin/stunden?month=2026-11')).json;
  assert.equal(o.approved.byName, 'Büro Beispiel');
  assert.equal(o.approved.probe, false);
  assert.equal(o.canApprove, false);
  assert.equal(o.canRevoke, true);
  const m = rowOf(o, maxId);
  assert.deepEqual([m.paidMin, m.deltaMin, m.balanceBeforeMin, m.balanceAfterMin, m.changedAfterApproval], [2400, 720, 360, 1080, false]);
  assert.equal(rowOf(o, benId).paidMin, 240, 'Aushilfe: auszahlen = gearbeitet');
});

test('Admin ändert freigegebenen Monat nur mit Vermerk', async () => {
  const b = { day: '2026-11-11', start: '08:00', end: '17:00', pauseMin: 30, kind: 'sonstiges', label: 'Lager' };
  const no = await inhaber.call('PUT', `/api/admin/stunden/eintrag/${fritzEntry}`, b);
  assert.equal(no.status, 400);
  assert.equal(no.json.error, 'Bitte einen Vermerk angeben.');
  const ok = await inhaber.call('PUT', `/api/admin/stunden/eintrag/${fritzEntry}`, { ...b, note: 'Ende laut Lagerliste' });
  assert.equal(ok.status, 200, ok.text);
  const log = P.db.prepare('SELECT * FROM st_log WHERE entry_id = ? ORDER BY id DESC LIMIT 1').get(fritzEntry);
  assert.equal(log.note, 'Ende laut Lagerliste');
  assert.equal(log.by_name, 'Inhaber Beispiel');
  const o = (await buero.call('GET', '/api/admin/stunden?month=2026-11')).json;
  assert.equal(rowOf(o, fritzId).changedAfterApproval, true);
  assert.equal(rowOf(o, maxId).changedAfterApproval, false);
  assert.equal((await lager(fritzId, '2026-11-12', '10:00', '11:00')).status, 400, 'Nachtragen braucht Vermerk');
  const del = await inhaber.call('DELETE', `/api/admin/stunden/eintrag/${fritzEntry}`);
  assert.equal(del.status, 400);
});

test('zweite Freigabe 409, Folgemonat erst nach Vormonat', async () => {
  pushes.length = 0;
  assert.equal((await buero.call('POST', '/api/admin/stunden/freigabe', { month: '2026-11' })).status, 409);
  assert.equal((await buero.call('POST', '/api/admin/stunden/freigabe', { month: '2026-12' })).status, 409, 'Monat noch nicht vorbei');
  assert.equal((await buero.call('POST', '/api/admin/stunden/freigabe', { month: '2026-10' })).status, 409, 'vor dem Einschalten');
  P.app.locals.stundenNow = Date.parse('2027-02-03T10:00:00Z');
  assert.equal((await buero.call('POST', '/api/admin/stunden/freigabe', { month: '2027-01' })).status, 409, 'Dezember nicht freigegeben');
  P.app.locals.stundenNow = NOW;
  assert.equal(hours(maxId), 18);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM st_konto').get().n, 1);
  assert.deepEqual(pushes, []);
});

test('Rücknahme nur letzter Monat, bucht zurück', async () => {
  P.app.locals.stundenNow = Date.parse('2027-01-05T10:00:00Z');
  const dec = await buero.call('POST', '/api/admin/stunden/freigabe', { month: '2026-12' });
  assert.equal(dec.status, 200, dec.text);
  assert.equal(hours(maxId), 0, 'Dezember ohne Stunden: Grenze vom Konto aufgefüllt');
  assert.equal(lastNote(maxId), 'Dezember 2026: 18:00 h vom Konto');
  assert.equal((await buero.call('DELETE', '/api/admin/stunden/freigabe/2026-11')).status, 409, 'nicht der letzte Monat');
  assert.equal((await buero.call('DELETE', '/api/admin/stunden/freigabe/2026-12')).status, 200);
  assert.equal(hours(maxId), 18);
  assert.equal(lastNote(maxId), 'Freigabe Dezember 2026 zurückgenommen');
  pushes.length = 0;
  const r = await buero.call('DELETE', '/api/admin/stunden/freigabe/2026-11');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { ok: true });
  assert.equal(hours(maxId), 6);
  assert.equal(lastNote(maxId), 'Freigabe November 2026 zurückgenommen');
  assert.deepEqual(pushes.map(p => [p.userId, p.title]), [[maxId, 'Überstunden aktualisiert']]);
  assert.equal((await buero.call('DELETE', '/api/admin/stunden/freigabe/2026-11')).status, 409, 'nicht freigegeben');
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM st_months').get().n, 0);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM st_month_rows').get().n, 0);
  assert.equal(P.db.prepare("SELECT SUM(min) s FROM st_konto WHERE user_id = ? AND probe = 0").get(maxId).s, 0);
  P.app.locals.stundenNow = NOW;
  const put = await max.call('PUT', `/api/me/stunden/${maxEntry}`, { day: '2026-11-08', start: '08:00', end: '21:45', pauseMin: 45, kind: 'sonstiges', label: 'Lager' });
  assert.equal(put.status, 200, put.text);
  const o = (await buero.call('GET', '/api/admin/stunden?month=2026-11')).json;
  assert.equal(o.approved, null);
  assert.equal(o.canApprove, true);
  assert.equal(o.canRevoke, false);
});

test('Warnung über 50 Prozent', async () => {
  assert.equal((await lager(maxId, '2026-11-10', '08:00', '18:45')).status, 200, '10 h nach 45 min gesetzlicher Pause');
  const m = rowOf((await buero.call('GET', '/api/admin/stunden?month=2026-11')).json, maxId);
  assert.equal(m.workedMin, 3720);
  assert.equal(m.deltaMin, 1320);
  assert.ok(m.warnings.includes('ueber50'));
});

test('Probe bei Schalter aus bucht nicht', async () => {
  set('stunden_aktiv', '0');
  set('stunden_test_users', JSON.stringify([maxId]));
  pushes.length = 0;
  const o = (await inhaber.call('GET', '/api/admin/stunden?month=2026-11')).json;
  assert.equal(o.enabled, false);
  assert.deepEqual(o.rows.map(r => r.userId), [maxId], 'nur Testkonten');
  const r = await inhaber.call('POST', '/api/admin/stunden/freigabe', { month: '2026-11', paid: { [maxId]: 2000 } });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { ok: true, probe: true });
  assert.equal(hours(maxId), 6);
  assert.deepEqual(pushes, []);
  const row = P.db.prepare("SELECT * FROM st_month_rows WHERE month = '2026-11'").get();
  assert.deepEqual([row.probe, row.user_id, row.paid_min, row.delta_min, row.balance_after_min], [1, maxId, 2000, 1720, 2080]);
  assert.deepEqual(P.db.prepare('SELECT min, probe FROM st_konto WHERE probe = 1').all(), [{ min: 1720, probe: 1 }]);
  const after = (await inhaber.call('GET', '/api/admin/stunden?month=2026-11')).json;
  assert.equal(after.approved.probe, true);
  assert.equal(rowOf(after, maxId).balanceAfterMin, 2080);
  // Probe-Monat sperrt den Mitarbeiter, der echte Monat bleibt offen.
  assert.equal((await max.call('PUT', `/api/me/stunden/${maxEntry}`, { day: '2026-11-08', start: '08:00', end: '21:45', pauseMin: 45, kind: 'sonstiges', label: 'Lager' })).status, 409);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM st_months WHERE probe = 0').get().n, 0);
});

test('Rechte', async () => {
  // Schalter aus: nur der Inhaber.
  assert.equal((await buero.call('GET', '/api/admin/stunden?month=2026-11')).status, 403);
  assert.equal((await buero.call('GET', `/api/admin/stunden/person/${maxId}?month=2026-11`)).status, 403);
  assert.equal((await buero.call('POST', '/api/admin/stunden/freigabe', { month: '2026-11' })).status, 403);
  assert.equal((await inhaber.call('GET', '/api/admin/stunden?month=2026-11')).status, 200);
  const s = await buero.call('GET', '/api/admin/stunden/status');
  assert.equal(s.status, 200);
  assert.deepEqual(s.json, { visible: false, enabled: false, abrechnung: false, owner: false, testUsers: [], due: null });
  const si = (await inhaber.call('GET', '/api/admin/stunden/status')).json;
  assert.deepEqual(si, { visible: true, enabled: false, abrechnung: false, owner: true, testUsers: [{ id: maxId, name: 'Max Beispiel' }], due: null, probeMonths: 1 });
  // Schalter an: Admins mit Personal, nicht ohne.
  set('stunden_aktiv', '1');
  assert.equal((await buero.call('GET', '/api/admin/stunden?month=2026-11')).status, 200);
  assert.equal((await kasse.call('GET', '/api/admin/stunden?month=2026-11')).status, 403);
  assert.equal((await kasse.call('POST', '/api/admin/stunden/eintrag', { userId: maxId })).status, 403);
  assert.equal((await kasse.call('DELETE', '/api/admin/stunden/freigabe/2026-11')).status, 403);
  assert.equal((await kasse.call('GET', '/api/admin/stunden/status')).json.visible, false);
  assert.equal((await buero.call('GET', '/api/admin/stunden/status')).json.visible, true);
  assert.equal((await max.call('GET', '/api/admin/stunden?month=2026-11')).status, 403);
  assert.equal((await max.call('GET', '/api/admin/stunden/status')).status, 403);
  assert.equal((await buero.call('GET', '/api/admin/stunden?month=2026-13')).status, 400);
});

test('status.due: frühester offener Monat ab dem Start', async () => {
  // Schalter an, Start 2026-11-01, November echt nicht freigegeben (nur Probe): fällig.
  const due = async c => (await c.call('GET', '/api/admin/stunden/status')).json.due;
  assert.equal(await due(buero), '2026-11');
  assert.equal(await due(inhaber), '2026-11');
  assert.equal(await due(kasse), null, 'ohne Freigabe Personal nichts');
  assert.equal((await buero.call('POST', '/api/admin/stunden/freigabe', { month: '2026-11' })).status, 200);
  assert.equal(await due(buero), null, 'Dezember läuft noch');
  P.app.locals.stundenNow = Date.parse('2027-01-05T10:00:00Z');
  assert.equal(await due(buero), '2026-12');
  P.app.locals.stundenNow = Date.parse('2027-03-02T10:00:00Z');
  assert.equal(await due(buero), '2026-12', 'der früheste offene Monat');
  set('stunden_aktiv', '0');
  assert.equal(await due(inhaber), null, 'Schalter aus: nichts fällig');
  set('stunden_aktiv', '1');
  P.app.locals.stundenNow = NOW;
});

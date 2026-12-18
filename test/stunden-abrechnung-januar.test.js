// Stundenerfassung: Dezember über die Abrechnung, am 1. Januar für alle einschalten. Erfundene Personen und Events.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, inhaber, max, maxId, testId, tester;
const pushes = [];
const DEZ = Date.parse('2026-12-18T10:00:00Z');
const JAN = Date.parse('2027-01-01T11:00:00Z');

test.before(async () => {
  P = await startPortal();
  P.app.locals.stundenNow = DEZ;
  P.app.locals.stundenPush = (userId, title) => { pushes.push({ userId, title }); return { gesendet: 1, fehler: 0 }; };
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  maxId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Beispiel');
  testId = P.addUser('tester', 'tester-passwort-12', 'employee', 'Testkonto Beispiel');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE id = ?").run(maxId);
  P.db.prepare('INSERT INTO personal_profiles (user_id, employment) VALUES (?, ?)').run(maxId, 'minijob');
  P.db.prepare("INSERT INTO personal_wages (user_id, valid_from, cents) VALUES (?, '2026-01-01', 1500)").run(maxId);
  P.db.prepare('INSERT INTO overtime_balances (user_id, hours) VALUES (?, 2)').run(maxId);
  // Einteilung am 28.12. ohne Eintrag (in Rentman erfasst, nicht übernommen).
  P.db.prepare(`INSERT INTO ea_events (project_id, number, name, confirmed_seen, first_start, last_start, last_end)
    VALUES ('801', 'P801', 'Feier Beispiel', 1, '2026-12-28T16:00:00Z', '2026-12-28T16:00:00Z', '2026-12-28T22:00:00Z')`).run();
  P.db.prepare("INSERT INTO ea_assignments (project_id, crew_id, start, end) VALUES ('801', '7', '2026-12-28T16:00:00Z', '2026-12-28T22:00:00Z')").run();
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
  max = P.client(); await max.login('max', 'max-passwort-12');
  tester = P.client(); await tester.login('tester', 'tester-passwort-12');
});
test.after(() => P.close());

test('Testkonten sehen bei Abrechnung ohne Schalter nichts', async () => {
  assert.equal((await inhaber.call('PUT', '/api/admin/stunden/testkonten', { userIds: [testId] })).status, 200);
  assert.equal((await tester.call('GET', '/api/me')).json.stunden, true, 'in der Probe sichtbar');
  assert.equal((await inhaber.call('PUT', '/api/admin/stunden/abrechnung', { enabled: true })).status, 200);
  assert.equal((await tester.call('GET', '/api/me')).json.stunden, false);
  assert.equal((await tester.call('GET', '/api/me/stunden')).status, 404);
});

test('Freigabe in der Abrechnung schickt Mitarbeitern keine Push', async () => {
  const e = await inhaber.call('POST', '/api/admin/stunden/eintrag', { userId: maxId, day: '2026-12-10', start: '10:00', end: '14:00', pauseMin: 0, kind: 'sonstiges', label: 'Lager' });
  assert.equal(e.status, 200, e.text);
  P.app.locals.stundenNow = Date.parse('2026-12-31T23:30:00Z');
  try {
    const m = (await inhaber.call('GET', '/api/admin/stunden?month=2026-12')).json;
    const seen = Object.fromEntries(m.rows.map(r => [r.userId, r.workedMin]));
    pushes.length = 0;
    const a = await inhaber.call('POST', '/api/admin/stunden/freigabe', { month: '2026-12', seen });
    assert.equal(a.status, 200, a.text);
    assert.deepEqual(pushes, []);
    assert.ok(P.db.prepare("SELECT 1 FROM st_konto WHERE user_id = ? AND kind = 'freigabe' AND probe = 0").get(maxId), 'gebucht');
    assert.equal((await inhaber.call('DELETE', '/api/admin/stunden/freigabe/2026-12')).status, 200);
    assert.deepEqual(pushes, [], 'auch nicht bei der Rücknahme');
  } finally { P.app.locals.stundenNow = DEZ; }
});

test('Am 1. Januar für alle: Dezember bleibt Sache der Verwaltung', async () => {
  P.app.locals.stundenNow = JAN;
  assert.equal((await inhaber.call('PUT', '/api/admin/stunden/schalter', { enabled: true })).status, 200);
  const me = await max.call('GET', '/api/me/stunden?month=2026-12');
  assert.equal(me.status, 200, me.text);
  assert.deepEqual(me.json.open, [], 'Dezember wird nicht nachgefordert');
  assert.deepEqual(me.json.events, []);
  assert.equal(me.json.locked, true);
  assert.equal(me.json.office, true);
  assert.equal((await max.call('GET', '/api/me/stunden?month=2027-01')).json.office, false);
  assert.equal(me.json.entries[0].locked, true);

  // Dezember-Einträge kann der Mitarbeiter nicht anlegen, ändern oder löschen.
  const id = me.json.entries[0].id;
  const neu = await max.call('POST', '/api/me/stunden', { day: '2026-12-28', start: '17:00', end: '23:00', pauseMin: 0, kind: 'sonstiges', label: 'Feier' });
  assert.equal(neu.status, 409);
  assert.equal(neu.json.error, 'Dezember 2026 rechnet die Verwaltung ab. Bitte melde dich dort.');
  assert.equal((await max.call('PUT', `/api/me/stunden/${id}`, { day: '2026-12-10', start: '10:00', end: '15:00', pauseMin: 0, kind: 'sonstiges', label: 'Lager' })).status, 409);
  assert.equal((await max.call('DELETE', `/api/me/stunden/${id}`)).status, 409);

  // Keine Erinnerung für die Einteilung vom 28.12.
  pushes.length = 0;
  await P.app.locals.stundenReminders.run();
  assert.deepEqual(pushes, []);

  // Der Admin sieht die fehlende Einteilung im Dezember weiter (7 Tage nach dem Ende).
  P.app.locals.stundenNow = Date.parse('2027-01-05T11:00:00Z');
  const m = (await inhaber.call('GET', `/api/admin/stunden/person/${maxId}?month=2026-12`)).json;
  P.app.locals.stundenNow = JAN;
  assert.ok(m.missing.some(x => x.day === '2026-12-28'), JSON.stringify(m.missing));
  // Januar ist offen.
  const jan = await max.call('POST', '/api/me/stunden', { day: '2027-01-01', start: '08:00', end: '10:00', pauseMin: 0, kind: 'sonstiges', label: 'Lager' });
  assert.equal(jan.status, 200, jan.text);
});

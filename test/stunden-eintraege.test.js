// Stundenerfassung, Mitarbeiter: Schalter, Einträge, "Noch eintragen". Erfundene Personen und Events.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, inhaber, max, lisa, maxId, lisaId, entryId;
test.before(async () => {
  P = await startPortal();
  P.app.locals.stundenNow = Date.parse('2026-12-17T10:00:00Z');
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  maxId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Muster');
  lisaId = P.addUser('lisa', 'lisa-passwort-12', 'employee', 'Lisa Beispiel');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE id = ?").run(maxId);
  P.db.prepare("UPDATE users SET rentman_crew_id = '8' WHERE id = ?").run(lisaId);
  P.db.prepare(`INSERT INTO ea_events (project_id, number, name, confirmed_seen, first_start, last_start, last_end)
    VALUES ('501', 'P501', 'Hochzeit Probe', 1, '2026-12-11T14:00:00Z', '2026-12-11T14:00:00Z', '2026-12-11T22:00:00Z')`).run();
  const ins = P.db.prepare('INSERT INTO ea_assignments (project_id, crew_id, start, end) VALUES (?, ?, ?, ?)');
  ins.run('501', '7', '2026-12-11T14:00:00Z', '2026-12-11T22:00:00Z');
  ins.run('501', '8', '2026-12-11T14:00:00Z', '2026-12-11T22:00:00Z');
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
  max = P.client(); await max.login('max', 'max-passwort-12');
  lisa = P.client(); await lisa.login('lisa', 'lisa-passwort-12');
});
test.after(() => P.close());

const set = (k, v) => P.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(k, v);
const body = (o = {}) => ({ day: '2026-12-11', start: '15:30', end: '23:45', pauseMin: 30, kind: 'event', projectId: '501', ...o });

test('/api/me sagt, ob die Stunden sichtbar sind (Schalter aus, Testkonto, Admin)', async () => {
  assert.equal((await max.call('GET', '/api/me')).json.stunden, false);
  set('stunden_test_users', JSON.stringify([maxId]));
  assert.equal((await max.call('GET', '/api/me')).json.stunden, true);
  assert.equal((await lisa.call('GET', '/api/me')).json.stunden, false);
  assert.equal((await inhaber.call('GET', '/api/me')).json.stunden, false);
  set('stunden_test_users', '[]');
});

test('aus: Mitarbeiter bekommt 404, Testkonto sieht alles', async () => {
  assert.equal((await max.call('GET', '/api/me/stunden')).status, 404);
  assert.equal((await max.call('POST', '/api/me/stunden', body())).status, 404);
  assert.equal((await max.call('POST', '/api/me/stunden/ausblenden', { projectId: '501', day: '2026-12-11' })).status, 404);
  assert.equal((await max.call('PUT', '/api/me/stunden/1', body())).status, 404);
  assert.equal((await max.call('DELETE', '/api/me/stunden/1')).status, 404);
  set('stunden_test_users', JSON.stringify([maxId]));
  assert.equal((await max.call('GET', '/api/me/stunden')).status, 200);
  assert.equal((await lisa.call('GET', '/api/me/stunden')).status, 404);
});

test('an: alle Mitarbeiter, Admin-Konto 404', async () => {
  set('stunden_aktiv', '1');
  assert.equal((await lisa.call('GET', '/api/me/stunden')).status, 200);
  assert.equal((await inhaber.call('GET', '/api/me/stunden')).status, 404);
});

test('Noch eintragen zeigt vergangene Einteilung mit geplanter Zeit', async () => {
  const r = await max.call('GET', '/api/me/stunden');
  assert.deepEqual(r.json.open[0], { projectId: '501', day: '2026-12-11', name: 'Hochzeit Probe', start: '15:00', end: '23:00', overdue: false });
  assert.equal(r.json.month, '2026-12');
  assert.equal(r.json.totalMin, 0);
});

test('Eintragen zu Event verschwindet aus Noch eintragen', async () => {
  const r = await max.call('POST', '/api/me/stunden', body());
  assert.equal(r.status, 200, r.text);
  entryId = r.json.id;
  const g = (await max.call('GET', '/api/me/stunden')).json;
  assert.equal(g.entries[0].minutes, 465);
  assert.equal(g.entries[0].start, '15:30');
  assert.equal(g.entries[0].eventName, 'Hochzeit Probe');
  assert.equal(g.entries[0].locked, false);
  assert.deepEqual(g.open, []);
  assert.equal(g.totalMin, 465);
});

test('Sonstiges braucht Text, Event muss eigene Einteilung sein', async () => {
  assert.equal((await max.call('POST', '/api/me/stunden', body({ kind: 'sonstiges', projectId: undefined }))).status, 400);
  assert.equal((await max.call('POST', '/api/me/stunden', body({ projectId: '999' }))).status, 400);
  assert.equal((await max.call('POST', '/api/me/stunden', body({ kind: 'sonstiges', projectId: undefined, label: 'x'.repeat(61) }))).status, 400);
  const ok = await max.call('POST', '/api/me/stunden', body({ kind: 'sonstiges', projectId: undefined, day: '2026-12-14', start: '09:00', end: '12:00', pauseMin: 0, label: 'Lager aufräumen' }));
  assert.equal(ok.status, 200, ok.text);
  assert.equal((await max.call('DELETE', `/api/me/stunden/${ok.json.id}`)).status, 200);
});

test('nicht in der Zukunft', async () => {
  assert.equal((await max.call('POST', '/api/me/stunden', body({ day: '2026-12-18', kind: 'sonstiges', projectId: undefined, label: 'Lager' }))).status, 400);
  assert.equal((await max.call('POST', '/api/me/stunden', body({ day: '2026-12-17', start: '12:00', end: '13:00', pauseMin: 0, kind: 'sonstiges', projectId: undefined, label: 'Lager' }))).status, 400);
});

test('Ausblenden', async () => {
  assert.equal((await lisa.call('GET', '/api/me/stunden')).json.open.length, 1);
  const r = await lisa.call('POST', '/api/me/stunden/ausblenden', { projectId: '501', day: '2026-12-11' });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual((await lisa.call('GET', '/api/me/stunden')).json.open, []);
});

test('Ändern und Löschen im eigenen Eintrag', async () => {
  const r = await max.call('PUT', `/api/me/stunden/${entryId}`, body({ end: '23:00' }));
  assert.equal(r.status, 200, r.text);
  assert.equal((await max.call('GET', '/api/me/stunden')).json.entries[0].minutes, 420);
});

test('fremder Eintrag 404, freigegebener Monat 409', async () => {
  assert.equal((await lisa.call('PUT', `/api/me/stunden/${entryId}`, body())).status, 404);
  assert.equal((await lisa.call('DELETE', `/api/me/stunden/${entryId}`)).status, 404);
  P.db.prepare("INSERT INTO st_months (month, probe, approved_at) VALUES ('2026-12', 0, '2026-12-17T09:00:00Z')").run();
  assert.equal((await max.call('PUT', `/api/me/stunden/${entryId}`, body())).status, 409);
  assert.equal((await max.call('DELETE', `/api/me/stunden/${entryId}`)).status, 409);
  assert.equal((await max.call('POST', '/api/me/stunden', body({ kind: 'sonstiges', projectId: undefined, label: 'Lager' }))).status, 409);
  const g = (await max.call('GET', '/api/me/stunden')).json;
  assert.equal(g.locked, true);
  assert.equal(g.entries[0].locked, true);
});

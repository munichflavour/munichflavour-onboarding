// Stundenerfassung: Stunden auf Events, zu denen man nicht eingeteilt war (kurzfristig eingesprungen).
// Erfundene Personen und Events.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, inhaber, max, maxId;
const event = (id, name, start, end, crew, extra = '') => {
  P.db.prepare(`INSERT INTO ea_events (project_id, number, name, confirmed_seen, first_start, last_start, last_end${extra ? ', cancelled' : ''})
    VALUES (?, ?, ?, 1, ?, ?, ?${extra ? ', 1' : ''})`).run(id, 'P' + id, name, start, start, end);
  for (const c of crew) P.db.prepare('INSERT INTO ea_assignments (project_id, crew_id, start, end) VALUES (?, ?, ?, ?)').run(id, c, start, end);
};
test.before(async () => {
  P = await startPortal();
  P.app.locals.stundenNow = Date.parse('2026-12-17T10:00:00Z');
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  maxId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Muster');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE id = ?").run(maxId);
  event('601', 'Firmenfeier Probe', '2026-12-12T15:00:00Z', '2026-12-12T22:00:00Z', ['7']);
  event('602', 'Geburtstag Probe', '2026-12-13T16:00:00Z', '2026-12-14T01:00:00Z', ['9']);
  event('603', 'Messe Probe', '2026-12-10T08:00:00Z', '2026-12-11T17:00:00Z', ['9']);
  event('604', 'Abgesagt Probe', '2026-12-14T16:00:00Z', '2026-12-14T22:00:00Z', ['9'], 'abgesagt');
  event('605', 'Alt Probe', '2026-10-01T16:00:00Z', '2026-10-01T22:00:00Z', ['9']);
  event('606', 'Morgen Probe', '2026-12-18T16:00:00Z', '2026-12-18T22:00:00Z', ['9']);
  P.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('stunden_test_users', ?)").run(JSON.stringify([maxId]));
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
  max = P.client(); await max.login('max', 'max-passwort-12');
});
test.after(() => P.close());

const body = o => ({ day: '2026-12-13', start: '17:00', end: '23:00', pauseMin: 0, kind: 'event', projectId: '602', ...o });

test('weitere Events: bestätigte, nicht abgesagte Events der letzten 31 Tage, die schon begonnen haben', async () => {
  const r = await max.call('GET', '/api/me/stunden');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.events.map(e => e.projectId), ['602', '603'], 'ohne eigene offene Einteilung, Abgesagtes, Altes und Zukünftiges');
  assert.deepEqual(r.json.events[1], { projectId: '603', name: 'Messe Probe', day: '2026-12-10', lastDay: '2026-12-11' });
});

test('eingesprungen: Eintrag auf ein Event ohne Einteilung geht', async () => {
  const r = await max.call('POST', '/api/me/stunden', body());
  assert.equal(r.status, 200, r.text);
  const list = (await max.call('GET', '/api/me/stunden')).json;
  assert.equal(list.entries.find(e => e.id === r.json.id).eventName, 'Geburtstag Probe');
  assert.ok(list.events.some(e => e.projectId === '602'), 'bleibt wählbar, etwa für einen zweiten Tag');
});

test('mehrtägiges Event: jeder Tag des Events geht, Tage davor und danach nicht', async () => {
  assert.equal((await max.call('POST', '/api/me/stunden', body({ projectId: '603', day: '2026-12-11', start: '09:00', end: '12:00' }))).status, 200);
  const before = await max.call('POST', '/api/me/stunden', body({ projectId: '603', day: '2026-12-09', start: '09:00', end: '12:00' }));
  assert.equal(before.status, 400);
  assert.equal(before.json.error, 'An diesem Tag fand das Event nicht statt.');
  assert.equal((await max.call('POST', '/api/me/stunden', body({ projectId: '603', day: '2026-12-12', start: '09:00', end: '12:00' }))).status, 400);
});

test('abgesagtes oder unbekanntes Event geht nicht', async () => {
  const cancelled = await max.call('POST', '/api/me/stunden', body({ projectId: '604', day: '2026-12-14' }));
  assert.equal(cancelled.status, 400);
  assert.equal(cancelled.json.error, 'Dieses Event gibt es nicht oder es wurde abgesagt.');
  assert.equal((await max.call('POST', '/api/me/stunden', body({ projectId: '999' }))).status, 400);
});

test('Admin sieht die Markierung „nicht eingeteilt“, eigene Einteilung bleibt ohne', async () => {
  assert.equal((await max.call('POST', '/api/me/stunden', body({ projectId: '601', day: '2026-12-12', start: '16:00', end: '23:00', pauseMin: 30 }))).status, 200);
  const r = await inhaber.call('GET', `/api/admin/stunden/person/${maxId}?month=2026-12`);
  assert.equal(r.status, 200, r.text);
  const of = id => r.json.entries.filter(e => e.projectId === id).map(e => e.flags);
  assert.ok(of('602')[0].includes('eingesprungen'));
  assert.ok(of('603')[0].includes('eingesprungen'));
  assert.ok(!of('601')[0].includes('eingesprungen'));
});

test('Admin kann für eine Person auf ein Event ohne Einteilung eintragen', async () => {
  const r = await inhaber.call('POST', '/api/admin/stunden/eintrag', body({ userId: maxId, day: '2026-12-14', start: '00:00', end: '01:00' }));
  assert.equal(r.status, 200, r.text);
});

test('Admin bekommt die Events des Monats zum Nachtragen', async () => {
  const dez = (await inhaber.call('GET', `/api/admin/stunden/person/${maxId}?month=2026-12`)).json;
  assert.deepEqual(dez.events.map(e => e.projectId), ['602', '601', '603'], 'schon begonnen, nicht abgesagt, neueste zuerst');
  const okt = (await inhaber.call('GET', `/api/admin/stunden/person/${maxId}?month=2026-10`)).json;
  assert.deepEqual(okt.events.map(e => e.projectId), ['605']);
});

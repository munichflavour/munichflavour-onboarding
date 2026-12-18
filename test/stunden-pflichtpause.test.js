// Stundenerfassung: Die gesetzliche Pause wird immer abgezogen, mehr Pause bleibt stehen. Erfundene Personen.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, inhaber, max, maxId;
test.before(async () => {
  P = await startPortal();
  P.app.locals.stundenNow = Date.parse('2026-12-17T10:00:00Z');
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  maxId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Muster');
  P.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('stunden_test_users', ?)").run(JSON.stringify([maxId]));
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
  max = P.client(); await max.login('max', 'max-passwort-12');
});
test.after(() => P.close());

const lager = o => ({ kind: 'sonstiges', label: 'Lager', pauseMin: 0, ...o });
const saved = async id => (await max.call('GET', '/api/me/stunden?month=2026-12')).json.entries.find(e => e.id === id);

test('zu wenig Pause: die gesetzliche wird abgezogen', async () => {
  const a = await max.call('POST', '/api/me/stunden', lager({ day: '2026-12-01', start: '09:00', end: '16:00' }));
  assert.equal(a.status, 200, a.text);
  assert.deepEqual([(await saved(a.json.id)).pauseMin, (await saved(a.json.id)).minutes], [30, 390]);
  const b = await max.call('POST', '/api/me/stunden', lager({ day: '2026-12-02', start: '08:00', end: '18:00', pauseMin: 20 }));
  assert.deepEqual([(await saved(b.json.id)).pauseMin, (await saved(b.json.id)).minutes], [45, 555]);
});

test('mehr Pause bleibt, bis 6 Stunden keine Pflicht', async () => {
  const a = await max.call('POST', '/api/me/stunden', lager({ day: '2026-12-03', start: '09:00', end: '16:00', pauseMin: 60 }));
  assert.equal((await saved(a.json.id)).pauseMin, 60);
  const b = await max.call('POST', '/api/me/stunden', lager({ day: '2026-12-04', start: '09:00', end: '15:00' }));
  assert.equal((await saved(b.json.id)).pauseMin, 0);
});

test('auch beim Ändern und beim Admin', async () => {
  const a = await max.call('POST', '/api/me/stunden', lager({ day: '2026-12-05', start: '09:00', end: '12:00' }));
  assert.equal((await max.call('PUT', `/api/me/stunden/${a.json.id}`, lager({ day: '2026-12-05', start: '09:00', end: '19:30' }))).status, 200);
  assert.equal((await saved(a.json.id)).pauseMin, 45);
  const b = await inhaber.call('POST', '/api/admin/stunden/eintrag', lager({ userId: maxId, day: '2026-12-06', start: '10:00', end: '17:00' }));
  assert.equal(b.status, 200, b.text);
  assert.equal((await saved(b.json.id)).pauseMin, 30);
});

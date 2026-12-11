// T4: Überstunden aus Sicht der Mitarbeiter: jeder sieht nur den eigenen Stand und Verlauf (neueste zuerst,
// höchstens 10). Unbekannte IDs und Admins haben kein Überstundenkonto (404).
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, admin, adminId, lisaId, tomId, lisa, tom;
test.before(async () => {
  P = await startPortal();
  adminId = P.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  lisaId = P.addUser('test.lisa', 'pw-lisa-12345');
  tomId = P.addUser('test.tom', 'pw-tom-123456');
  admin = P.client(); await admin.login('chef', 'geheim-passwort-1');
  lisa = P.client(); await lisa.login('test.lisa', 'pw-lisa-12345');
  tom = P.client(); await tom.login('test.tom', 'pw-tom-123456');
});
test.after(() => P.close());

const setHours = (id, hours, note = '') => admin.call('PUT', `/api/admin/employees/${id}/overtime`, { hours, note });

test('ohne Eintrag liefert /api/overtime null', async () => {
  const r = await lisa.call('GET', '/api/overtime');
  assert.equal(r.status, 200);
  assert.equal(r.json, null);
});

test('jeder sieht nur den eigenen Stand und Verlauf, neueste Änderung zuerst', async () => {
  assert.equal((await setHours(lisaId, 1, 'erste')).status, 200);
  assert.equal((await setHours(lisaId, 2.5, 'zweite')).status, 200);
  assert.equal((await setHours(tomId, 7, 'tom')).status, 200);
  const l = (await lisa.call('GET', '/api/overtime')).json;
  assert.equal(l.hours, 2.5);
  assert.deepEqual(l.history.map(h => [h.hours, h.note]), [[2.5, 'zweite'], [1, 'erste']]);
  const t = (await tom.call('GET', '/api/overtime')).json;
  assert.equal(t.hours, 7);
  assert.deepEqual(t.history.map(h => h.hours), [7]);
});

test('Verlauf zeigt höchstens die 10 neuesten Änderungen', async () => {
  for (let i = 1; i <= 12; i++) assert.equal((await setHours(tomId, i * 10)).status, 200);
  const t = (await tom.call('GET', '/api/overtime')).json;
  assert.equal(t.hours, 120);
  assert.equal(t.history.length, 10);
  assert.deepEqual(t.history.map(h => h.hours), [120, 110, 100, 90, 80, 70, 60, 50, 40, 30]);
});

test('unbekannte ID oder Admin: 404, nichts gespeichert', async () => {
  assert.equal((await setHours(99999, 3)).status, 404);
  assert.equal((await setHours(adminId, 3)).status, 404);
  assert.equal(P.db.prepare('SELECT COUNT(*) AS n FROM overtime_history WHERE user_id IN (?, 99999)').get(adminId).n, 0);
  assert.equal((await admin.call('GET', '/api/overtime')).json, null);
});

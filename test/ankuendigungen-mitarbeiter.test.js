// T7: Ankündigungen aus Sicht der Mitarbeiter. Abrufen und Bestätigen wirken nur für die eigene Person,
// Mitarbeiter sehen nicht, wer noch nicht bestätigt hat, und gelöschte Mitarbeiter hinterlassen keine Lesemarken.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, admin, aId, bId, a, b, annId;
test.before(async () => {
  P = await startPortal();
  P.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  aId = P.addUser('test.a', 'pw-test-a-12345', 'employee', 'Testperson A');
  bId = P.addUser('test.b', 'pw-test-b-12345', 'employee', 'Testperson B');
  admin = P.client(); await admin.login('chef', 'geheim-passwort-1');
  a = P.client(); await a.login('test.a', 'pw-test-a-12345');
  b = P.client(); await b.login('test.b', 'pw-test-b-12345');
  annId = (await admin.call('POST', '/api/admin/announcements', { title: 'Testpflicht', body: 'Bitte lesen', requires_confirmation: true })).json.id;
});
test.after(() => P.close());

const reads = userId => P.db.prepare('SELECT announcement_id, confirmed_at FROM announcement_reads WHERE user_id = ?').all(userId);

test('Abrufen markiert nur für die abrufende Person als gesehen', async () => {
  const r = await a.call('GET', '/api/announcements');
  assert.equal(r.status, 200);
  assert.deepEqual(reads(aId).map(x => x.announcement_id), [annId]);
  assert.deepEqual(reads(bId), []);
});

test('Bestätigen gilt nur für die eigene Person, mehrfach ist harmlos', async () => {
  assert.equal((await a.call('POST', `/api/announcements/${annId}/confirm`)).status, 200);
  assert.equal((await a.call('POST', `/api/announcements/${annId}/confirm`)).status, 200);
  assert.ok(reads(aId)[0].confirmed_at);
  assert.equal(reads(aId).length, 1);
  assert.deepEqual(reads(bId), []);
  const mineA = (await a.call('GET', '/api/announcements')).json.find(x => x.id === annId);
  const mineB = (await b.call('GET', '/api/announcements')).json.find(x => x.id === annId);
  assert.equal(mineA.confirmed, true);
  assert.equal(mineB.confirmed, false);
  const adminRow = (await admin.call('GET', '/api/admin/announcements')).json.find(x => x.id === annId);
  assert.deepEqual(adminRow.missing, ['Testperson B']);
});

test('Mitarbeiter sehen keine Namen anderer (kein Feld missing)', async () => {
  const list = (await b.call('GET', '/api/announcements')).json;
  assert.ok(list.length > 0);
  for (const ann of list) {
    assert.equal('missing' in ann, false);
    assert.doesNotMatch(JSON.stringify(ann), /Testperson/);
  }
});

test('unbekannte Ankündigung bestätigen: 404, nichts gespeichert', async () => {
  const before = reads(bId).length;
  assert.equal((await b.call('POST', '/api/announcements/99999/confirm')).status, 404);
  assert.equal(reads(bId).length, before);
});

test('Mitarbeiter löschen entfernt seine Lesemarken', async () => {
  assert.ok(reads(aId).length > 0);
  // Mitarbeiter löscht man erst nach dem Austritt (Personalakte).
  assert.equal((await admin.call('POST', `/api/admin/employees/${aId}/leave`, { date: '2026-01-01' })).status, 200);
  assert.equal((await admin.call('DELETE', `/api/admin/employees/${aId}`)).status, 200);
  assert.deepEqual(reads(aId), []);
  assert.ok(reads(bId).length > 0, 'Lesemarken anderer bleiben');
});

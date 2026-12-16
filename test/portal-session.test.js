const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P;
test.before(async () => { P = await startPortal(); P.addUser('chef', 'chefpass1', 'admin', 'Chef'); });
test.after(() => P.close());

test('gelöschte Mitarbeiter verlieren sofort den Zugang (Codes, Dokumente)', async () => {
  P.addUser('lisa', 'lisapass1');
  const lisa = P.client();
  assert.equal((await lisa.login('lisa', 'lisapass1')).status, 200);
  assert.equal((await lisa.call('GET', '/api/access-codes')).status, 200);
  const admin = P.client();
  await admin.login('chef', 'chefpass1');
  const id = (await admin.call('GET', '/api/admin/employees')).json.find(e => e.username === 'lisa').id;
  // Mitarbeiter löscht man erst nach dem Austritt (Personalakte).
  assert.equal((await admin.call('POST', `/api/admin/employees/${id}/leave`, { date: '2026-01-01' })).status, 200);
  assert.equal((await admin.call('DELETE', `/api/admin/employees/${id}`)).status, 200);
  assert.equal((await lisa.call('GET', '/api/access-codes')).status, 401);
  assert.equal((await lisa.call('GET', '/api/documents')).status, 401);
});

test('zurückgesetztes Passwort meldet alte Sitzungen dieses Mitarbeiters ab', async () => {
  P.addUser('tom', 'tompass12');
  const handy = P.client();
  await handy.login('tom', 'tompass12');
  const admin = P.client();
  await admin.login('chef', 'chefpass1');
  const id = (await admin.call('GET', '/api/admin/employees')).json.find(e => e.username === 'tom').id;
  const reset = await admin.call('POST', `/api/admin/employees/${id}/reset`);
  assert.equal(reset.status, 200);
  assert.equal((await handy.call('GET', '/api/me')).status, 401);
  const neu = P.client();
  assert.equal((await neu.call('POST', '/api/invite/accept', { token: reset.json.invite.token, password: 'neuespass12' })).status, 200);
  assert.equal((await neu.login('tom', 'neuespass12')).status, 200);
  assert.equal((await neu.call('GET', '/api/me')).status, 200);
});


const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P;
test.before(async () => { P = await startPortal(); });
test.after(() => P.close());

test('Startpasswort wird gemeldet, eigenes Passwort ändern beendet andere Sitzungen, diese bleibt', async () => {
  P.addUser('admin', 'admin123', 'admin', 'Admin');
  const pc = P.client(); await pc.login('admin', 'admin123');
  const handy = P.client(); await handy.login('admin', 'admin123');
  assert.equal((await pc.call('GET', '/api/me')).json.weakPassword, true);

  assert.equal((await pc.call('PUT', '/api/me/password', { current: 'falsch', password: 'SehrGeheim42' })).status, 403);
  const kurz = await pc.call('PUT', '/api/me/password', { current: 'admin123', password: 'kurz' });
  assert.equal(kurz.status, 400);
  assert.match(kurz.json.error, /mindestens 10 Zeichen/);
  assert.equal((await pc.call('PUT', '/api/me/password', { current: 'admin123', password: 'SehrGeheim42' })).status, 200);

  const me = await pc.call('GET', '/api/me');
  assert.equal(me.status, 200);
  assert.equal(me.json.weakPassword, false);
  assert.equal((await handy.call('GET', '/api/me')).status, 401);
  assert.equal((await P.client().login('admin', 'admin123')).status, 401);
  assert.equal((await P.client().login('admin', 'SehrGeheim42')).status, 200);
});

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

test('Pflichtwechsel: erneutes Anmelden mit noch offener Sitzung führt zur Seite Neues Passwort, nicht zum Fehler', async () => {
  const id = P.addUser('neu.kollege', 'Startpasswort1', 'employee', 'Neu Kollege');
  P.db.prepare('UPDATE users SET must_change_password = 1 WHERE id = ?').run(id);
  const handy = P.client();
  const first = await handy.login('neu.kollege', 'Startpasswort1');
  assert.equal(first.status, 200);
  assert.equal(first.json.mustChangePassword, true);
  // Seite verlassen, später wieder auf der Anmeldeseite: die alte Sitzung besteht noch
  const again = await handy.login('neu.kollege', 'Startpasswort1');
  assert.equal(again.status, 200, again.text);
  assert.equal(again.json.mustChangePassword, true);
  // Falsches Passwort bleibt ein normaler Anmeldefehler
  assert.equal((await handy.login('neu.kollege', 'falsch')).status, 401);
  // Danach klappt der Wechsel
  const h2 = P.client(); await h2.login('neu.kollege', 'Startpasswort1');
  assert.equal((await h2.call('PUT', '/api/me/password', { current: 'Startpasswort1', password: 'MeinNeuesPasswort9' })).status, 200);
  assert.equal((await h2.call('GET', '/api/me')).json.mustChangePassword, false);
});

test('Startpasswort admin123 erzwingt einen Passwortwechsel, auch für Admins (S1)', async () => {
  P.addUser('chef.start', 'admin123', 'admin', 'Chef Start');
  const c = P.client();
  const login = await c.login('chef.start', 'admin123');
  assert.equal(login.status, 200);
  assert.equal(login.json.mustChangePassword, true);
  const me = await c.call('GET', '/api/me');
  assert.equal(me.status, 200);
  assert.equal(me.json.mustChangePassword, true);
  assert.equal((await c.call('GET', '/api/admin/employees')).status, 403);
  assert.equal((await c.call('GET', '/api/documents')).status, 403);
  assert.equal((await c.call('PUT', '/api/me/password', { current: 'admin123', password: 'EinNeuesPasswort7' })).status, 200);
  assert.equal((await c.call('GET', '/api/me')).json.mustChangePassword, false);
  assert.equal((await c.call('GET', '/api/admin/employees')).status, 200);
  // Mit dem neuen Passwort kein Pflichtwechsel mehr
  const again = await P.client().login('chef.start', 'EinNeuesPasswort7');
  assert.equal(again.json.mustChangePassword, false);
});

// I2: bcrypt liest ohnehin nur 72 Bytes; längere Eingaben werden gar nicht erst verarbeitet.
test('Passwort ändern: über 200 Zeichen wird mit verständlicher Meldung abgelehnt', async () => {
  P.addUser('lang.test', 'Startpasswort9', 'employee', 'Lang Test');
  const c = P.client(); await c.login('lang.test', 'Startpasswort9');
  const neu = await c.call('PUT', '/api/me/password', { current: 'Startpasswort9', password: 'x'.repeat(201) });
  assert.equal(neu.status, 400);
  assert.match(neu.json.error, /höchstens 200 Zeichen/);
  const alt = await c.call('PUT', '/api/me/password', { current: 'x'.repeat(201), password: 'NeuesPasswort12' });
  assert.equal(alt.status, 400);
  assert.equal((await c.call('PUT', '/api/me/password', { current: 'Startpasswort9', password: 'y'.repeat(200) })).status, 200);
});

// M4: Eine Sitzung, die schon vor dem Pflichtwechsel mit dem Startpasswort lief (Markierung in der Datenbank fehlt),
// wird sofort wie ein Pflichtwechsel behandelt, nicht erst beim nächsten Anmelden.
test('laufende Sitzung mit Startpasswort: Pflichtwechsel greift sofort, nach dem Wechsel wieder frei', async () => {
  const id = P.addUser('chef.alt', 'admin123', 'admin', 'Chef Alt');
  const c = P.client(); await c.login('chef.alt', 'admin123');
  P.db.prepare('UPDATE users SET must_change_password = 0 WHERE id = ?').run(id);
  const gesperrt = await c.call('GET', '/api/admin/employees');
  assert.equal(gesperrt.status, 403);
  assert.equal(gesperrt.json.mustChangePassword, true);
  assert.equal((await c.call('GET', '/api/me')).json.mustChangePassword, true, 'Seite Neues Passwort bleibt offen');
  assert.equal((await c.call('PUT', '/api/me/password', { current: 'admin123', password: 'ChefAltNeu123' })).status, 200);
  const me = await c.call('GET', '/api/me');
  assert.equal(me.json.weakPassword, false);
  assert.equal(me.json.mustChangePassword, false);
  assert.equal((await c.call('GET', '/api/admin/employees')).status, 200);
});

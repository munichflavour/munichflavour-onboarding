// Admin-Konten: Admins legen weitere Admins an (Einladungslink wie bei Mitarbeitern), setzen ihr Passwort zurück
// und löschen sie. Niemand löscht sich selbst, das letzte Admin-Konto bleibt. Erfundene Personen.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, chef, chefId;
test.before(async () => {
  P = await startPortal();
  chefId = P.addUser('chef', 'chef-passwort-1', 'admin', 'Chef Beispiel');
  chef = P.client(); await chef.login('chef', 'chef-passwort-1');
});
test.after(() => P.close());

const roleOf = username => P.db.prepare('SELECT role FROM users WHERE username = ?').get(username)?.role;

test('Admin legt ein Admin-Konto an: Einladungslink, Rolle admin, nach dem Link im Admin-Bereich', async () => {
  const r = await chef.call('POST', '/api/admin/employees', { full_name: 'Anna Büro', username: 'anna.buero', role: 'admin' });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.json.invite && r.json.invite.token);
  assert.equal(roleOf('anna.buero'), 'admin');
  const anna = P.client();
  const acc = await anna.call('POST', '/api/invite/accept', { token: r.json.invite.token, password: 'anna-passwort-1' });
  assert.equal(acc.status, 200, acc.text);
  assert.equal(acc.json.role, 'admin');
  assert.equal((await anna.call('GET', '/api/admin/employees')).status, 200, 'neuer Admin darf verwalten');
});

test('ohne Rolle entsteht wie bisher ein Mitarbeiter, eine unbekannte Rolle wird abgelehnt', async () => {
  assert.equal((await chef.call('POST', '/api/admin/employees', { full_name: 'Max Muster', username: 'max.muster' })).status, 200);
  assert.equal(roleOf('max.muster'), 'employee');
  const bad = await chef.call('POST', '/api/admin/employees', { full_name: 'Eva Falsch', username: 'eva.falsch', role: 'superuser' });
  assert.equal(bad.status, 400);
  assert.equal(roleOf('eva.falsch'), undefined);
});

test('Liste enthält Admins und Mitarbeiter mit Rolle, das eigene Konto ist markiert, Admins zuerst', async () => {
  const list = (await chef.call('GET', '/api/admin/employees')).json;
  const me = list.find(u => u.username === 'chef');
  assert.ok(me, 'eigenes Konto steht in der Liste');
  assert.equal(me.role, 'admin');
  assert.equal(me.self, true);
  const max = list.find(u => u.username === 'max.muster');
  assert.equal(max.role, 'employee');
  assert.equal(max.self, false);
  const firstEmployee = list.findIndex(u => u.role === 'employee');
  assert.ok(list.slice(firstEmployee).every(u => u.role === 'employee'), 'erst Admins, dann Mitarbeiter');
  assert.ok(!list.some(u => u.password_hash), 'kein Passwort-Hash in der Liste');
});

test('Passwort eines anderen Admins zurücksetzen: alter Login endet, neuer Link', async () => {
  const id = P.addUser('berta.admin', 'berta-passwort-1', 'admin', 'Berta Admin');
  const berta = P.client(); await berta.login('berta.admin', 'berta-passwort-1');
  const r = await chef.call('POST', `/api/admin/employees/${id}/reset`);
  assert.equal(r.status, 200, r.text);
  assert.ok(r.json.invite.token);
  assert.equal((await berta.call('GET', '/api/me')).status, 401, 'Sitzung endet');
  assert.equal((await P.client().login('berta.admin', 'berta-passwort-1')).status, 401, 'altes Passwort gilt nicht mehr');
});

test('eigenes Passwort lässt sich nicht über die Liste zurücksetzen', async () => {
  const r = await chef.call('POST', `/api/admin/employees/${chefId}/reset`);
  assert.equal(r.status, 400);
  assert.match(r.json.error, /Mein Passwort/);
  assert.equal((await chef.call('GET', '/api/admin/employees')).status, 200, 'bleibt angemeldet');
});

test('eigenes Konto lässt sich nicht löschen', async () => {
  const r = await chef.call('DELETE', `/api/admin/employees/${chefId}`);
  assert.equal(r.status, 400);
  assert.equal(roleOf('chef'), 'admin');
});

test('anderen Admin löschen: Konto und Zugänge weg, seine Sitzung endet', async () => {
  const id = P.addUser('carl.admin', 'carl-passwort-1', 'admin', 'Carl Admin');
  const carl = P.client(); await carl.login('carl.admin', 'carl-passwort-1');
  P.db.prepare('INSERT INTO invites (user_id, token_hash, expires_at) VALUES (?, ?, datetime(\'now\', \'+1 day\'))').run(id, 'x'.repeat(64));
  P.db.prepare('INSERT INTO bt_access (user_id) VALUES (?)').run(id);
  const r = await chef.call('DELETE', `/api/admin/employees/${id}`);
  assert.equal(r.status, 200, r.text);
  assert.equal(roleOf('carl.admin'), undefined);
  assert.equal(P.db.prepare('SELECT COUNT(*) c FROM invites WHERE user_id = ?').get(id).c, 0);
  assert.equal(P.db.prepare('SELECT COUNT(*) c FROM bt_access WHERE user_id = ?').get(id).c, 0);
  assert.equal((await carl.call('GET', '/api/me')).status, 401, 'Sitzung endet');
});

test('es bleibt immer ein Admin-Konto: wer als letzter Admin übrig ist, kann sich nicht löschen', async () => {
  // Wer ein anderes Admin-Konto löscht, ist selbst Admin; zusammen mit "nicht sich selbst" bleibt immer eins übrig.
  const others = P.db.prepare("SELECT id FROM users WHERE role = 'admin' AND username != 'chef'").all();
  for (const { id } of others) assert.equal((await chef.call('DELETE', `/api/admin/employees/${id}`)).status, 200);
  assert.equal(P.db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'admin'").get().c, 1);
  assert.equal((await chef.call('DELETE', `/api/admin/employees/${chefId}`)).status, 400);
  assert.equal(P.db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'admin'").get().c, 1);
});

test('Überstunden bleiben nur für Mitarbeiter, Admins bekommen Admin-Programme', async () => {
  const fritzId = P.addUser('fritz.admin', 'fritz-passwort-1', 'admin', 'Fritz Admin');
  assert.equal((await chef.call('PUT', `/api/admin/employees/${fritzId}/programs`, { programs: ['quatsch'] })).status, 400);
  assert.equal((await chef.call('PUT', `/api/admin/employees/${fritzId}/overtime`, { hours: 3 })).status, 404);
});

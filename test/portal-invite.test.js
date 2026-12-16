const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P;
let admin;
test.before(async () => {
  P = await startPortal();
  P.addUser('chef', 'chefpass12', 'admin', 'Chef');
  admin = P.client();
  await admin.login('chef', 'chefpass12');
});
test.after(() => P.close());

const employee = async (username) => (await admin.call('GET', '/api/admin/employees')).json.find(e => e.username === username);

test('neuer Mitarbeiter ohne Passwort bekommt einen Einladungslink, der einmal gilt und anmeldet', async () => {
  const res = await admin.call('POST', '/api/admin/employees', { full_name: 'Lena Neu', username: 'lena', is_new: false });
  assert.equal(res.status, 200);
  const { token, expiresAt } = res.json.invite;
  assert.match(token, /^[A-Za-z0-9_-]{30,}$/);
  assert.match(expiresAt, /^\d{4}-\d{2}-\d{2} /);

  let lena = await employee('lena');
  assert.equal(lena.password_set, false);
  assert.equal(lena.invite_expires_at, expiresAt);
  // Ohne eigenes Passwort ist keine Anmeldung möglich.
  assert.equal((await P.client().login('lena', '')).status, 400);

  const gast = P.client();
  const info = await gast.call('POST', '/api/invite/info', { token });
  assert.equal(info.status, 200);
  assert.deepEqual(info.json, { fullName: 'Lena Neu', username: 'lena', reset: false });

  const kurz = await gast.call('POST', '/api/invite/accept', { token, password: 'kurz' });
  assert.equal(kurz.status, 400);
  assert.match(kurz.json.error, /mindestens 10 Zeichen/);

  const ok = await gast.call('POST', '/api/invite/accept', { token, password: 'LenasPasswort1' });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.role, 'employee');
  assert.equal((await gast.call('GET', '/api/me')).json.username, 'lena');

  // Zweites Mal: Link verbraucht.
  const again = await P.client().call('POST', '/api/invite/accept', { token, password: 'Anderes12345' });
  assert.equal(again.status, 410);
  assert.match(again.json.error, /abgelaufen oder wurde schon benutzt/);
  assert.equal((await P.client().call('POST', '/api/invite/info', { token })).status, 410);

  assert.equal((await P.client().login('lena', 'LenasPasswort1')).status, 200);
  lena = await employee('lena');
  assert.equal(lena.password_set, true);
  assert.equal(lena.invite_expires_at, null);
});

test('abgelaufener oder unbekannter Link wird abgelehnt', async () => {
  const res = await admin.call('POST', '/api/admin/employees', { full_name: 'Max Alt', username: 'max', is_new: false });
  const { token } = res.json.invite;
  P.db.prepare("UPDATE invites SET expires_at = datetime('now', '-1 minute')").run();
  assert.equal((await P.client().call('POST', '/api/invite/info', { token })).status, 410);
  assert.equal((await P.client().call('POST', '/api/invite/accept', { token, password: 'MaxPasswort12' })).status, 410);
  assert.equal((await P.client().call('POST', '/api/invite/info', { token: 'gibtesnicht' })).status, 410);
  const max = await employee('max');
  assert.equal(max.invite_expires_at, null);
  assert.equal(max.password_set, false);
});

test('Admin setzt ein Passwort zurück: altes gilt nicht mehr, Sitzungen enden, neuer Link', async () => {
  P.addUser('tom', 'tompasswort1', 'employee', 'Tom');
  const handy = P.client();
  await handy.login('tom', 'tompasswort1');
  const id = (await employee('tom')).id;

  const res = await admin.call('POST', `/api/admin/employees/${id}/reset`);
  assert.equal(res.status, 200);
  assert.equal((await handy.call('GET', '/api/me')).status, 401);
  assert.equal((await P.client().login('tom', 'tompasswort1')).status, 401);

  const info = await P.client().call('POST', '/api/invite/info', { token: res.json.invite.token });
  assert.equal(info.json.reset, true);

  // Ein zweiter Link macht den ersten ungültig.
  const second = await admin.call('POST', `/api/admin/employees/${id}/reset`);
  assert.equal((await P.client().call('POST', '/api/invite/info', { token: res.json.invite.token })).status, 410);
  assert.equal((await P.client().call('POST', '/api/invite/accept', { token: second.json.invite.token, password: 'TomNeu123456' })).status, 200);
  assert.equal((await P.client().login('tom', 'TomNeu123456')).status, 200);
});

test('Zurücksetzen nur durch Admins und nicht fürs eigene Konto; Admin kann kein Passwort mehr direkt setzen', async () => {
  const chefId = P.db.prepare("SELECT id FROM users WHERE username = 'chef'").get().id;
  assert.equal((await admin.call('POST', `/api/admin/employees/${chefId}/reset`)).status, 400, 'eigenes Konto: Mein Passwort');
  P.addUser('ina', 'inapasswort1', 'employee', 'Ina');
  const ina = P.client();
  await ina.login('ina', 'inapasswort1');
  const id = (await employee('ina')).id;
  assert.equal((await ina.call('POST', `/api/admin/employees/${id}/reset`)).status, 403);
  assert.equal((await admin.call('PUT', `/api/admin/employees/${id}`, { full_name: 'Ina', password: 'vomAdmin12345' })).status, 200);
  assert.equal((await P.client().login('ina', 'vomAdmin12345')).status, 401);
  assert.equal((await P.client().login('ina', 'inapasswort1')).status, 200);
});

test('Mitarbeiter ändert sein Passwort selbst', async () => {
  P.addUser('olga', 'olgapasswort1', 'employee', 'Olga');
  const olga = P.client();
  await olga.login('olga', 'olgapasswort1');
  assert.equal((await olga.call('PUT', '/api/me/password', { current: 'olgapasswort1', password: 'OlgaNeu123456' })).status, 200);
  assert.equal((await P.client().login('olga', 'OlgaNeu123456')).status, 200);
});

test('Einladungslink: Seite lädt theme.js und ist ohne Anmeldung erreichbar', async () => {
  const page = await P.client().call('GET', '/passwort.html');
  assert.equal(page.status, 200);
  assert.match(page.text, /<script src="\/js\/theme\.js"><\/script>\s*<link rel="stylesheet" href="\/css\/style\.css">/);
});

test('Pflichtwechsel: markierter Mitarbeiter kommt nur an Konto-Funktionen, bis er ein neues Passwort vergibt', async () => {
  const id = P.addUser('paul', 'paul1999', 'employee', 'Paul');
  P.db.prepare('UPDATE users SET must_change_password = 1 WHERE id = ?').run(id);
  const paul = P.client();
  const login = await paul.login('paul', 'paul1999');
  assert.equal(login.status, 200);
  assert.equal(login.json.mustChangePassword, true);
  assert.equal((await paul.call('GET', '/api/me')).json.mustChangePassword, true);
  const blocked = await paul.call('GET', '/api/documents');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.json.mustChangePassword, true);
  assert.equal((await paul.call('GET', '/buchhaltung/scan')).status, 302);

  assert.equal((await paul.call('PUT', '/api/me/password', { current: 'paul1999', password: 'paul1999' })).status, 400);
  assert.equal((await paul.call('PUT', '/api/me/password', { current: 'paul1999', password: 'PaulNeu12345' })).status, 200);
  assert.equal((await paul.call('GET', '/api/me')).json.mustChangePassword, false);
  assert.equal((await paul.call('GET', '/api/documents')).status, 200);
  const again = await P.client().login('paul', 'PaulNeu12345');
  assert.equal(again.json.mustChangePassword, false);
});

test('Pflichtwechsel per Link erledigt: Einladung oder Zurücksetzen hebt die Markierung auf', async () => {
  const id = P.addUser('rita', 'rita1990', 'employee', 'Rita');
  P.db.prepare('UPDATE users SET must_change_password = 1 WHERE id = ?').run(id);
  const reset = await admin.call('POST', `/api/admin/employees/${id}/reset`);
  const rita = P.client();
  assert.equal((await rita.call('POST', '/api/invite/accept', { token: reset.json.invite.token, password: 'RitaNeu123456' })).status, 200);
  assert.equal((await rita.call('GET', '/api/me')).json.mustChangePassword, false);
  assert.equal((await rita.call('GET', '/api/documents')).status, 200);
});

test('Pflichtwechsel-Seite lädt theme.js im Kopf', async () => {
  const page = await P.client().call('GET', '/neues-passwort.html');
  assert.equal(page.status, 200);
  assert.match(page.text, /<script src="\/js\/theme\.js"><\/script>\s*<link rel="stylesheet" href="\/css\/style\.css">/);
});

test('Passwort zurücksetzen löscht die Push-Abos des Mitarbeiters, andere bleiben (S4)', async () => {
  const id = P.addUser('push.eins', 'pusheinspw1', 'employee', 'Push Eins');
  const other = P.addUser('push.zwei', 'pushzweipw1', 'employee', 'Push Zwei');
  const add = P.db.prepare('INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)');
  add.run(id, 'https://fcm.googleapis.com/fcm/send/eins-1', 'k', 'a');
  add.run(id, 'https://fcm.googleapis.com/fcm/send/eins-2', 'k', 'a');
  add.run(other, 'https://fcm.googleapis.com/fcm/send/zwei-1', 'k', 'a');
  assert.equal((await admin.call('POST', `/api/admin/employees/${id}/reset`)).status, 200);
  const count = uid => P.db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?').get(uid).n;
  assert.equal(count(id), 0);
  assert.equal(count(other), 1);
});

// Q16: Beim Löschen eines Mitarbeiters verschwinden auch seine Einladungen (benutzte und offene).
test('Mitarbeiter löschen entfernt auch seine Einladungen', async () => {
  const res = await admin.call('POST', '/api/admin/employees', { full_name: 'Testperson Weg', username: 'test.weg', is_new: false });
  const id = (await employee('test.weg')).id;
  assert.equal((await P.client().call('POST', '/api/invite/accept', { token: res.json.invite.token, password: 'TestWeg123456' })).status, 200);
  await admin.call('POST', `/api/admin/employees/${id}/reset`);
  assert.equal(P.db.prepare('SELECT COUNT(*) AS n FROM invites WHERE user_id = ?').get(id).n, 2);
  // Mitarbeiter löscht man erst nach dem Austritt (Personalakte).
  assert.equal((await admin.call('POST', `/api/admin/employees/${id}/leave`, { date: '2026-01-01' })).status, 200);
  assert.equal((await admin.call('DELETE', `/api/admin/employees/${id}`)).status, 200);
  assert.equal(P.db.prepare('SELECT COUNT(*) AS n FROM invites WHERE user_id = ?').get(id).n, 0);
});

// I2: Obergrenze auch beim Passwort aus dem Einladungslink; der Link bleibt danach gültig.
test('Einladung annehmen: Passwort über 200 Zeichen wird abgelehnt, Link bleibt gültig', async () => {
  const res = await admin.call('POST', '/api/admin/employees', { full_name: 'Test Lang', username: 'test.lang', is_new: false });
  const { token } = res.json.invite;
  const lang = await P.client().call('POST', '/api/invite/accept', { token, password: 'z'.repeat(201) });
  assert.equal(lang.status, 400);
  assert.match(lang.json.error, /höchstens 200 Zeichen/);
  assert.equal((await P.client().call('POST', '/api/invite/accept', { token, password: 'TestLang12345' })).status, 200);
});

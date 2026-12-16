// Programm-Freigaben für Admins: Der Inhaber (Entwickler-Admin aus PORTAL_ENTWICKLER) legt fest, welche der fünf
// Programme (Anfragen, Catering, Kartengenerator, Buchhaltung, Finanzen) ein anderes Admin-Konto sieht. Nur er verwaltet
// Admin-Konten. Solange es kein Inhaber-Konto gibt, darf das jeder Admin (sonst ließe sich niemand anlegen).
// Erfundene Personen.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const webpush = require('web-push');
const { startPortal } = require('./portal-helpers');

const sent = [];
const realSend = webpush.sendNotification;
let P, chef, chefId, inhaber, inhaberId;
test.before(async () => {
  webpush.sendNotification = (sub) => { sent.push(sub.endpoint); return Promise.resolve({}); };
  P = await startPortal();
  chefId = P.addUser('chef', 'chef-passwort-1', 'admin', 'Chef Beispiel');
  chef = P.client(); await chef.login('chef', 'chef-passwort-1');
});
test.after(() => { webpush.sendNotification = realSend; return P.close(); });

const ALLE = ['anfragen', 'buchhaltung', 'catering', 'finanzen', 'karten'];
// Personal gibt es nur ausdrücklich (oder für den, der Admin-Konten verwaltet), siehe test/personal-rechte.test.js.
const ALLE_MIT_PERSONAL = [...ALLE, 'personal'];
const me = async c => (await c.call('GET', '/api/me')).json;

test('ohne Inhaber-Konto verwaltet jeder Admin Admins, und Admins sehen alle Programme', async () => {
  const m = await me(chef);
  assert.equal(m.manageAdmins, true);
  assert.deepEqual([...m.programs].sort(), ALLE_MIT_PERSONAL);
  const r = await chef.call('POST', '/api/admin/employees', { full_name: 'Inhaber Beispiel', username: 'inhaber', role: 'admin' });
  assert.equal(r.status, 200, r.text);
  inhaberId = r.json.id;
  inhaber = P.client();
  assert.equal((await inhaber.call('POST', '/api/invite/accept', { token: r.json.invite.token, password: 'inhaber-passwort-1' })).status, 200);
});

test('sobald es den Inhaber gibt, verwaltet nur er Admin-Konten', async () => {
  assert.equal((await me(chef)).manageAdmins, false);
  assert.equal((await me(inhaber)).manageAdmins, true);
  const neu = await chef.call('POST', '/api/admin/employees', { full_name: 'Zweiter Admin', username: 'zweiter.admin', role: 'admin' });
  assert.equal(neu.status, 403);
  assert.equal((await chef.call('POST', `/api/admin/employees/${inhaberId}/reset`)).status, 403);
  assert.equal((await chef.call('DELETE', `/api/admin/employees/${inhaberId}`)).status, 403);
  assert.equal((await chef.call('PUT', `/api/admin/employees/${inhaberId}`, { full_name: 'Anders' })).status, 403);
  assert.equal(P.db.prepare('SELECT full_name FROM users WHERE id = ?').get(inhaberId).full_name, 'Inhaber Beispiel');
  // Mitarbeiter verwaltet der Chef weiter, und den eigenen Namen ändert er selbst.
  assert.equal((await chef.call('POST', '/api/admin/employees', { full_name: 'Mia Muster', username: 'mia.muster', is_new: false })).status, 200);
  assert.equal((await chef.call('PUT', `/api/admin/employees/${chefId}`, { full_name: 'Chef Neu' })).status, 200);
});

test('Inhaber schränkt die Programme eines Admins ein; der Admin sieht nur noch diese', async () => {
  const r = await inhaber.call('PUT', `/api/admin/employees/${chefId}/programs`, { programs: ['karten', 'anfragen'] });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual([...r.json.programs].sort(), ['anfragen', 'karten']);
  assert.deepEqual([...(await me(chef)).programs].sort(), ['anfragen', 'karten']);
  const list = (await inhaber.call('GET', '/api/admin/employees')).json;
  assert.deepEqual([...list.find(u => u.id === chefId).programs].sort(), ['anfragen', 'karten']);
  assert.equal(list.find(u => u.id === inhaberId).owner, true, 'Inhaber-Zeile ist markiert, damit niemand sie einschränken will');
  assert.equal((await chef.call('GET', '/api/admin/employees')).json.some(u => 'owner' in u), false, 'andere Admins sehen das nicht');
});

test('unbekannte Programme, der Inhaber selbst und Freigaben durch andere Admins werden abgelehnt', async () => {
  assert.equal((await inhaber.call('PUT', `/api/admin/employees/${chefId}/programs`, { programs: ['betrieb'] })).status, 400);
  assert.equal((await inhaber.call('PUT', `/api/admin/employees/${inhaberId}/programs`, { programs: ['karten'] })).status, 400);
  assert.equal((await chef.call('PUT', `/api/admin/employees/${chefId}/programs`, { programs: ALLE })).status, 403);
  assert.deepEqual([...(await me(chef)).programs].sort(), ['anfragen', 'karten']);
  assert.deepEqual([...(await me(inhaber)).programs].sort(), ALLE_MIT_PERSONAL, 'Inhaber sieht immer alles');
});

test('gesperrte Programme sind auch über die Adresse zu: Catering, Anfragen, Kartengenerator', async () => {
  await inhaber.call('PUT', `/api/admin/employees/${chefId}/programs`, { programs: ['karten'] });
  assert.equal((await chef.call('GET', '/api/catering/status')).status, 403);
  const page = await chef.call('GET', '/catering/');
  assert.equal(page.status, 403);
  assert.match(page.text, /Catering-Kalkulator/);
  assert.equal((await chef.call('GET', '/api/anfragen/count')).status, 403);
  assert.equal((await chef.call('GET', '/anfragen/')).status, 403);
  assert.notEqual((await chef.call('GET', '/karten/')).status, 403, 'Kartengenerator ist freigegeben');
  await inhaber.call('PUT', `/api/admin/employees/${chefId}/programs`, { programs: ['anfragen'] });
  assert.equal((await chef.call('GET', '/api/anfragen/count')).status, 200);
  assert.equal((await chef.call('GET', '/karten/')).status, 403);
});

test('Inhaber legt einen Admin gleich mit Freigaben an', async () => {
  const r = await inhaber.call('POST', '/api/admin/employees', { full_name: 'Bea Büro', username: 'bea.buero', role: 'admin', programs: ['buchhaltung'] });
  assert.equal(r.status, 200, r.text);
  const bea = (await inhaber.call('GET', '/api/admin/employees')).json.find(u => u.username === 'bea.buero');
  assert.deepEqual(bea.programs, ['buchhaltung']);
  assert.equal((await inhaber.call('POST', '/api/admin/employees', { full_name: 'X', username: 'x.admin', role: 'admin', programs: ['quatsch'] })).status, 400);
});

test('Mitteilungen eines Programms gehen nur an Admins, die es sehen dürfen', async () => {
  const sub = (id, ep) => P.db.prepare('INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)').run(id, ep, 'k', 'a');
  sub(chefId, 'https://push.example/chef');
  sub(inhaberId, 'https://push.example/inhaber');
  await inhaber.call('PUT', `/api/admin/employees/${chefId}/programs`, { programs: ['karten'] });
  sent.length = 0;
  await P.push.sendPushToAdmins('Neue Anfrage', 'B', '/anfragen/', 'anfragen');
  assert.deepEqual(sent, ['https://push.example/inhaber']);
  sent.length = 0;
  await P.push.sendPushToAdmins('Rechnung', 'B', '/admin.html');
  assert.deepEqual(sent.sort(), ['https://push.example/chef', 'https://push.example/inhaber'], 'ohne Programm an alle Admins');
});

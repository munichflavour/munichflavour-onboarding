// Personalakte: Freigabe „Personal“. Der Inhaber sieht sie immer, andere Admins nur, wenn sie ausdrücklich freigegeben ist
// (auch Admins mit admin_programs = NULL, die sonst alle Programme sehen). Erfundene Personen.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startPortal } = require('./portal-helpers');

let P, inhaber, chef, chefId, buero, bueroId;
test.before(async () => {
  P = await startPortal();
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  chefId = P.addUser('chef', 'chef-passwort-1', 'admin', 'Chef Beispiel');
  bueroId = P.addUser('buero', 'buero-passwort-1', 'admin', 'Büro Beispiel');
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
  chef = P.client(); await chef.login('chef', 'chef-passwort-1');
  buero = P.client(); await buero.login('buero', 'buero-passwort-1');
});
test.after(() => P.close());

const programs = async c => (await c.call('GET', '/api/me')).json.programs;

test('Tabellen, Spalten und Upload-Ordner der Personalakte gibt es nach dem Start', () => {
  const tables = P.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(t => t.name);
  for (const t of ['personal_profiles', 'personal_wages', 'personal_docs', 'personal_log', 'personal_push']) assert.ok(tables.includes(t), t);
  const cols = P.db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  assert.ok(cols.includes('is_new'));
  assert.ok(cols.includes('left_at'));
  assert.ok(fs.existsSync(path.join(P.dir, 'uploads', 'personal')));
});

test('der Inhaber hat Personal immer', async () => {
  assert.ok((await programs(inhaber)).includes('personal'));
});

test('ein Admin mit allen Programmen (NULL) hat Personal nicht', async () => {
  const list = await programs(chef);
  assert.ok(list.includes('buchhaltung'));
  assert.ok(!list.includes('personal'));
});

test('der Inhaber gibt Personal frei, dann hat der Admin es', async () => {
  const r = await inhaber.call('PUT', `/api/admin/employees/${bueroId}/programs`, { programs: ['personal', 'karten'] });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual([...(await programs(buero))].sort(), ['karten', 'personal']);
  assert.ok(!(await programs(chef)).includes('personal'));
  assert.equal(chefId > 0, true);
});

// „Projekte (Test)“ (die erste Rentman-Ablösung im Portal) ist entfernt: Auch der Inhaber bekommt weder die Kachel
// noch die Seiten oder Routen. Seine Inhaber-Rechte (alle Programme, Admin-Konten verwalten) bleiben. Erfundene Personen.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startPortal } = require('./portal-helpers');

let P, inhaber, inhaberId;
test.before(async () => {
  P = await startPortal();
  inhaberId = P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
});
test.after(() => P.close());

test('Inhaber bekommt keine Kachel Projekte (Test) mehr, behält aber seine Rechte', async () => {
  const me = (await inhaber.call('GET', '/api/me')).json;
  assert.equal(me.extraPrograms, undefined);
  assert.equal(me.manageAdmins, true);
  assert.deepEqual([...me.programs].sort(), ['anfragen', 'buchhaltung', 'catering', 'finanzen', 'karten', 'personal']);
});

test('Seiten und Routen des Bereichs gibt es auch für den Inhaber nicht mehr', async () => {
  for (const url of ['/betrieb/', '/betrieb/projekte.html', '/api/betrieb/status', '/api/betrieb/projekte']) {
    assert.equal((await inhaber.call('GET', url)).status, 404, url);
  }
});

test('ein frisches Portal legt keine Tabellen des Bereichs mehr an', () => {
  const t = P.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'bt\\_%' ESCAPE '\\'").all();
  assert.deepEqual(t, []);
});

test('Konto löschen klappt ohne die Tabellen des Bereichs', async () => {
  const id = P.addUser('erika.test', 'erika-passwort-1', 'employee', 'Erika Test');
  assert.equal((await inhaber.call('POST', `/api/admin/employees/${id}/leave`, { date: '2026-01-01' })).status, 200);
  assert.equal((await inhaber.call('DELETE', `/api/admin/employees/${id}`)).status, 200);
});

test('der Code des Bereichs ist weg', () => {
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'modules', 'betrieb')), false);
});

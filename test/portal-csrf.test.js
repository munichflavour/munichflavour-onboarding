// T2: CSRF-Schutz des Portals. Ändernde Anfragen brauchen einen Origin (oder Referer) vom eigenen Host,
// sonst 403 und es ändert sich nichts. Lesende Anfragen (GET) bleiben frei.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, admin;
test.before(async () => {
  P = await startPortal();
  P.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  admin = P.client(); await admin.login('chef', 'geheim-passwort-1');
});
test.after(() => P.close());

const pushSetting = () => (P.db.prepare("SELECT value FROM settings WHERE key = 'push_enabled'").get() || {}).value;
const FREMD = [
  ['ohne Origin und Referer', { origin: null }],
  ['fremder Origin', { origin: 'https://evil.example' }],
  ['Origin "null"', { origin: 'null' }],
  ['kaputter Origin', { origin: 'kein-gueltiger-wert' }],
  ['fremder Referer ohne Origin', { origin: null, headers: { referer: 'https://evil.example/seite' } }],
];

test('Mitarbeiter löschen aus fremder Herkunft: 403, Mitarbeiter bleibt', async () => {
  const id = P.addUser('test.csrf', 'pw-csrf-12345');
  for (const [name, extra] of FREMD) {
    const r = await admin.call('DELETE', `/api/admin/employees/${id}`, undefined, extra);
    assert.equal(r.status, 403, name);
  }
  assert.ok(P.db.prepare('SELECT id FROM users WHERE id = ?').get(id), 'Mitarbeiter noch da');
});

test('Einstellungen ändern aus fremder Herkunft: 403, Einstellung bleibt', async () => {
  assert.equal((await admin.call('PUT', '/api/admin/settings', { pushEnabled: true })).status, 200);
  for (const [name, extra] of FREMD) {
    const r = await admin.call('PUT', '/api/admin/settings', { pushEnabled: false }, extra);
    assert.equal(r.status, 403, name);
  }
  assert.equal(pushSetting(), 'true');
});

test('passender Referer ohne Origin geht durch', async () => {
  const r = await admin.call('PUT', '/api/admin/settings', { pushEnabled: false }, { origin: null, headers: { referer: P.base + '/admin.html' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(pushSetting(), 'false');
});

test('GET ohne Origin bleibt frei', async () => {
  const r = await admin.call('GET', '/api/admin/settings', undefined, { origin: null });
  assert.equal(r.status, 200);
  assert.equal(r.json.pushEnabled, false);
});

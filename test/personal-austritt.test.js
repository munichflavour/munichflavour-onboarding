// Personalakte: „Neu im Team“ beim Anlegen, Ausgeschieden statt Löschen, endgültiges Löschen nur durch den Inhaber.
// Erfundene Personen.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startPortal } = require('./portal-helpers');
const { autoMatch } = require('../modules/eventabschluss/sync');

let P, inhaber, chef, maId;
test.before(async () => {
  P = await startPortal();
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  P.addUser('chef', 'chef-passwort-1', 'admin', 'Chef Beispiel');
  maId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Muster');
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
  chef = P.client(); await chef.login('chef', 'chef-passwort-1');
});
test.after(() => P.close());

test('Mitarbeiter anlegen verlangt die Auswahl Neu im Team oder Schon länger dabei', async () => {
  const ohne = await chef.call('POST', '/api/admin/employees', { full_name: 'Erika Beispiel', username: 'erika' });
  assert.equal(ohne.status, 400);
  assert.match(ohne.json.error, /Neu im Team/);
  const neu = await chef.call('POST', '/api/admin/employees', { full_name: 'Erika Beispiel', username: 'erika', is_new: true });
  assert.equal(neu.status, 200, neu.text);
  assert.equal(P.db.prepare('SELECT is_new FROM users WHERE id = ?').get(neu.json.id).is_new, 1);
  const alt = await chef.call('POST', '/api/admin/employees', { full_name: 'Moritz Beispiel', username: 'moritz', is_new: false });
  assert.equal(P.db.prepare('SELECT is_new FROM users WHERE id = ?').get(alt.json.id).is_new, 0);
  // Admin-Konten brauchen die Auswahl nicht.
  assert.equal((await inhaber.call('POST', '/api/admin/employees', { full_name: 'Büro Beispiel', username: 'buero', role: 'admin' })).status, 200);
});

test('aktive Mitarbeiter lassen sich nicht löschen, erst nach dem Austritt und nur vom Inhaber', async () => {
  const r = await inhaber.call('DELETE', `/api/admin/employees/${maId}`);
  assert.equal(r.status, 409);
  assert.match(r.json.error, /ausgeschieden/);
});

test('Austritt: laufende Sitzung endet, Anmeldung gesperrt, Push-Abos weg, Rentman-Zuordnung bleibt für vergangene Einsätze', async () => {
  const ma = P.client();
  assert.equal((await ma.login('max', 'max-passwort-12')).status, 200);
  P.db.prepare("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, 'https://fcm.googleapis.com/x', 'k', 'a')").run(maId);
  P.db.prepare("UPDATE users SET rentman_crew_id = 'c1' WHERE id = ?").run(maId);
  assert.equal((await chef.call('POST', `/api/admin/employees/${maId}/leave`, {})).status, 400, 'Datum fehlt');
  assert.equal((await chef.call('POST', `/api/admin/employees/${maId}/leave`, { date: '2999-01-01' })).status, 400, 'nicht in der Zukunft');
  assert.equal((await chef.call('POST', `/api/admin/employees/${maId}/leave`, { date: '2026-11-30' })).status, 200);
  assert.equal((await ma.call('GET', '/api/me')).status, 401);
  const again = await P.client().login('max', 'max-passwort-12');
  assert.equal(again.status, 403);
  assert.match(again.json.error, /beendet/);
  const u = P.db.prepare('SELECT left_at, rentman_crew_id FROM users WHERE id = ?').get(maId);
  assert.equal(u.left_at, '2026-11-30');
  assert.equal(u.rentman_crew_id, 'c1');
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM push_subscriptions WHERE user_id = ?').get(maId).n, 0);
  assert.equal((await chef.call('POST', `/api/admin/employees/${maId}/reset`)).status, 409, 'kein neuer Zugang für Ehemalige');
  const list = (await chef.call('GET', '/api/admin/employees')).json;
  assert.equal(list.find(x => x.id === maId).left_at, '2026-11-30');
});

test('Rentman ordnet Ehemalige nicht automatisch zu', () => {
  P.db.prepare("INSERT OR REPLACE INTO ea_crew (id, name) VALUES ('c1', 'Max Muster')").run();
  P.db.prepare('UPDATE users SET rentman_crew_id = NULL WHERE id = ?').run(maId);
  autoMatch(P.db);
  assert.equal(P.db.prepare('SELECT rentman_crew_id FROM users WHERE id = ?').get(maId).rentman_crew_id, null);
});

test('Wieder aktivieren erlaubt die Anmeldung wieder', async () => {
  assert.equal((await chef.call('POST', `/api/admin/employees/${maId}/reactivate`)).status, 200);
  assert.equal((await P.client().login('max', 'max-passwort-12')).status, 200);
  const log = P.db.prepare('SELECT text FROM personal_log WHERE user_id = ? ORDER BY id').all(maId).map(l => l.text);
  assert.ok(log.some(t => /Ausgeschieden zum 30\.11\.2026/.test(t)));
  assert.ok(log.some(t => /Wieder aktiv/.test(t)));
});

test('endgültig löschen: nur der Inhaber, nur Ehemalige, Personaldaten und Dateien weg', async () => {
  const f = new FormData();
  f.append('kind', 'fragebogen');
  f.append('file', new Blob(['%PDF-1.4'], { type: 'application/pdf' }), 'bogen.pdf');
  const up = await inhaber.call('POST', `/api/admin/personal/${maId}/docs`, f);
  assert.equal(up.status, 200, up.text);
  const stored = P.db.prepare('SELECT stored_name FROM personal_docs WHERE id = ?').get(up.json.id).stored_name;
  await chef.call('POST', `/api/admin/employees/${maId}/leave`, { date: '2026-12-01' });
  assert.equal((await chef.call('DELETE', `/api/admin/employees/${maId}`)).status, 403, 'nur der Inhaber');
  assert.equal((await inhaber.call('DELETE', `/api/admin/employees/${maId}`)).status, 200);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM users WHERE id = ?').get(maId).n, 0);
  for (const t of ['personal_docs', 'personal_log', 'personal_profiles', 'personal_wages']) {
    assert.equal(P.db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE user_id = ?`).get(maId).n, 0, t);
  }
  assert.ok(!fs.existsSync(path.join(P.dir, 'uploads', 'personal', stored)));
});

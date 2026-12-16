// Personalakte: Funde der Abschlussprüfung. Ehemalige zählen in Ankündigungen nicht, erzeugen keinen falschen
// Rentman-Hinweis, unmögliche Austrittsdaten, Umlaute in Dateinamen, Push nur bei echter Zustellung gemerkt.
// Erfundene Personen.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

const H = 3600 * 1000;
const iso = ms => new Date(ms).toISOString();
let P, inhaber, maxId, erikaId;
test.before(async () => {
  P = await startPortal();
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  maxId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Muster');
  erikaId = P.addUser('erika', 'erika-passwort-1', 'employee', 'Erika Beispiel');
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
});
test.after(() => P.close());

test('Austrittsdatum, das es nicht gibt, wird abgelehnt', async () => {
  const r = await inhaber.call('POST', `/api/admin/employees/${maxId}/leave`, { date: '2026-02-31' });
  assert.equal(r.status, 400);
  assert.equal(P.db.prepare('SELECT left_at FROM users WHERE id = ?').get(maxId).left_at, null);
});

test('Ehemalige zählen bei Ankündigungen nicht mit und fehlen nicht bei der Bestätigung', async () => {
  P.db.prepare("INSERT INTO announcements (title, body, requires_confirmation) VALUES ('Pflicht', 'Bitte lesen', 1)").run();
  assert.equal((await inhaber.call('POST', `/api/admin/employees/${maxId}/leave`, { date: '2026-12-01' })).status, 200);
  const list = (await inhaber.call('GET', '/api/admin/announcements')).json;
  const a = list.find(x => x.title === 'Pflicht');
  assert.equal(a.totalEmployees, 1);
  assert.deepEqual(a.missing, ['Erika Beispiel']);
});

test('Rentman: Ehemalige mit vergangenen Einsätzen erzeugen keinen Hinweis ohne App-Konto, noch eingeplante schon', async () => {
  // Max (ausgeschieden) war mit Crew c1 verbunden und hat vor 3 Tagen gearbeitet.
  P.db.prepare("INSERT OR REPLACE INTO ea_crew (id, name) VALUES ('c1', 'Max Muster')").run();
  P.db.prepare("UPDATE users SET left_at = NULL WHERE id = ?").run(maxId);
  P.db.prepare("UPDATE users SET rentman_crew_id = 'c1' WHERE id = ?").run(maxId);
  assert.equal((await inhaber.call('POST', `/api/admin/employees/${maxId}/reactivate`)).status, 200);
  assert.equal((await inhaber.call('POST', `/api/admin/employees/${maxId}/leave`, { date: '2026-12-01' })).status, 200);
  const now = Date.now();
  P.db.prepare(`INSERT INTO ea_events (project_id, number, name, status_name, confirmed_seen, first_start, last_start, last_end)
    VALUES ('p-alt', '1', 'Altes Fest', 'Bestätigt', 1, ?, ?, ?)`).run(iso(now - 72 * H), iso(now - 72 * H), iso(now - 66 * H));
  P.db.prepare("INSERT INTO ea_assignments (project_id, crew_id, start, end) VALUES ('p-alt', 'c1', ?, ?)").run(iso(now - 72 * H), iso(now - 66 * H));
  let list = (await inhaber.call('GET', '/api/admin/eventabschluss')).json;
  assert.deepEqual(list.unmatched, [], 'nur vergangene Einsätze: kein Hinweis');
  // Noch für ein kommendes Event eingeplant: dann soll der Hinweis kommen (Rentman-Planung anpassen).
  P.db.prepare(`INSERT INTO ea_events (project_id, number, name, status_name, confirmed_seen, first_start, last_start, last_end)
    VALUES ('p-neu', '2', 'Neues Fest', 'Bestätigt', 1, ?, ?, ?)`).run(iso(now + 48 * H), iso(now + 48 * H), iso(now + 54 * H));
  P.db.prepare("INSERT INTO ea_assignments (project_id, crew_id, start, end) VALUES ('p-neu', 'c1', ?, ?)").run(iso(now + 48 * H), iso(now + 54 * H));
  list = (await inhaber.call('GET', '/api/admin/eventabschluss')).json;
  assert.deepEqual(list.unmatched, [{ crewId: 'c1', name: 'Max Muster' }]);
  // In der Woche steht er bei den Admins als ohne App-Konto.
  const week = (await inhaber.call('GET', '/api/admin/eventabschluss/woche')).json.events;
  const ev = week.find(e => e.projectId === 'p-neu');
  assert.equal(ev.crew.find(t => t.name === 'Max Muster').hasAccount, false);
  assert.equal(ev.shifts.find(t => t.name === 'Max Muster').hasAccount, false);
});

test('Umlaute im Dateinamen bleiben beim Hochladen erhalten', async () => {
  const f = new FormData();
  f.append('kind', 'fuehrerschein');
  f.append('file', new Blob(['%PDF-1.4'], { type: 'application/pdf' }), 'Führerschein Rückseite.pdf');
  const up = await inhaber.call('POST', `/api/admin/personal/${erikaId}/docs`, f);
  assert.equal(up.status, 200, up.text);
  assert.equal(P.db.prepare('SELECT original_name FROM personal_docs WHERE id = ?').get(up.json.id).original_name, 'Führerschein Rückseite.pdf');
});

test('Erinnerung gilt nur als gesendet, wenn sie zugestellt wurde', async () => {
  const id = P.addUser('moritz', 'moritz-passwort-1', 'employee', 'Moritz Beispiel');
  P.db.prepare('UPDATE users SET is_new = 1 WHERE id = ?').run(id);
  P.db.prepare("INSERT INTO personal_docs (user_id, kind, stored_name) VALUES (?, 'fragebogen', 'x.pdf')").run(id);
  P.db.prepare("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, 'https://fcm.googleapis.com/m', 'k', 'a')").run(id);
  P.app.locals.personalPush = () => { throw new Error('Push-Dienst weg'); };
  await P.app.locals.personalReminders.run();
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM personal_push WHERE user_id = ?').get(id).n, 0);
});

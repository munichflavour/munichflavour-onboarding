'use strict';
// Einsätze: Ein lückenhafter Rentman-Abgleich (Events verschwunden oder Crew leer) löst keine Pushes aus, weder beim
// Ausfall noch bei der Erholung, und erledigt keine bestätigte Absage. Nur erfundene Personen und Projekte.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

const NOW = Date.parse('2027-06-01T08:00:00Z');
let P, maxId, pushes;

const event = (id, name, day) => P.db.prepare(`INSERT INTO ea_events (project_id, number, name, status_name, confirmed_seen, cancelled, gone, first_start, last_start, last_end)
  VALUES (?, ?, ?, 'Bestätigt', 1, 0, 0, ?, ?, ?)`).run(id, '2027-' + id, name, `${day}T14:00:00Z`, `${day}T14:00:00Z`, `${day}T22:00:00Z`);
const assign = (project, crew, day) => P.db.prepare(`INSERT OR REPLACE INTO ea_assignments (project_id, crew_id, start, end, function_name)
  VALUES (?, ?, ?, ?, 'Barkeeper')`).run(project, crew, `${day}T14:00:00Z`, `${day}T22:00:00Z`);
const run = () => P.app.locals.einsatzJobs.run();
const snapshot = () => P.db.prepare('SELECT * FROM ea_assignments').all();
const restore = rows => {
  P.db.prepare('DELETE FROM ea_assignments').run();
  const ins = P.db.prepare('INSERT INTO ea_assignments (project_id, crew_id, start, end, function_name) VALUES (?, ?, ?, ?, ?)');
  for (const r of rows) ins.run(r.project_id, r.crew_id, r.start, r.end, r.function_name);
  P.db.prepare('UPDATE ea_events SET gone = 0').run();
};
const cleared = () => P.db.prepare("SELECT rentman_cleared_at FROM ei_cancellations WHERE project_id = '703'").get().rentman_cleared_at;

test.before(async () => {
  P = await startPortal();
  maxId = P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  P.addUser('lisa', 'passwort-lisa-1', 'employee', 'Lisa Muster');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE username = 'max'").run();
  P.db.prepare("UPDATE users SET rentman_crew_id = '8' WHERE username = 'lisa'").run();
  P.db.prepare("INSERT INTO user_programs (user_id, program) VALUES (?, 'einsatz')").run(maxId);
  P.app.locals.einsatzNow = () => NOW;
  pushes = [];
  P.app.locals.einsatzPush = (to, title, body, url) => { pushes.push([to, title, body, url]); };
  P.app.locals.einsatzRentman = { fetchInvitations: async () => [], listAvailability: async () => [] };
  event('701', 'Sommerfest Beispiel', '2027-06-12');
  event('702', 'Firmenfeier Muster', '2027-06-19');
  event('703', 'Herbstmarkt Beispiel', '2027-06-26');
  assign('701', '7', '2027-06-12');
  assign('702', '7', '2027-06-19');
  assign('703', '7', '2027-06-26');
  assign('703', '8', '2027-06-26');
  P.db.prepare(`INSERT INTO ei_cancellations (project_id, crew_id, user_id, start, end, reason, state, created_at)
    VALUES ('703', '7', ?, '2027-06-26T14:00:00Z', '2027-06-26T22:00:00Z', 'Erfundener Grund für den Test', 'bestaetigt', '2027-05-30T10:00:00Z')`).run(maxId);
  await run();   // Einschalten: still merken
  assert.deepEqual(pushes, []);
});
test.after(() => P.close());

test('Leerer Abgleich und Erholung: keine Pushes, bestätigte Absage bleibt offen', async () => {
  const saved = snapshot();
  P.db.prepare('UPDATE ea_events SET gone = 1').run();
  P.db.prepare('DELETE FROM ea_assignments').run();
  await run();
  restore(saved);
  await run();
  assert.deepEqual(pushes, []);
  assert.equal(cleared(), null);
});

test('Crew leer, Events noch da: keine Austragen-Pushes, bestätigte Absage bleibt offen', async () => {
  const saved = snapshot();
  P.db.prepare('DELETE FROM ea_assignments').run();
  await run();
  assert.deepEqual(pushes, []);
  assert.equal(cleared(), null);
  restore(saved);
  await run();
  assert.deepEqual(pushes, []);
});

test('Echtes Austragen meldet sich weiter, Absage gilt als in Rentman erledigt', async () => {
  P.db.prepare("DELETE FROM ea_assignments WHERE project_id = '702' AND crew_id = '7'").run();
  P.db.prepare("INSERT INTO ea_assignments (project_id, crew_id, start, end, function_name) VALUES ('702', '9', '2027-06-19T14:00:00Z', '2027-06-19T22:00:00Z', 'Theke')").run();
  await run();
  assert.deepEqual(pushes, [[{ user: maxId }, 'Du bist nicht mehr eingeteilt', 'Firmenfeier Muster, Sa 19.06.', '/employee.html']]);
  P.db.prepare("DELETE FROM ea_assignments WHERE project_id = '703' AND crew_id = '7'").run();
  await run();
  assert.equal(pushes.length, 1, 'nach bestätigter Absage kein Push');
  assert.ok(cleared());
});

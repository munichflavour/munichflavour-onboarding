'use strict';
// Einsätze: Pushes zur Einteilung aus der Crew-Planung (ea_assignments). Einschalten ist still, danach je Änderung ein
// Push, nie doppelt, kein Push nach bestätigter Absage, nach leerem Abgleich oder an Personen ohne Freischaltung.
// Nur erfundene Personen und Projekte.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

const NOW = Date.parse('2027-06-01T08:00:00Z');
let P, maxId, lisaId, pushes;

const event = (id, name, extra = {}) => P.db.prepare(`INSERT INTO ea_events (project_id, number, name, status_name, confirmed_seen, cancelled, gone, first_start, last_start, last_end)
  VALUES (?, ?, ?, 'Bestätigt', 1, ?, ?, '2027-06-12T14:00:00Z', '2027-06-12T14:00:00Z', '2027-06-12T22:00:00Z')
  ON CONFLICT(project_id) DO UPDATE SET cancelled = excluded.cancelled, gone = excluded.gone`)
  .run(id, '2027-' + id, name, extra.cancelled ? 1 : 0, extra.gone ? 1 : 0);
const assign = (project, crew, start, end, fn = 'Barkeeper') => P.db.prepare(`INSERT OR REPLACE INTO ea_assignments (project_id, crew_id, start, end, function_name)
  VALUES (?, ?, ?, ?, ?)`).run(project, crew, start, end, fn);
const unassign = (project, crew) => P.db.prepare('DELETE FROM ea_assignments WHERE project_id = ? AND crew_id = ?').run(project, crew);
const run = () => P.app.locals.einsatzJobs.run();

test.before(async () => {
  P = await startPortal();
  maxId = P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  lisaId = P.addUser('lisa', 'passwort-lisa-1', 'employee', 'Lisa Muster');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE id = ?").run(maxId);
  P.db.prepare("UPDATE users SET rentman_crew_id = '8' WHERE id = ?").run(lisaId);
  P.app.locals.einsatzNow = () => NOW;
  pushes = [];
  P.app.locals.einsatzPush = (to, title, body, url) => { pushes.push([to, title, body, url]); };
  P.app.locals.einsatzRentman = { fetchInvitations: async () => [], listAvailability: async () => [] };
  event('601', 'Sommerfest Beispiel');
  assign('601', '7', '2027-06-12T14:00:00Z', '2027-06-12T22:00:00Z');
  assign('601', '8', '2027-06-12T14:00:00Z', '2027-06-12T22:00:00Z');
});
test.after(() => P.close());

test('Ohne Freischaltung keine Pushes', async () => {
  await run();
  assert.deepEqual(pushes, []);
});

test('Einschalten mit bestehender Einteilung ist still', async () => {
  P.db.prepare("INSERT INTO user_programs (user_id, program) VALUES (?, 'einsatz')").run(maxId);
  await run();
  assert.deepEqual(pushes, []);
});

test('Neue Einteilung: ein Push, gleiche Lage kein zweiter', async () => {
  event('602', 'Firmenfeier Muster');
  assign('602', '7', '2027-06-19T15:00:00Z', '2027-06-19T23:30:00Z', 'Theke');
  await run();
  assert.deepEqual(pushes, [[{ user: maxId }, 'Du bist eingeteilt', 'Firmenfeier Muster, Sa 19.06., Theke, 17:00 bis 01:30 Uhr', '/employee.html']]);
  await run();
  assert.equal(pushes.length, 1);
});

test('Zeit geändert', async () => {
  pushes.length = 0;
  assign('602', '7', '2027-06-19T15:00:00Z', '2027-06-19T23:30:00Z', 'Theke');
  P.db.prepare("UPDATE ea_assignments SET start = '2027-06-19T16:00:00Z' WHERE project_id = '602' AND crew_id = '7'").run();
  await run();
  assert.deepEqual(pushes, [[{ user: maxId }, 'Zeit geändert', 'Firmenfeier Muster, Sa 19.06., Theke, 18:00 bis 01:30 Uhr', '/employee.html']]);
});

test('Leerer oder verschwundener Abgleich: kein Austragen-Push', async () => {
  pushes.length = 0;
  P.db.prepare("UPDATE ea_events SET gone = 1 WHERE project_id = '601'").run();
  unassign('601', '7');
  await run();
  assert.deepEqual(pushes, []);
});

test('Ausgetragen: Push „Du bist nicht mehr eingeteilt“', async () => {
  pushes.length = 0;
  // Ein weiteres Event mit Crew: der Abgleich wirkt vollständig (ganz ohne Crew gilt er als lückenhaft).
  event('603', 'Herbstmarkt Beispiel');
  assign('603', '8', '2027-06-26T14:00:00Z', '2027-06-26T22:00:00Z');
  unassign('602', '7');
  await run();
  assert.deepEqual(pushes, [[{ user: maxId }, 'Du bist nicht mehr eingeteilt', 'Firmenfeier Muster, Sa 19.06.', '/employee.html']]);
  await run();
  assert.equal(pushes.length, 1);
});

test('Nach bestätigter Absage kein Austragen-Push', async () => {
  event('603', 'Hochzeit Beispiel');
  assign('603', '7', '2027-07-03T14:00:00Z', '2027-07-03T22:00:00Z');
  await run();
  pushes.length = 0;
  P.db.prepare(`INSERT INTO ei_cancellations (project_id, crew_id, user_id, start, end, reason, state, created_at)
    VALUES ('603', '7', ?, '2027-07-03T14:00:00Z', '2027-07-03T22:00:00Z', 'Erfundener Grund für den Test', 'bestaetigt', '2027-06-01T08:00:00Z')`).run(maxId);
  unassign('603', '7');
  await run();
  assert.deepEqual(pushes, []);
});

test('Vergangene, abgesagte oder unbestätigte Events: kein Push', async () => {
  pushes.length = 0;
  P.db.prepare(`INSERT INTO ea_events (project_id, number, name, status_name, confirmed_seen, cancelled, gone)
    VALUES ('604', '2027-604', 'Abgesagt Beispiel', 'Abgesagt', 1, 1, 0)`).run();
  assign('604', '7', '2027-07-10T14:00:00Z', '2027-07-10T22:00:00Z');
  event('605', 'Vorbei Beispiel');
  assign('605', '7', '2027-05-10T14:00:00Z', '2027-05-10T22:00:00Z');
  await run();
  assert.deepEqual(pushes, []);
});

test('Freischaltung weg: Stand wird vergessen, Wiedereinschalten wieder still', async () => {
  P.db.prepare("DELETE FROM user_programs WHERE user_id = ? AND program = 'einsatz'").run(maxId);
  await run();
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM ei_notified WHERE user_id = ?').get(maxId).n, 0);
  event('606', 'Geburtstag Muster');
  assign('606', '7', '2027-07-17T14:00:00Z', '2027-07-17T22:00:00Z');
  P.db.prepare("INSERT INTO user_programs (user_id, program) VALUES (?, 'einsatz')").run(maxId);
  await run();
  assert.deepEqual(pushes, []);
});

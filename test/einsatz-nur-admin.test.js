'use strict';
// Einsätze nur noch für Admins: Mitarbeiter sehen keine Anfragen und keine Absage mehr, die App schreibt nichts nach Rentman
// und schickt keine Pushes. „Deine Events“ zeigt allen 14 Tage mit Funktion und Hinweis. Die Admin-Übersicht bleibt.
// Nur erfundene Personen und Projekte.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');
const { applySync } = require('../modules/eventabschluss/sync');

const NOW = Date.parse('2027-06-01T08:00:00Z');
const DAY = 86400000, H = 3600000;
const iso = ms => new Date(ms).toISOString();
let P, admin, max, maxId, pushes, writes;

test.before(async () => {
  P = await startPortal();
  P.addUser('chef', 'passwort-chef-1', 'admin', 'Chef Beispiel');
  maxId = P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE id = ?").run(maxId);
  // Alte Freischaltung aus der Testphase darf nichts mehr bewirken.
  P.db.prepare("INSERT INTO user_programs (user_id, program) VALUES (?, 'einsatz')").run(maxId);
  const at = d => ({ start: iso(NOW + d * DAY), end: iso(NOW + d * DAY + 6 * H) });
  applySync(P.db, {
    crew: [{ id: '7', name: 'Max Beispiel', email: null }],
    projects: [
      { id: '501', number: '1', name: 'Fest in 10 Tagen', statusName: 'Bestätigt' },
      { id: '502', number: '2', name: 'Fest in 16 Tagen', statusName: 'Bestätigt' },
    ],
    assignments: [
      { projectId: '501', crewId: '7', ...at(10), functionName: 'Barkeeper', remark: 'Bitte schwarzes Hemd' },
      { projectId: '502', crewId: '7', ...at(16) },
    ],
  }, NOW);
  P.app.locals.eventabschlussNow = () => NOW;
  P.app.locals.einsatzNow = () => NOW;
  pushes = []; writes = [];
  P.app.locals.einsatzPush = (...a) => { pushes.push(a); };
  P.app.locals.eventabschlussPush = () => {};
  const write = name => async () => { writes.push(name); return { id: '1' }; };
  P.app.locals.einsatzRentman = {
    fetchInvitations: async () => [{ id: '901', type: 'draft_planning', crewmember: '/crew/7', function: '/projectfunctions/31',
      start: iso(NOW + 10 * DAY), end: iso(NOW + 10 * DAY + 6 * H), expiration_date: null, responded_timestamp: null }],
    fetchFunction: async () => ({ projectId: '501', name: 'Barkeeper' }),
    fetchProject: async () => ({ name: 'Fest in 10 Tagen', number: '1' }),
    listAvailability: async () => [],
    createAvailability: write('create'), updateAvailability: write('update'), deleteAvailability: write('delete'),
  };
  admin = P.client(); max = P.client();
  await admin.login('chef', 'passwort-chef-1');
  await max.login('max', 'passwort-max-1');
});
test.after(() => P.close());

test('Deine Events: 14 Tage für alle, mit Funktion und Hinweis', async () => {
  const r = await max.call('GET', '/api/eventabschluss/mine');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.week.map(e => e.name), ['Fest in 10 Tagen']);
  assert.equal(r.json.week[0].fn, 'Barkeeper');
  assert.equal(r.json.week[0].remark, 'Bitte schwarzes Hemd');
  assert.equal(r.json.pilot, undefined);
});

test('Mitarbeiter-Routen der Einsätze gibt es nicht mehr', async () => {
  assert.equal((await max.call('GET', '/api/einsatz/anfragen')).status, 404);
  assert.equal((await max.call('PUT', '/api/einsatz/anfragen/901', { answers: [] })).status, 404);
  assert.equal((await max.call('GET', '/api/einsatz/absage')).status, 404);
  assert.equal((await max.call('POST', '/api/einsatz/absage', { projectId: '501', reason: 'Erfundener Grund für den Test' })).status, 404);
});

test('Admin: kein Schreibtest, kein Zähler, kein Erneut versuchen', async () => {
  assert.equal((await admin.call('POST', '/api/admin/einsatz/diagnose/schreibtest')).status, 404);
  assert.equal((await admin.call('GET', '/api/admin/einsatz/count')).status, 404);
  assert.equal((await admin.call('POST', '/api/admin/einsatz/retry')).status, 404);
});

test('Programm „Einsätze in der App (Test)“ lässt sich nicht mehr vergeben', async () => {
  const r = await admin.call('PUT', `/api/admin/employees/${maxId}/programs`, { programs: ['einsatz'] });
  assert.equal(r.status, 400);
});

test('Alte Freischaltung erscheint nirgends mehr als Programm', async () => {
  assert.deepEqual((await max.call('GET', '/api/me')).json.programs, []);
  const list = (await admin.call('GET', '/api/admin/employees')).json;
  assert.deepEqual((list.employees || list).find(e => e.id === maxId).programs, []);
});

test('Lauf: liest Anfragen für die Übersicht, schreibt nichts nach Rentman, keine Pushes', async () => {
  await P.app.locals.einsatzJobs.run();
  await P.app.locals.einsatzJobs.run();
  assert.deepEqual(writes, []);
  assert.deepEqual(pushes, []);
  const r = await admin.call('GET', '/api/admin/einsatz/uebersicht');
  assert.equal(r.status, 200);
  assert.equal(r.json.projects.length, 1);
  assert.equal(r.json.projects[0].name, 'Fest in 10 Tagen');
  assert.deepEqual(r.json.projects[0].people.map(p => p.name), ['Max Beispiel']);
  assert.equal(r.json.cancellations, undefined);
  assert.equal(r.json.writeErrors, undefined);
});

test('Übersicht nur für Admins', async () => {
  assert.equal((await max.call('GET', '/api/admin/einsatz/uebersicht')).status, 403);
});

test('Zurückgezogene Anfrage verschwindet erst nach zwei Läufen aus der Übersicht, Reservierungen zählen nicht', async () => {
  const other = { id: '905', type: 'availability', crewmember: '/crew/7', function: null,
    start: iso(NOW + 12 * DAY), end: iso(NOW + 12 * DAY + 6 * H), expiration_date: null, responded_timestamp: null };
  const reservation = { ...other, id: '906', type: 'reservation' };
  P.app.locals.einsatzRentman.fetchInvitations = async () => [other, reservation];
  const names = async () => (await admin.call('GET', '/api/admin/einsatz/uebersicht')).json.projects.map(p => p.name);
  await P.app.locals.einsatzJobs.run();
  assert.deepEqual(await names(), ['Fest in 10 Tagen', null]);
  await P.app.locals.einsatzJobs.run();
  assert.deepEqual(await names(), [null]);
  assert.equal(P.db.prepare("SELECT COUNT(*) n FROM ei_invitations WHERE id = '906'").get().n, 0);
  assert.deepEqual(writes, []);
});

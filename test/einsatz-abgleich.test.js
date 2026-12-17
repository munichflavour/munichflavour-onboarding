'use strict';
// Einsätze, Teil 1: Der Abgleich liest Einteilungen 90 Tage voraus und merkt sich Funktion und Bemerkung für die Crew.
// Nur erfundene Personen und Projekte.
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { migrate } = require('../modules/eventabschluss/schema');
const { normalizeRentman } = require('../modules/eventabschluss/rentmanCrew');
const { applySync, createSync } = require('../modules/eventabschluss/sync');
const L = require('../modules/eventabschluss/logic');

const DAY = 86400000;
const NOW = Date.parse('2026-12-16T09:00:00Z');
const iso = ms => new Date(ms).toISOString();

function freshDb() {
  const db = new Database(':memory:');
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, full_name TEXT, role TEXT DEFAULT 'employee')");
  migrate(db);
  db.prepare("INSERT INTO users (id, username, full_name, role, rentman_crew_id) VALUES (1, 'max', 'Max Beispiel', 'employee', '7')").run();
  return db;
}
const raw = () => ({
  crew: [{ id: 7, displayname: 'Max Beispiel' }],
  crewRows: [
    { id: 1, crewmember: '/crew/7', function: '/projectfunctions/31', remark: 'Bitte schwarze Kleidung', remark_planner: 'intern', planperiod_start: iso(NOW + 60 * DAY), planperiod_end: iso(NOW + 60 * DAY + 8 * 3600000) },
    { id: 2, crewmember: '/crew/7', function: '/projectfunctions/32', remark: '', planperiod_start: iso(NOW + 100 * DAY), planperiod_end: iso(NOW + 100 * DAY + 3600000) },
  ],
  functions: [
    { id: 31, project: '/projects/501', name: 'Barkeeper', remark_crew: 'Funktionshinweis' },
    { id: 32, project: '/projects/502', name: 'Service', remark_crew: 'Nur Funktion' },
  ],
  projects: [{ id: 501, number: 1, name: 'Sommerfest Beispiel' }, { id: 502, number: 2, name: 'Fernes Fest' }],
  subprojects: [{ project: '/projects/501', status: '/statuses/1' }, { project: '/projects/502', status: '/statuses/1' }],
  statuses: [{ id: 1, name: 'Bestätigt' }],
});

test('normalizeRentman: Funktion und Bemerkung für die Crew, nie die Planer-Bemerkung', () => {
  const out = normalizeRentman(raw());
  assert.equal(out.assignments[0].functionName, 'Barkeeper');
  assert.equal(out.assignments[0].remark, 'Bitte schwarze Kleidung');
  assert.equal(out.assignments[1].remark, 'Nur Funktion');   // leere eigene Bemerkung: die der Funktion
  assert.ok(!JSON.stringify(out).includes('intern'));
});

test('normalizeRentman: Planungsentwurf (unsichtbar für die Crew) zählt nicht als Einteilung, fest geplant und ohne Angabe schon', () => {
  const r = raw();
  r.crewRows[0].visible = false;
  r.crewRows[1].visible = true;
  r.crewRows.push({ id: 3, crewmember: '/crew/7', function: '/projectfunctions/31', remark: '', planperiod_start: iso(NOW + 61 * DAY), planperiod_end: iso(NOW + 61 * DAY + 3600000) });
  const out = normalizeRentman(r);
  assert.deepEqual(out.assignments.map(a => a.start), [iso(NOW + 100 * DAY), iso(NOW + 61 * DAY)]);
});

test('Abgleich: Einteilung in 60 Tagen mit Funktion und Bemerkung, in 100 Tagen nicht', () => {
  const db = freshDb();
  applySync(db, normalizeRentman(raw()), NOW);
  const rows = db.prepare('SELECT project_id, function_name, crew_remark FROM ea_assignments').all();
  assert.deepEqual(rows, [{ project_id: '501', function_name: 'Barkeeper', crew_remark: 'Bitte schwarze Kleidung' }]);
});

test('Kunde und Ort werden weiter nur für die nächsten 14 Tage gelesen', async () => {
  const db = freshDb();
  const data = normalizeRentman(raw());
  data.projects[0].customerId = '900';
  const asked = [];
  const sync = createSync(db, { fetch: async () => data, fetchMaterial: async () => ({ groups: [] }), fetchContact: async id => { asked.push(id); return null; }, now: () => NOW, log: () => {} });
  await sync.run();
  assert.deepEqual(asked, []);
});

test('eventsForUser: mit days 90 auch spätere Einsätze, mit Funktion und Bemerkung; hide blendet aus', () => {
  const db = freshDb();
  applySync(db, normalizeRentman(raw()), NOW);
  assert.equal(L.eventsForUser(db, 1, NOW).week.length, 0);
  const long = L.eventsForUser(db, 1, NOW, { days: 90 }).week;
  assert.equal(long.length, 1);
  assert.equal(long[0].fn, 'Barkeeper');
  assert.equal(long[0].remark, 'Bitte schwarze Kleidung');
  assert.equal(L.eventsForUser(db, 1, NOW, { days: 90, hide: new Set(['501']) }).week.length, 0);
});

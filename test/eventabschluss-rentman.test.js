const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { migrate } = require('../modules/eventabschluss/schema');
const { normalizeRentman } = require('../modules/eventabschluss/rentmanCrew');

test('migrate legt die Tabellen an und lässt sich wiederholen', () => {
  const db = new Database(':memory:');
  migrate(db);
  migrate(db);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'ea_%' ORDER BY name").all().map(r => r.name);
  assert.deepEqual(tables, ['ea_assignments', 'ea_crew', 'ea_events', 'ea_history', 'ea_meta', 'ea_reports']);
});

const raw = () => ({
  crew: [
    { id: 7, displayname: 'Max Beispiel', email: 'Max@Example.com' },
    { id: 8, displayname: '', firstname: 'Lisa', lastname: 'Muster', email: null },
  ],
  functions: [
    { id: 3, project: '/projects/12', planperiod_start: '2026-12-12T16:00:00+01:00', planperiod_end: '2026-12-13T01:00:00+01:00' },
    { id: 4, project: '/projects/12', planperiod_start: null, planperiod_end: null },
  ],
  crewRows: [
    { id: 1, crewmember: '/crew/7', function: '/projectfunctions/3', planperiod_start: '2026-12-12T16:30:00+01:00', planperiod_end: '2026-12-13T01:00:00+01:00' },
    { id: 2, crewmember: '/crew/8', function: '/projectfunctions/3', planperiod_start: null, planperiod_end: null },
    { id: 3, crewmember: '/crew/8', function: '/projectfunctions/4', planperiod_start: null, planperiod_end: null },
    { id: 4, crewmember: null, function: '/projectfunctions/3', planperiod_start: null, planperiod_end: null },
  ],
  projects: [{ id: 12, number: 1234, name: ' Firmenfeier Beispiel ', planperiod_start: '2026-12-12T15:00:00+01:00', planperiod_end: '2026-12-13T02:00:00+01:00' }],
  subprojects: [{ id: 90, project: '/projects/12', status: '/statuses/2' }],
  statuses: [{ id: 2, name: 'Bestätigt' }],
});

test('normalizeRentman: Personen, Projekte mit Status, Einteilungen mit den passenden Zeiten', () => {
  const out = normalizeRentman(raw());
  assert.deepEqual(out.crew, [
    { id: '7', name: 'Max Beispiel', email: 'max@example.com' },
    { id: '8', name: 'Lisa Muster', email: null },
  ]);
  assert.deepEqual(out.projects, [{ id: '12', number: '1234', name: 'Firmenfeier Beispiel', statusName: 'Bestätigt' }]);
  assert.deepEqual(out.assignments, [
    // eigene Zeiten
    { projectId: '12', crewId: '7', start: '2026-12-12T15:30:00.000Z', end: '2026-12-13T00:00:00.000Z' },
    // ohne eigene Zeiten: die der Funktion
    { projectId: '12', crewId: '8', start: '2026-12-12T15:00:00.000Z', end: '2026-12-13T00:00:00.000Z' },
    // Funktion ohne Zeiten: die des Projekts
    { projectId: '12', crewId: '8', start: '2026-12-12T14:00:00.000Z', end: '2026-12-13T01:00:00.000Z' },
  ]);
});

test('normalizeRentman: Einteilung ohne jede Zeit oder mit unbekannter Funktion wird übersprungen', () => {
  const r = raw();
  r.projects[0].planperiod_start = null;
  r.projects[0].planperiod_end = null;
  r.crewRows.push({ id: 5, crewmember: '/crew/7', function: '/projectfunctions/99' });
  const out = normalizeRentman(r);
  assert.deepEqual(out.assignments.map(a => a.crewId), ['7', '8']);
});

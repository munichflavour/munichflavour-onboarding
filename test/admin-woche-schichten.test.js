'use strict';
// Admin-Startseite: „Nächste 7 Tage“ liefert je Event auch die einzelnen Schichten (für Karte „Als Nächstes“ je Tag).
// Nur Testpersonen und erfundene Daten.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');
const { applySync } = require('../modules/eventabschluss/sync');
const { setMeta } = require('../modules/eventabschluss/schema');
const { weekForAdmin } = require('../modules/eventabschluss/logic');

let portal;
const D = 86400000, now = Date.now();
const iso = ms => new Date(ms).toISOString();
before(async () => {
  portal = await startPortal();
  portal.addUser('ute', 'pw-ute-1234567', 'employee', 'Ute Probe');
  applySync(portal.db, {
    crew: [{ id: '1', name: 'Ute Probe' }, { id: '2', name: 'Kai Probe' }],
    projects: [{ id: '50', number: '9001', name: 'Festival Probe', statusName: 'Bestätigt' }],
    assignments: [
      { projectId: '50', crewId: '1', start: iso(now + D), end: iso(now + D + 8 * 3600e3) },
      { projectId: '50', crewId: '1', start: iso(now + 2 * D), end: iso(now + 2 * D + 8 * 3600e3) },
      { projectId: '50', crewId: '2', start: iso(now + 2 * D - 3600e3), end: iso(now + 2 * D + 6 * 3600e3) },
    ],
  }, now);
  setMeta(portal.db, 'ab', '2000-01-01');
});
after(async () => { if (portal) await portal.close(); });

test('weekForAdmin liefert jede Schicht einzeln, sortiert nach Beginn, mit App-Konto', () => {
  const [ev] = weekForAdmin(portal.db, now);
  assert.equal(ev.projectId, '50');
  assert.equal(ev.crew.length, 2, 'Team bleibt je Person zusammengefasst');
  assert.deepEqual(ev.shifts.map(s => [s.name, s.hasAccount]), [['Ute Probe', true], ['Kai Probe', false], ['Ute Probe', true]]);
  assert.equal(ev.shifts[0].start, iso(now + D));
  assert.ok(ev.shifts.every(s => s.start && s.end && !('crewId' in s)));
});

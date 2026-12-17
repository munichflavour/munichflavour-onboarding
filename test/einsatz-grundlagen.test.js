'use strict';
// Einsätze, Teil 1: Tage teilen, Freischaltung „Einsätze in der App (Test)“ und längere Event-Liste nur für Freigeschaltete.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');
const { splitDays } = require('../modules/einsatz/days');
const { isPilot } = require('../modules/einsatz');
const { applySync } = require('../modules/eventabschluss/sync');

test('splitDays: bis 24 Stunden ein Stück', () => {
  assert.deepEqual(splitDays('2027-06-05T14:00:00.000Z', '2027-06-06T00:00:00.000Z'),
    [{ day: '2027-06-05', start: '2027-06-05T14:00:00.000Z', end: '2027-06-06T00:00:00.000Z' }]);
});

test('splitDays: Samstag 10 Uhr bis Montag 18 Uhr sind drei Tage (Berliner Zeit)', () => {
  // Sommerzeit: 10:00 Berlin = 08:00 UTC, Mitternacht Berlin = 22:00 UTC am Vortag
  assert.deepEqual(splitDays('2027-06-05T08:00:00.000Z', '2027-06-07T16:00:00.000Z'), [
    { day: '2027-06-05', start: '2027-06-05T08:00:00.000Z', end: '2027-06-05T22:00:00.000Z' },
    { day: '2027-06-06', start: '2027-06-05T22:00:00.000Z', end: '2027-06-06T22:00:00.000Z' },
    { day: '2027-06-07', start: '2027-06-06T22:00:00.000Z', end: '2027-06-07T16:00:00.000Z' },
  ]);
});

test('splitDays: Freitag 18 Uhr bis Sonntag 2 Uhr sind zwei Tage, die Nacht gehört zum Samstag', () => {
  assert.deepEqual(splitDays('2027-06-04T16:00:00.000Z', '2027-06-06T00:00:00.000Z'), [
    { day: '2027-06-04', start: '2027-06-04T16:00:00.000Z', end: '2027-06-04T22:00:00.000Z' },
    { day: '2027-06-05', start: '2027-06-04T22:00:00.000Z', end: '2027-06-06T00:00:00.000Z' },
  ]);
});

test('splitDays: Wechsel auf Winterzeit (31.10.2027) verschiebt Mitternacht richtig', () => {
  const out = splitDays('2027-10-30T08:00:00.000Z', '2027-10-31T20:00:00.000Z');
  assert.deepEqual(out.map(d => d.day), ['2027-10-30', '2027-10-31']);
  assert.equal(out[0].end, '2027-10-30T22:00:00.000Z');   // Mitternacht noch in Sommerzeit
});

let P, admin, adminId, maxId, lisaId, max, lisa;
const NOW = Date.parse('2026-12-16T09:00:00Z');
const DAY = 86400000;
test.before(async () => {
  P = await startPortal();
  adminId = P.addUser('chef', 'passwort-chef-1', 'admin', 'Chef Beispiel');
  maxId = P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  lisaId = P.addUser('lisa', 'passwort-lisa-1', 'employee', 'Lisa Muster');
  applySync(P.db, {
    crew: [{ id: '7', name: 'Max Beispiel', email: null }, { id: '8', name: 'Lisa Muster', email: null }],
    projects: [{ id: '501', number: '1', name: 'Fest in 40 Tagen', statusName: 'Bestätigt' }],
    assignments: [
      { projectId: '501', crewId: '7', start: new Date(NOW + 40 * DAY).toISOString(), end: new Date(NOW + 40 * DAY + 6 * 3600000).toISOString() },
      { projectId: '501', crewId: '8', start: new Date(NOW + 40 * DAY).toISOString(), end: new Date(NOW + 40 * DAY + 6 * 3600000).toISOString() },
    ],
  }, NOW);
  P.app.locals.eventabschlussNow = () => NOW;
  admin = P.client(); max = P.client(); lisa = P.client();
  await admin.login('chef', 'passwort-chef-1');
  await max.login('max', 'passwort-max-1');
  await lisa.login('lisa', 'passwort-lisa-1');
});
test.after(() => P.close());

test('Freischaltung über die Programme, nur für Mitarbeiterkonten', async () => {
  const r = await admin.call('PUT', `/api/admin/employees/${maxId}/programs`, { programs: ['einsatz'] });
  assert.equal(r.status, 200);
  assert.equal(isPilot(P.db, maxId), true);
  assert.equal(isPilot(P.db, lisaId), false);
  P.db.prepare("INSERT INTO user_programs (user_id, program) VALUES (?, 'einsatz')").run(adminId);
  assert.equal(isPilot(P.db, adminId), false);
  P.db.prepare("UPDATE users SET left_at = '2026-12-01' WHERE id = ?").run(lisaId);
  P.db.prepare("INSERT INTO user_programs (user_id, program) VALUES (?, 'einsatz')").run(lisaId);
  assert.equal(isPilot(P.db, lisaId), false, 'ausgeschieden zählt nicht');
  P.db.prepare('UPDATE users SET left_at = NULL WHERE id = ?').run(lisaId);
  P.db.prepare("DELETE FROM user_programs WHERE user_id = ? AND program = 'einsatz'").run(lisaId);
});

test('Deine Events: Freigeschaltete sehen 3 Monate, alle anderen wie bisher 7 Tage', async () => {
  const mine = (await max.call('GET', '/api/eventabschluss/mine')).json;
  assert.equal(mine.week.length, 1);
  assert.equal(mine.pilot, true);
  const other = (await lisa.call('GET', '/api/eventabschluss/mine')).json;
  assert.equal(other.week.length, 0);
  assert.equal(other.pilot, undefined);
});

test('Freigeschaltete Programme: „einsatz“ wird keine Kachel', async () => {
  const me = (await max.call('GET', '/api/me')).json;
  assert.ok(me.programs.includes('einsatz'));
  const js = require('fs').readFileSync(require('path').join(__dirname, '../public/js/employee.js'), 'utf8');
  assert.ok(!/PROGRAM_TILES = \{[^}]*einsatz/.test(js));
});

'use strict';
// Verfügbarkeiten: Anfragen über mehrere Tage je Kalendertag teilen (Berliner Zeit).
const test = require('node:test');
const assert = require('node:assert/strict');
const { splitDays } = require('../modules/einsatz/days');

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

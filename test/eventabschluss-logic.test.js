const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { migrate } = require('../modules/eventabschluss/schema');
const { applySync } = require('../modules/eventabschluss/sync');
const L = require('../modules/eventabschluss/logic');

const H = 3600 * 1000;
// Stichtag 10.12.2026. Firmenfeier: Max 16:30 bis 01:15 (Berlin), Lisa am Folgetag 15:00 bis 23:00.
const FIRST = Date.parse('2026-12-10T12:00:00Z');
function setup() {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, full_name TEXT, role TEXT)');
  migrate(db);
  db.prepare("INSERT INTO users (id, username, full_name, role) VALUES (1, 'max', 'Max Beispiel', 'employee'), (2, 'lisa', 'Lisa Muster', 'employee'), (3, 'tom', 'Tom Ohne', 'employee')").run();
  applySync(db, {
    crew: [{ id: '7', name: 'Max Beispiel', email: null }, { id: '8', name: 'Lisa Muster', email: null }, { id: '9', name: 'Tom Ohne', email: null }],
    projects: [
      { id: '12', number: '1234', name: 'Firmenfeier', statusName: 'Bestätigt' },
      { id: '14', number: '1236', name: 'Hochzeit', statusName: 'Bestätigt' },
      { id: '15', number: '1237', name: 'Altes Fest', statusName: 'Bestätigt' },
      { id: '16', number: '1238', name: 'Abgesagt', statusName: 'Bestätigt' },
    ],
    assignments: [
      { projectId: '12', crewId: '7', start: '2026-12-12T15:30:00.000Z', end: '2026-12-13T00:15:00.000Z' },
      { projectId: '12', crewId: '8', start: '2026-12-13T14:00:00.000Z', end: '2026-12-13T22:00:00.000Z' },
      { projectId: '14', crewId: '7', start: '2026-12-19T13:00:00.000Z', end: '2026-12-19T22:00:00.000Z' },
      { projectId: '14', crewId: '7', start: '2026-12-25T13:00:00.000Z', end: '2026-12-25T22:00:00.000Z' },
      { projectId: '15', crewId: '7', start: '2026-12-08T15:00:00.000Z', end: '2026-12-08T22:00:00.000Z' },
      { projectId: '16', crewId: '7', start: '2026-12-11T15:00:00.000Z', end: '2026-12-11T22:00:00.000Z' },
    ],
  }, FIRST);
  db.prepare("UPDATE ea_events SET cancelled = 1 WHERE project_id = '16'").run();
  return db;
}
const ids = list => list.map(e => e.projectId);

test('eventsForUser: ausfüllbar ab Beginn der spätesten Einteilung, offen ab deren Ende', () => {
  const db = setup();
  let r = L.eventsForUser(db, 1, Date.parse('2026-12-12T20:00:00Z'));
  assert.deepEqual(ids(r.open), [], 'Altes Fest liegt vor dem Stichtag, Abgesagt zählt nicht');
  const feier = r.week.find(e => e.projectId === '12');
  assert.equal(feier.fillable, false, 'Lisa arbeitet noch am Folgetag');
  r = L.eventsForUser(db, 1, Date.parse('2026-12-13T15:00:00Z'));
  assert.equal(r.week.find(e => e.projectId === '12').fillable, true);
  assert.deepEqual(ids(r.open), []);
  r = L.eventsForUser(db, 2, Date.parse('2026-12-13T22:30:00Z'));
  assert.deepEqual(ids(r.open), ['12']);
  assert.equal(r.open[0].isOpen, true);
  assert.equal(r.linked, true);
});

test('eventsForUser: Woche von heute bis heute plus 7 Tage, nur eigene, sortiert; ohne Zuordnung nichts', () => {
  const db = setup();
  const r = L.eventsForUser(db, 1, Date.parse('2026-12-12T08:00:00Z'));
  assert.deepEqual(r.week.map(e => [e.projectId, e.myStart]), [
    ['12', '2026-12-12T15:30:00.000Z'],
    ['14', '2026-12-19T13:00:00.000Z'],
  ]);
  assert.deepEqual(ids(L.eventsForUser(db, 2, Date.parse('2026-12-12T08:00:00Z')).week), ['12']);
  db.prepare('UPDATE users SET rentman_crew_id = NULL WHERE id = 3').run();
  const none = L.eventsForUser(db, 3, Date.parse('2026-12-12T08:00:00Z'));
  assert.deepEqual(none, { linked: false, open: [], week: [] });
});

test('eventForUser: nur für Eingeteilte, mit allen Einteilungen', () => {
  const db = setup();
  const now = Date.parse('2026-12-13T23:00:00Z');
  assert.equal(L.eventForUser(db, 3, '12', now), null);
  assert.equal(L.eventForUser(db, 1, '99', now), null);
  const r = L.eventForUser(db, 2, '12', now);
  assert.equal(r.event.name, 'Firmenfeier');
  assert.deepEqual(r.crew.map(c => [c.name, c.start]), [['Max Beispiel', '2026-12-12T15:30:00.000Z'], ['Lisa Muster', '2026-12-13T14:00:00.000Z']]);
});

const good = () => ({
  mixed: { cocktails: '160', smoothies: '', aperitifs: 40 },
  drinks: { bier: '24', wasser: '30', prosecco: '6' },
  other: [{ label: 'Eiswürfel', qty: '10 Säcke' }, { label: '', qty: '' }],
  times: [
    { name: 'Max', crewId: '7', day: '2026-12-12', arrive: '16:30', leave: '01:15' },
    { name: 'Lisa', crewId: '8', day: '2026-12-12', arrive: '16:30', leave: '00:30' },
  ],
  issues: { any: true, list: ['barzeit', 'mehr_gaeste'], text: 'Barzeit um 1 Stunde verlängert, Kunde informiert' },
});

test('validateReport: leer ist 0, ungültige Eingaben werden abgelehnt', () => {
  const ok = L.validateReport(good());
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.data.mixed, { cocktails: 160, smoothies: 0, aperitifs: 40 });
  assert.equal(ok.data.drinks.bier, 24);
  assert.equal(ok.data.drinks.cola ?? ok.data.drinks.kola, 0);
  assert.deepEqual(ok.data.other, [{ label: 'Eiswürfel', qty: '10 Säcke' }]);
  const bad = (fn, msg) => { const d = good(); fn(d); const r = L.validateReport(d); assert.equal(r.ok, false, msg); return r.error; };
  bad(d => { d.mixed.cocktails = '-1'; }, 'negativ');
  bad(d => { d.drinks.bier = '2,5'; }, 'Komma');
  assert.equal(bad(d => { d.issues.text = ' '; }), 'Bitte kurz beschreiben, was los war.');
  bad(d => { d.issues.text = 'x'.repeat(2001); }, 'zu lang');
  bad(d => { d.other = Array.from({ length: 11 }, (_, i) => ({ label: 'a' + i, qty: '1' })); }, 'zu viele');
  bad(d => { d.times[0].arrive = '25:00'; }, 'Uhrzeit');
  bad(d => { d.issues.any = undefined; }, 'Ja oder Nein fehlt');
  bad(d => { d.issues.list = ['erfunden']; }, 'unbekannte Besonderheit');
  bad(d => { d.times[0].name = ''; }, 'Name fehlt');
  const no = good(); no.issues = { any: false, list: ['barzeit'], text: '' };
  assert.deepEqual(L.validateReport(no).data.issues, { any: false, list: [], text: '' });
});

test('hoursOf: Wanduhr-Differenz, über Mitternacht in den nächsten Tag', () => {
  assert.equal(L.hoursOf('2026-12-12', '16:30', '01:15'), 525);
  // Zeitumstellung: Ende Oktober eine Stunde mehr, Ende März eine weniger (tatsächlich gearbeitete Zeit).
  assert.equal(L.hoursOf('2026-10-24', '22:00', '04:00'), 420);
  assert.equal(L.hoursOf('2026-03-28', '22:00', '04:00'), 300);
  assert.equal(L.hoursOf('2026-10-25', '10:00', '18:00'), 480);
  assert.equal(L.hoursOf('2026-12-12', '10:00', '18:00'), 480);
  assert.equal(L.hoursOf('2026-12-12', '10:00', '10:00'), 0);
});

test('submitReport: erste Abgabe gewinnt, Schnappschuss und Verlauf', () => {
  const db = setup();
  const now = Date.parse('2026-12-13T23:20:00Z');
  const data = L.validateReport(good()).data;
  assert.deepEqual(L.submitReport(db, '12', data, { id: 1, name: 'Max Beispiel' }, now), { ok: true });
  const second = L.submitReport(db, '12', data, { id: 2, name: 'Lisa Muster' }, now + 60000);
  assert.deepEqual(second, { conflict: { byName: 'Max Beispiel', at: new Date(now).toISOString() } });
  const row = db.prepare("SELECT * FROM ea_reports WHERE project_id = '12'").get();
  assert.equal(row.status, 'eingegangen');
  assert.deepEqual(JSON.parse(row.snapshot), { name: 'Firmenfeier', number: '1234', start: '2026-12-12T15:30:00.000Z', end: '2026-12-13T22:00:00.000Z' });
  assert.deepEqual(db.prepare('SELECT action, by_name FROM ea_history').all(), [{ action: 'abgeschickt', by_name: 'Max Beispiel' }]);
  assert.deepEqual(ids(L.eventsForUser(db, 2, now).open), [], 'eingegangen ist nicht mehr offen');
});

test('summaryText: Nullwerte weg, Stunden je Person und zusammen', () => {
  const report = {
    data: L.validateReport(good()).data,
    snapshot: { name: 'Firmenfeier Beispiel GmbH', number: '1234', start: '2026-12-12T15:30:00.000Z', end: '2026-12-13T00:15:00.000Z' },
    byName: 'Max Beispiel', at: '2026-12-13T00:20:00.000Z',
  };
  assert.equal(L.summaryText(report), [
    'Firmenfeier Beispiel GmbH, Sa 12.12.2026, Rentman-Projekt 1234',
    'Ausgefüllt von Max Beispiel am 13.12. um 01:20',
    '',
    'Verbrauch: Cocktails 160 Stück, Aperitifs 40 Stück',
    'Getränke: Bier 24 Flaschen, Wasser 30 Flaschen, Prosecco 6 Flaschen',
    'Sonstiges: Eiswürfel 10 Säcke',
    'Zeiten: Max 16:30 bis 01:15 (8:45 h), Lisa 16:30 bis 00:30 (8:00 h), zusammen 16:45 h',
    'Besonderheiten: Mehr Gäste als geplant, Verlängerte Barzeit',
    '„Barzeit um 1 Stunde verlängert, Kunde informiert“',
  ].join('\n'));
  const empty = { ...report, data: { mixed: {}, drinks: {}, other: [], times: [], issues: { any: false, list: [], text: '' } } };
  assert.match(L.summaryText(empty), /Verbrauch: nichts eingetragen\nZeiten: keine\nBesonderheiten: keine$/);
});

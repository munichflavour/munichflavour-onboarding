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

test('eventsForUser: ausfüllbar ab Beginn am letzten Event-Tag, dann gleich unter Zu erledigen, offen ab Ende', () => {
  const db = setup();
  let r = L.eventsForUser(db, 1, Date.parse('2026-12-12T20:00:00Z'));
  assert.deepEqual(ids(r.open), [], 'Altes Fest liegt vor dem Stichtag, Abgesagt zählt nicht');
  const feier = r.week.find(e => e.projectId === '12');
  assert.equal(feier.fillable, false, 'Lisa arbeitet noch am Folgetag');
  r = L.eventsForUser(db, 1, Date.parse('2026-12-13T15:00:00Z'));
  assert.equal(r.week.find(e => e.projectId === '12').fillable, true);
  assert.deepEqual(ids(r.open), ['12'], 'schon vor dem geplanten Ende unter Zu erledigen');
  assert.equal(r.open[0].isOpen, false);
  assert.equal(r.open[0].overdue, false);
  r = L.eventsForUser(db, 2, Date.parse('2026-12-13T22:30:00Z'));
  assert.deepEqual(ids(r.open), ['12']);
  assert.equal(r.open[0].isOpen, true);
  assert.equal(r.linked, true);
});

test('eventsForUser: ausfüllbar ab der ersten Einteilung am letzten Event-Tag, nicht erst ab der letzten Schicht', () => {
  const db = setup();
  applySync(db, {
    crew: [{ id: '7', name: 'Max Beispiel', email: null }, { id: '8', name: 'Lisa Muster', email: null }],
    projects: [{ id: '20', number: '1240', name: 'Sommerfest', statusName: 'Bestätigt' }],
    assignments: [
      { projectId: '20', crewId: '7', start: '2026-12-20T09:00:00.000Z', end: '2026-12-20T11:00:00.000Z' },
      { projectId: '20', crewId: '7', start: '2026-12-21T15:00:00.000Z', end: '2026-12-21T21:00:00.000Z' },
      { projectId: '20', crewId: '8', start: '2026-12-21T21:00:00.000Z', end: '2026-12-21T23:00:00.000Z' },
    ],
  }, FIRST);
  const at = iso => L.eventsForUser(db, 1, Date.parse(iso)).week.find(e => e.projectId === '20');
  assert.equal(at('2026-12-20T10:00:00Z').fillable, false, 'am Vortag noch nicht');
  assert.equal(at('2026-12-21T14:59:00Z').fillable, false);
  assert.equal(at('2026-12-21T15:00:00Z').fillable, true, 'ab Beginn am letzten Tag, obwohl Lisa erst um 21 Uhr anfängt');
  const r = L.eventsForUser(db, 1, Date.parse('2026-12-21T19:00:00Z'));
  assert.deepEqual(ids(r.open), ['20']);
  assert.equal(r.open[0].isOpen, false);
});

test('eventsForUser: von heute bis heute plus 14 Tage, nur eigene, sortiert; ohne Zuordnung nichts', () => {
  const db = setup();
  const r = L.eventsForUser(db, 1, Date.parse('2026-12-12T08:00:00Z'));
  assert.deepEqual(r.week.map(e => [e.projectId, e.myStart]), [
    ['12', '2026-12-12T15:30:00.000Z'],
    ['14', '2026-12-19T13:00:00.000Z'],
    ['14', '2026-12-25T13:00:00.000Z'],
  ]);
  // Am 10.12. reicht die Liste bis Ende 24.12.: der Einsatz am 25.12. fehlt noch.
  assert.deepEqual(L.eventsForUser(db, 1, Date.parse('2026-12-10T08:00:00Z')).week.map(e => e.myStart),
    ['2026-12-12T15:30:00.000Z', '2026-12-19T13:00:00.000Z']);
  assert.deepEqual(ids(L.eventsForUser(db, 2, Date.parse('2026-12-12T08:00:00Z')).week), ['12']);
  db.prepare('UPDATE users SET rentman_crew_id = NULL WHERE id = 3').run();
  const none = L.eventsForUser(db, 3, Date.parse('2026-12-12T08:00:00Z'));
  assert.deepEqual(none, { linked: false, open: [], week: [] });
});

test('eventsForUser: Events der Woche mit Kunde, Ort, Team und Getränken (ohne Interna), offene mit überfällig', () => {
  const db = setup();
  db.prepare(`UPDATE ea_events SET customer_name = 'Erika Beispiel', location_name = 'Schloss Beispiel',
    location_address = 'Am Park 3, 82000 Musterdorf', material = ? WHERE project_id = '12'`)
    .run(JSON.stringify({ groups: [{ name: 'Cocktails', kind: 'drink', items: [] }, { name: 'Auftragspauschale', kind: 'flat', items: [] }] }));
  const r = L.eventsForUser(db, 1, Date.parse('2026-12-12T08:00:00Z'));
  const feier = r.week.find(e => e.projectId === '12');
  assert.equal(feier.customer, 'Erika Beispiel');
  assert.deepEqual(feier.location, { name: 'Schloss Beispiel', address: 'Am Park 3, 82000 Musterdorf' });
  assert.deepEqual(feier.crew, [
    { name: 'Max Beispiel', start: '2026-12-12T15:30:00.000Z', end: '2026-12-13T00:15:00.000Z', self: true },
    { name: 'Lisa Muster', start: '2026-12-13T14:00:00.000Z', end: '2026-12-13T22:00:00.000Z', self: false },
  ], 'ohne Angabe zum App-Konto, die eigene Person markiert');
  assert.deepEqual(feier.material, ['Cocktails']);
  const hochzeit = r.week.find(e => e.projectId === '14');
  assert.equal(hochzeit.customer, null);
  assert.equal(hochzeit.location, null);
  assert.equal(hochzeit.material, null, 'noch nicht aus Rentman gelesen');
  // Offen ab Ende, überfällig 1 Tag danach
  let open = L.eventsForUser(db, 2, Date.parse('2026-12-13T22:30:00Z')).open;
  assert.equal(open[0].overdue, false);
  open = L.eventsForUser(db, 2, Date.parse('2026-12-14T22:30:00Z')).open;
  assert.equal(open[0].overdue, true);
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

// Alle Zählfelder sind Pflicht: in den Beispielen erst überall 0, dann die echten Werte.
const zeros = fields => Object.fromEntries((fields || L.fieldsFor(null)).counts.map(c => [c.key, '0']));
const good = () => ({
  counts: { ...zeros(), 'g:cocktails': '160', 'g:smoothies': '0', 'g:aperitifs': 40, 'f:bier': '24', 'f:wasser': '30', 'f:prosecco': '6' },
  diverse: { n: '3', text: 'Club Mate' },
  other: [{ label: 'Eiswürfel', qty: '10 Säcke' }, { label: '', qty: '' }],
  times: [
    { name: 'Max', crewId: '7', day: '2026-12-12', arrive: '16:30', leave: '01:15' },
    { name: 'Lisa', crewId: '8', day: '2026-12-12', arrive: '16:30', leave: '00:30' },
  ],
  issues: { any: true, list: ['barzeit', 'mehr_gaeste'], text: 'Barzeit um 1 Stunde verlängert, Kunde informiert' },
});

test('validateReport: jedes Zählfeld ist Pflicht (0 erlaubt), ungültige Eingaben werden abgelehnt', () => {
  const ok = L.validateReport(good());
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.data.counts.map(c => [c.key, c.label, c.unit, c.n]), [
    ['g:cocktails', 'Cocktails', 'Stück', 160], ['g:aperitifs', 'Aperitifs', 'Stück', 40],
    ['f:bier', 'Bier', 'Flaschen', 24], ['f:wasser', 'Wasser', 'Flaschen', 30], ['f:prosecco', 'Prosecco', 'Flaschen', 6]], 'nur Werte über 0');
  assert.deepEqual(ok.data.diverse, { n: 3, text: 'Club Mate' });
  assert.deepEqual(ok.data.other, [{ label: 'Eiswürfel', qty: '10 Säcke' }]);
  const bad = (fn, msg) => { const d = good(); fn(d); const r = L.validateReport(d); assert.equal(r.ok, false, msg); return r.error; };
  bad(d => { d.counts['g:cocktails'] = '-1'; }, 'negativ');
  bad(d => { d.counts['f:bier'] = '2,5'; }, 'Komma');
  assert.equal(bad(d => { d.counts['g:smoothies'] = ' '; }), 'Verbrauch: Bitte bei „Smoothies“ eine Zahl eintragen, auch 0.');
  assert.match(bad(d => { delete d.counts['f:cremant']; }), /Cremant/);
  bad(d => { d.diverse.n = 'x'; }, 'Diverse keine Zahl');
  bad(d => { d.diverse.text = 'x'.repeat(101); }, 'Diverse zu lang');
  const extra = L.validateReport({ ...good(), counts: { ...good().counts, 'f:unbekannt': '5' } });
  assert.ok(!extra.data.counts.some(c => c.key === 'f:unbekannt'), 'Felder, die es nicht gibt, werden nicht gespeichert');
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

test('summaryParts: Abschnitte für die Ansicht im Admin, gleiche Inhalte wie der Text', () => {
  const p = L.summaryParts({
    data: L.validateReport(good()).data,
    snapshot: { name: 'Firmenfeier Beispiel GmbH', number: '1234', start: '2026-12-12T15:30:00.000Z', end: '2026-12-13T00:15:00.000Z' },
    byName: 'Max Beispiel', at: '2026-12-13T00:20:00.000Z',
  });
  assert.deepEqual(p.head, { name: 'Firmenfeier Beispiel GmbH', date: 'Sa 12.12.2026', number: '1234', filled: 'Max Beispiel am 13.12. um 01:20' });
  assert.deepEqual(p.stueck, [{ label: 'Cocktails', value: '160 Stück' }, { label: 'Aperitifs', value: '40 Stück' }]);
  assert.deepEqual(p.flaschen.map(r => r.value), ['24 Flaschen', '30 Flaschen', '6 Flaschen', '3 Flaschen']);
  assert.deepEqual(p.flaschen[3], { label: 'Diverse Getränke (Club Mate)', value: '3 Flaschen' });
  assert.deepEqual(p.sonstige, [{ label: 'Eiswürfel', value: '10 Säcke' }]);
  assert.deepEqual(p.pauschal, []);
  assert.deepEqual(p.zeiten, [
    { name: 'Max', day: null, from: '16:30', to: '01:15', duration: '8:45 h' },
    { name: 'Lisa', day: null, from: '16:30', to: '00:30', duration: '8:00 h' }]);
  assert.equal(p.total, '16:45 h');
  assert.deepEqual(p.issues, { any: true, list: ['Mehr Gäste als geplant', 'Verlängerte Barzeit'], text: 'Barzeit um 1 Stunde verlängert, Kunde informiert' });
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
    'Getränke: Bier 24 Flaschen, Wasser 30 Flaschen, Prosecco 6 Flaschen, Diverse Getränke 3 Flaschen (Club Mate)',
    'Sonstige Getränke: Eiswürfel 10 Säcke',
    'Zeiten: Max 16:30 bis 01:15 (8:45 h), Lisa 16:30 bis 00:30 (8:00 h), zusammen 16:45 h',
    'Besonderheiten: Mehr Gäste als geplant, Verlängerte Barzeit',
    '„Barzeit um 1 Stunde verlängert, Kunde informiert“',
  ].join('\n'));
  const empty = { ...report, data: { counts: [], other: [], times: [], issues: { any: false, list: [], text: '' } } };
  assert.match(L.summaryText(empty), /Verbrauch: nichts eingetragen\nZeiten: keine\nBesonderheiten: keine$/);
});

test('fieldsFor: Felder aus dem Rentman-Material, sonst Standard; Pauschales in der Zusammenfassung', () => {
  const material = { groups: [
    { name: 'Cocktails und Longdrinks', kind: 'gesamt', items: [] },
    { name: 'Getränke', kind: 'flaschen', items: ['Bier', 'Spezi', 'Weißwein 0,75 l'] },
    { name: 'Kaffee', kind: 'pauschal', items: [] },
  ] };
  const f = L.fieldsFor({ material: JSON.stringify(material) });
  assert.equal(f.source, 'rentman');
  assert.deepEqual(f.counts.map(c => [c.key, c.label, c.unit, c.section]), [
    ['g:cocktails-und-longdrinks', 'Cocktails und Longdrinks', 'Stück', 'gesamt'],
    ['f:bier', 'Bier', 'Flaschen', 'flaschen'], ['f:spezi', 'Spezi', 'Flaschen', 'flaschen'],
    ['f:weisswein-0-75-l', 'Weißwein 0,75 l', 'Flaschen', 'flaschen']]);
  assert.deepEqual(f.pauschal, ['Kaffee']);
  assert.ok(f.issues.length > 0);
  // Nur Kaffee gebucht: keine Zählfelder, Rest bleibt
  const kaffee = L.fieldsFor({ material: JSON.stringify({ groups: [material.groups[2]] }) });
  assert.deepEqual([kaffee.source, kaffee.counts.length, kaffee.pauschal], ['rentman', 0, ['Kaffee']]);
  // Nichts erkannt oder noch nicht gelesen: Standardfelder
  assert.equal(L.fieldsFor({ material: JSON.stringify({ groups: [] }) }).source, 'standard');
  assert.equal(L.fieldsFor({ material: null }).counts.find(c => c.key === 'f:bier').label, 'Bier');
  // Eine schon gespeicherte Zahl bleibt bearbeitbar, auch wenn das Material sich geändert hat
  const withOld = L.fieldsFor({ material: JSON.stringify(material) }, { counts: [{ key: 'f:radler', label: 'Radler', unit: 'Flaschen', section: 'flaschen', n: 4 }] });
  assert.ok(withOld.counts.some(c => c.key === 'f:radler'));

  const v = L.validateReport({ counts: { ...zeros(f), 'g:cocktails-und-longdrinks': '150', 'f:bier': '24' }, diverse: { n: '', text: '' }, other: [], times: [],
    issues: { any: false, list: [], text: '' } }, f);
  assert.equal(v.ok, true);
  assert.deepEqual(v.data.pauschal, ['Kaffee']);
  const text = L.summaryText({ data: v.data, snapshot: { name: 'Fest', number: null, start: null }, byName: null, at: null });
  assert.match(text, /Verbrauch: Cocktails und Longdrinks 150 Stück\nGetränke: Bier 24 Flaschen\nPauschal: Kaffee\n/);
});

test('fieldsFor: gleiche Gruppen und Artikel aus mehreren Unterprojekten werden zusammengeführt', () => {
  const material = { groups: [
    { name: 'Cocktails', kind: 'gesamt', items: [] }, { name: 'Cocktails', kind: 'gesamt', items: [] },
    { name: 'Getränke', kind: 'flaschen', items: ['Bier', 'Spezi'] }, { name: 'Getränke', kind: 'flaschen', items: ['Bier', 'Wasser'] },
  ] };
  assert.deepEqual(L.fieldsFor({ material: JSON.stringify(material) }).counts.map(c => c.key), ['g:cocktails', 'f:bier', 'f:spezi', 'f:wasser']);
});

test('validateReport: Zahlen zu Feldern, die das Formular gezeigt hat, gehen nicht verloren, wenn sich das Material geändert hat', () => {
  const now = L.fieldsFor({ material: JSON.stringify({ groups: [{ name: 'Cocktails und Longdrinks', kind: 'gesamt', items: [] }] }) });
  const input = { counts: { ...zeros(now), 'g:cocktails': '120', 'f:bier': '10' }, diverse: { n: '', text: '' }, other: [], times: [], issues: { any: false, list: [], text: '' },
    shown: [{ key: 'g:cocktails', label: 'Cocktails', unit: 'Stück', section: 'gesamt' }, { key: 'f:bier', label: 'Bier', unit: 'Flaschen', section: 'flaschen' },
      { key: 'x:<b>', label: 'böse', unit: 'Stück' }, { key: 'g:lang', label: 'x'.repeat(101), unit: 'Stück' }] };
  const v = L.validateReport(input, now);
  assert.equal(v.ok, true);
  assert.deepEqual(v.data.counts.map(c => [c.key, c.label, c.unit, c.n]), [['g:cocktails', 'Cocktails', 'Stück', 120], ['f:bier', 'Bier', 'Flaschen', 10]]);
});

test('fieldsFor: Wein ohne „0,2 im Glas“, Gläser kein Zählfeld, auch wenn es so im Material steht', () => {
  const material = { groups: [{ name: 'Getränke', kind: 'flaschen', items: [
    'Weißwein 0,2 im Glas', 'Rotwein (0,2l im Glas)', 'Weingläser', 'Sektgläser', 'Prosecco', 'Weißwein',
  ] }] };
  const labels = L.fieldsFor({ material: JSON.stringify(material) }).counts.map(c => c.label);
  assert.deepEqual(labels, ['Weißwein', 'Rotwein', 'Prosecco']);
});

test('fieldsFor: Pauschale bekommt kein Zählfeld, auch in schon gespeichertem Material', () => {
  const f = L.fieldsFor({ material: JSON.stringify({ groups: [
    { name: 'Getränke', kind: 'flaschen', items: ['Bier', 'Softdrinks Pauschale'], pauschal: ['Getränkepaket pauschal'] },
    { name: 'Getränkepauschale', kind: 'flaschen', items: ['Spezi'] },
  ] }) });
  assert.deepEqual(f.counts.map(c => c.key), ['f:bier']);
  assert.deepEqual(f.pauschal, ['Softdrinks Pauschale', 'Getränkepaket pauschal', 'Getränkepauschale']);
  // Nur Pauschales gebucht: keine Standardfelder, sondern nur der Hinweis
  const only = L.fieldsFor({ material: JSON.stringify({ groups: [{ name: 'Getränke', kind: 'flaschen', items: ['Getränke Pauschale'] }] }) });
  assert.deepEqual([only.source, only.counts.length, only.pauschal], ['rentman', 0, ['Getränke Pauschale']]);
});

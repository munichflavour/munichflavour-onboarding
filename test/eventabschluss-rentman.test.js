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
  projects: [{ id: 12, number: 1234, name: ' Firmenfeier Beispiel ', customer: '/contacts/5', location: '/contacts/6', planperiod_start: '2026-12-12T15:00:00+01:00', planperiod_end: '2026-12-13T02:00:00+01:00' }],
  subprojects: [{ id: 90, project: '/projects/12', status: '/statuses/2' }],
  statuses: [{ id: 2, name: 'Bestätigt' }],
});

test('normalizeRentman: Personen, Projekte mit Status, Einteilungen mit den passenden Zeiten', () => {
  const out = normalizeRentman(raw());
  assert.deepEqual(out.crew, [
    { id: '7', name: 'Max Beispiel', email: 'max@example.com' },
    { id: '8', name: 'Lisa Muster', email: null },
  ]);
  assert.deepEqual(out.projects, [{ id: '12', number: '1234', name: 'Firmenfeier Beispiel', statusName: 'Bestätigt', customerId: '5', locationId: '6' }]);
  // Funktion und Bemerkung prüft test/eventabschluss-einteilungen.test.js
  assert.deepEqual(out.assignments.map(({ functionName, remark, ...a }) => a), [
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

test('normalizeMaterial: gebuchte Gruppen, Art je Gruppe, Getränke-Artikel einzeln', () => {
  const { normalizeMaterial } = require('../modules/eventabschluss/rentmanCrew');
  const groups = [
    { id: 1, name: 'Cocktails und Longdrinks' }, { id: 2, name: 'Getränke' }, { id: 3, name: 'Kaffee' },
    { id: 4, name: 'Catering' }, { id: 5, name: 'Technik' }, { id: 6, name: 'Smoothies -optional-' }, { id: 7, name: 'Matcha' },
  ];
  const g = id => `/projectequipmentgroup/${id}`;
  const rows = [
    { id: 10, parent: null, equipment_group: g(1), quantity: 150, name: 'Cocktail-Paket' },
    { id: 11, parent: '/projectequipment/10', equipment_group: g(1), quantity: 0, name: 'Hugo' },
    { id: 20, parent: null, equipment_group: g(2), quantity: 48, name: 'Bier' },
    { id: 21, parent: null, equipment_group: g(2), quantity: 24, name: '<b>Spezi</b>' },
    { id: 22, parent: null, equipment_group: g(2), quantity: 12, name: 'bier' },
    { id: 30, parent: null, equipment_group: g(3), quantity: 1, name: 'Kaffeebar' },
    { id: 40, parent: null, equipment_group: g(4), quantity: 80, name: 'Speisen im Weckglas' },
    { id: 50, parent: null, equipment_group: g(5), quantity: 2, name: 'Kühlschrank' },
    { id: 60, parent: null, equipment_group: g(6), quantity: 0, name: 'Smoothie-Paket' },
    { id: 70, parent: null, equipment_group: g(7), quantity: 30, name: 'Matcha Latte' },
  ];
  const m = normalizeMaterial(rows, groups);
  assert.deepEqual(m.groups, [
    { name: 'Cocktails und Longdrinks', kind: 'gesamt', items: [] },
    { name: 'Getränke', kind: 'flaschen', items: ['Bier', 'Spezi'] },
    { name: 'Kaffee', kind: 'pauschal', items: [] },
    { name: 'Matcha', kind: 'gesamt', items: [] },
  ]);
  const all = Object.fromEntries(m.all.map(x => [x.name, x]));
  assert.equal(all['Smoothies'].booked, false, 'Menge 0, -optional- weg');
  assert.equal(all['Technik'].kind, null);
  assert.equal(all['Catering'].kind, null);
});

test('normalizeMaterial: Getränke als Block mit Artikeln darunter', () => {
  const { normalizeMaterial } = require('../modules/eventabschluss/rentmanCrew');
  const rows = [
    { id: 1, parent: null, equipment_group: '/projectequipmentgroup/2', quantity: 1, name: 'Getränke-Catering' },
    { id: 2, parent: '/projectequipment/1', equipment_group: '/projectequipmentgroup/2', quantity: 0, name: 'Radler' },
    { id: 3, parent: '/projectequipment/1', equipment_group: '/projectequipmentgroup/2', quantity: 0, name: 'Wasser' },
  ];
  const m = normalizeMaterial(rows, [{ id: 2, name: 'Getränke Catering' }]);
  assert.deepEqual(m.groups, [{ name: 'Getränke Catering', kind: 'flaschen', items: ['Radler', 'Wasser'] }]);
});

test('normalizeMaterial: weitere Gruppennamen werden richtig erkannt', () => {
  const { normalizeMaterial } = require('../modules/eventabschluss/rentmanCrew');
  const names = ['Optional - Getränke', 'Bier & Wein', 'Alkoholfreie Getränke', 'Softdrinks', 'Kaffee-Cocktails', 'Spritz', 'Heißgetränke', 'Hot Drinks', 'Kaffee', 'Technik'];
  const groups = names.map((name, i) => ({ id: i + 1, name }));
  const rows = names.map((_, i) => ({ id: 100 + i, parent: null, equipment_group: `/projectequipmentgroup/${i + 1}`, quantity: 1, name: `Artikel ${i}` }));
  const kinds = Object.fromEntries(normalizeMaterial(rows, groups).all.map(g => [g.name, g.kind]));
  assert.deepEqual(kinds, { 'Getränke': 'flaschen', 'Bier & Wein': 'flaschen', 'Alkoholfreie Getränke': 'flaschen', 'Softdrinks': 'flaschen',
    'Kaffee-Cocktails': 'gesamt', 'Spritz': 'gesamt', 'Heißgetränke': 'gesamt', 'Hot Drinks': 'gesamt', 'Kaffee': 'pauschal', 'Technik': null });
});

test('normalizeMaterial: Pauschale in Gruppe oder Artikel wird nicht gezählt', () => {
  const { normalizeMaterial } = require('../modules/eventabschluss/rentmanCrew');
  const groups = [{ id: 1, name: 'Getränkepauschale' }, { id: 2, name: 'Cocktails' }, { id: 3, name: 'Getränke' }, { id: 4, name: 'Smoothies' }];
  const g = id => `/projectequipmentgroup/${id}`;
  const rows = [
    { id: 10, parent: null, equipment_group: g(1), quantity: 1, name: 'Softdrinks und Bier' },
    { id: 20, parent: null, equipment_group: g(2), quantity: 1, name: 'Cocktail Pauschale 100 Gäste' },
    { id: 30, parent: null, equipment_group: g(3), quantity: 1, name: 'Wasser Pauschale' },
    { id: 31, parent: null, equipment_group: g(3), quantity: 24, name: 'Bier' },
    { id: 32, parent: null, equipment_group: g(3), quantity: 1, name: 'Getränkepaket pauschal' },
    { id: 33, parent: '/projectequipment/32', equipment_group: g(3), quantity: 0, name: 'Spezi' },
    { id: 40, parent: null, equipment_group: g(4), quantity: 1, name: 'Smoothie Pauschale' },
    { id: 41, parent: null, equipment_group: g(4), quantity: 30, name: 'Smoothie-Paket' },
  ];
  const m = normalizeMaterial(rows, groups);
  assert.equal(m.v, 3);
  assert.deepEqual(m.groups, [
    { name: 'Getränkepauschale', kind: 'pauschal', items: [] },
    { name: 'Cocktails', kind: 'pauschal', items: [] },
    { name: 'Getränke', kind: 'flaschen', items: ['Bier'], pauschal: ['Wasser Pauschale', 'Getränkepaket pauschal'] },
    { name: 'Smoothies', kind: 'gesamt', items: [] },   // nur teilweise pauschal: weiter zählen
  ]);
});

test('normalizeMaterial: Hot Drinks werden gezählt (Mindest- und Höchstmenge), nur mit Pauschale nicht', () => {
  const { normalizeMaterial } = require('../modules/eventabschluss/rentmanCrew');
  const g = id => `/projectequipmentgroup/${id}`;
  const gezaehlt = normalizeMaterial([{ id: 10, parent: null, equipment_group: g(1), quantity: 200, name: 'Hot Drinks Paket' }], [{ id: 1, name: 'Hot Drinks' }]);
  assert.deepEqual(gezaehlt.groups, [{ name: 'Hot Drinks', kind: 'gesamt', items: [] }]);
  const pauschal = normalizeMaterial([{ id: 10, parent: null, equipment_group: g(1), quantity: 1, name: 'Hot Drinks Pauschale' }], [{ id: 1, name: 'Hot Drinks' }]);
  assert.deepEqual(pauschal.groups, [{ name: 'Hot Drinks', kind: 'pauschal', items: [] }]);
});

test('normalizeContact: Name und Anschrift (Besuchsanschrift vor Postanschrift)', () => {
  const { normalizeContact } = require('../modules/eventabschluss/rentmanCrew');
  assert.deepEqual(normalizeContact({ displayname: ' Beispiel GmbH ', visit_street: 'Musterweg', visit_number: '3', visit_postalcode: '80331', visit_city: 'München',
    mailing_street: 'Postfach', mailing_city: 'Berlin' }), { name: 'Beispiel GmbH', address: 'Musterweg 3, 80331 München' });
  assert.deepEqual(normalizeContact({ name: 'Halle Test', mailing_street: 'Hauptstraße', mailing_number: '1', mailing_postalcode: '10115', mailing_city: 'Berlin' }),
    { name: 'Halle Test', address: 'Hauptstraße 1, 10115 Berlin' });
  assert.deepEqual(normalizeContact({ firstname: 'Erika', surname: 'Muster' }), { name: 'Erika Muster', address: null });
  assert.equal(normalizeContact(null), null);
});

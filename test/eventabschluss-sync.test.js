const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { migrate, getMeta } = require('../modules/eventabschluss/schema');
const { applySync, autoMatch, createSync } = require('../modules/eventabschluss/sync');

function setup() {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, full_name TEXT, role TEXT)`);
  migrate(db);
  return db;
}
const NOW = Date.parse('2026-12-10T12:00:00Z');
const data = (over = {}) => ({
  crew: [{ id: '7', name: 'Max Beispiel', email: null }, { id: '8', name: 'Lisa Muster', email: null }],
  projects: [
    { id: '12', number: '1234', name: 'Firmenfeier', statusName: 'Bestätigt' },
    { id: '13', number: '1235', name: 'Option Hochzeit', statusName: 'Optie' },
  ],
  assignments: [
    { projectId: '12', crewId: '7', start: '2026-12-12T15:30:00.000Z', end: '2026-12-13T00:00:00.000Z' },
    { projectId: '12', crewId: '8', start: '2026-12-13T14:00:00.000Z', end: '2026-12-13T22:00:00.000Z' },
    { projectId: '13', crewId: '7', start: '2026-12-20T15:00:00.000Z', end: '2026-12-20T23:00:00.000Z' },
  ],
  ...over,
});
const ev = (db, id) => db.prepare('SELECT * FROM ea_events WHERE project_id = ?').get(id);

test('applySync: nur bestätigte Projekte, Zeiten der spätesten Einteilung, Stichtag beim ersten Lauf', () => {
  const db = setup();
  applySync(db, data(), NOW);
  const e = ev(db, '12');
  assert.equal(e.name, 'Firmenfeier');
  assert.equal(e.confirmed_seen, 1);
  assert.equal(e.first_start, '2026-12-12T15:30:00.000Z');
  assert.equal(e.last_start, '2026-12-13T14:00:00.000Z');
  assert.equal(e.last_end, '2026-12-13T22:00:00.000Z');
  assert.equal(ev(db, '13'), undefined, 'Option zählt nicht');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ea_assignments WHERE project_id = '12'").get().n, 2);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ea_assignments WHERE project_id = '13'").get().n, 0);
  assert.equal(getMeta(db, 'ab'), '2026-12-10');
  applySync(db, data(), Date.parse('2027-01-05T12:00:00Z'));
  assert.equal(getMeta(db, 'ab'), '2026-12-10', 'Stichtag bleibt');
});

test('applySync: einmal bestätigt bleibt Event, abgesagt wird markiert, entfernte Person ist weg, fehlendes Projekt gone', () => {
  const db = setup();
  applySync(db, data(), NOW);
  const later = data();
  later.projects[0].statusName = 'Abgerechnet';
  later.assignments = later.assignments.filter(a => a.crewId !== '8');
  applySync(db, later, NOW);
  assert.equal(ev(db, '12').confirmed_seen, 1);
  assert.equal(ev(db, '12').cancelled, 0);
  assert.deepEqual(db.prepare("SELECT crew_id FROM ea_assignments WHERE project_id = '12'").all().map(r => r.crew_id), ['7']);
  assert.equal(ev(db, '12').last_end, '2026-12-13T00:00:00.000Z');
  later.projects[0].statusName = 'Abgesagt';
  applySync(db, later, NOW);
  assert.equal(ev(db, '12').cancelled, 1);
  applySync(db, data({ projects: [], assignments: [] }), NOW);
  assert.equal(ev(db, '12').gone, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ea_assignments WHERE project_id = '12'").get().n, 0);
});

test('autoMatch: genau gleicher Name, nur eindeutig, vorhandene Zuordnung bleibt', () => {
  const db = setup();
  db.prepare("INSERT INTO users (id, username, full_name, role) VALUES (1, 'max', ' max beispiel ', 'employee'), (2, 'lisa', 'Lisa M.', 'employee'), (3, 'admin', 'Lisa Muster', 'admin'), (4, 'tom', 'Tom', 'employee')").run();
  db.prepare("UPDATE users SET rentman_crew_id = '99' WHERE id = 4").run();
  applySync(db, data({ crew: [...data().crew, { id: '9', name: 'Tom', email: null }] }), NOW);
  const ids = db.prepare('SELECT id, rentman_crew_id c FROM users ORDER BY id').all();
  assert.deepEqual(ids, [{ id: 1, c: '7' }, { id: 2, c: null }, { id: 3, c: '8' }, { id: 4, c: '99' }]);
  assert.equal(autoMatch(db), 0);
});

test('autoMatch: zwei Konten mit gleichem Namen werden nicht zugeordnet', () => {
  const db = setup();
  db.prepare("INSERT INTO users (id, username, full_name, role) VALUES (1, 'a', 'Max Beispiel', 'employee'), (2, 'b', 'Max Beispiel', 'employee')").run();
  applySync(db, data(), NOW);
  assert.deepEqual(db.prepare('SELECT rentman_crew_id c FROM users').all().map(r => r.c), [null, null]);
});

test('createSync: Fehler beim Holen lässt alles stehen', async () => {
  const db = setup();
  applySync(db, data(), NOW);
  const sync = createSync(db, { fetch: async () => { throw Object.assign(new Error('weg'), { status: 502 }); }, now: () => NOW, log: () => {} });
  const r = await sync.run();
  assert.equal(r.ok, false);
  assert.equal(ev(db, '12').gone, 0);
  const ok = createSync(db, { fetch: async () => data(), now: () => NOW, log: () => {} });
  assert.equal((await ok.run()).ok, true);
});

test('applySync: nur Events von 60 Tagen zurück bis 90 Tage voraus, ältere bleiben unangetastet', () => {
  const db = setup();
  const DAY = 86400000;
  const at = d => new Date(NOW + d * DAY).toISOString();
  const projects = [
    { id: '20', number: '1', name: 'Alt', statusName: 'Bestätigt' },
    { id: '21', number: '2', name: 'Weit voraus', statusName: 'Bestätigt' },
    { id: '22', number: '3', name: 'Neulich', statusName: 'Bestätigt' },
  ];
  const assignments = [
    { projectId: '20', crewId: '7', start: at(-90), end: at(-90 + 0.3) },
    { projectId: '21', crewId: '7', start: at(120), end: at(120.3) },
    { projectId: '22', crewId: '7', start: at(-50), end: at(-49.7) },
  ];
  applySync(db, data({ projects, assignments }), NOW);
  assert.equal(ev(db, '20'), undefined, 'zu alt, wird nicht übernommen');
  assert.equal(ev(db, '21'), undefined, 'zu weit voraus, noch nicht');
  assert.ok(ev(db, '22'));
  // 70 Tage später liegt "Neulich" außerhalb des Zeitraums: es bleibt mit Einteilung stehen, auch wenn Rentman es nicht mehr liefert.
  applySync(db, data({ projects: [], assignments: [] }), NOW + 70 * DAY);
  assert.equal(ev(db, '22').gone, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ea_assignments WHERE project_id = '22'").get().n, 1);
});

test('createSync: liest das Material anstehender Events ohne Liste, Fehler je Event lassen alten Stand stehen', async () => {
  const db = setup();
  let t = NOW;
  const calls = [];
  let failFor = null;
  const fetchMaterial = async id => {
    calls.push(id);
    if (id === failFor) throw Object.assign(new Error('x'), { status: 500 });
    return { v: 3, groups: [{ name: 'Getränke', kind: 'flaschen', items: ['Bier'] }], all: [] };
  };
  const s = createSync(db, { fetch: async () => data(), fetchMaterial, now: () => t, log: () => {} });
  await s.run();
  assert.deepEqual(calls, ['12'], 'nur bestätigte Events');
  assert.deepEqual(JSON.parse(ev(db, '12').material).groups[0].items, ['Bier']);
  // 30 Minuten später: Event beginnt in unter 24 Stunden? Nein (2 Tage), also erst nach 2 Stunden wieder.
  t = NOW + 30 * 60000; calls.length = 0;
  await s.run();
  assert.deepEqual(calls, []);
  // Kurz vor dem Event wird bei jedem Lauf neu gelesen; ein Fehler lässt den alten Stand stehen.
  t = Date.parse('2026-12-12T10:00:00Z'); failFor = '12';
  await s.run();
  assert.deepEqual(calls, ['12']);
  assert.deepEqual(JSON.parse(ev(db, '12').material).groups[0].items, ['Bier']);
  // Ab Beginn am letzten Tag (Liste ausfüllbar) bleibt das Material stehen, damit sich die Felder nicht mehr ändern.
  t = Date.parse('2026-12-13T15:00:00Z'); calls.length = 0; failFor = null;
  await s.run();
  assert.deepEqual(calls, []);
  // Altes Material (vor der Pauschal-Erkennung, ohne v: 2) wird einmal neu gelesen, solange die Liste offen ist.
  db.prepare("UPDATE ea_events SET material = ? WHERE project_id = '12'").run(JSON.stringify({ groups: [] }));
  await s.run();
  assert.deepEqual(calls, ['12']);
  // Material der Fassung 2 (Hot Drinks noch pauschal) wird ebenfalls einmal neu gelesen.
  db.prepare("UPDATE ea_events SET material = ? WHERE project_id = '12'").run(JSON.stringify({ v: 2, groups: [] }));
  calls.length = 0;
  await s.run();
  assert.deepEqual(calls, ['12']);
  db.prepare("UPDATE ea_events SET material = ? WHERE project_id = '12'").run(JSON.stringify({ v: 3, groups: [] }));
  calls.length = 0;
  await s.run();
  assert.deepEqual(calls, []);
  // Wurde es nie gelesen, wird es auch dann noch einmal gelesen.
  db.prepare("UPDATE ea_events SET material = NULL, material_at = NULL WHERE project_id = '12'").run();
  await s.run();
  assert.deepEqual(calls, ['12']);
  // Liste abgeschickt: kein Abruf mehr.
  db.prepare("INSERT INTO ea_reports (project_id, status, data, snapshot, by_user, by_name, at) VALUES ('12', 'eingegangen', '{}', '{}', 1, 'X', 'x')").run();
  t += 60 * 60000; calls.length = 0; failFor = null;
  await s.run();
  assert.deepEqual(calls, []);
});

test('applySync: ausgeblendete Rentman-Person bleibt ausgeblendet', () => {
  const db = setup();
  applySync(db, data(), NOW);
  db.prepare("UPDATE ea_crew SET ignored = 1 WHERE id = '8'").run();
  applySync(db, data({ crew: [{ id: '7', name: 'Max Beispiel', email: null }, { id: '8', name: 'Lisa M.', email: null }] }), NOW);
  assert.deepEqual(db.prepare("SELECT name, ignored FROM ea_crew WHERE id = '8'").get(), { name: 'Lisa M.', ignored: 1 });
});

test('migrate: Zuordnungen von Hand werden einmalig aufgelöst, danach gilt nur der gleiche Name', () => {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, full_name TEXT, role TEXT,
    rentman_crew_id TEXT, rentman_manual INTEGER NOT NULL DEFAULT 0)`);
  db.prepare(`INSERT INTO users (id, username, full_name, role, rentman_crew_id, rentman_manual) VALUES
    (1, 'test', 'Test Konto', 'employee', '8', 1), (2, 'max', 'Max Beispiel', 'employee', NULL, 1), (3, 'auto', 'Auto', 'employee', '5', 0)`).run();
  migrate(db);
  assert.deepEqual(db.prepare('SELECT id, rentman_crew_id c, rentman_manual m FROM users ORDER BY id').all(),
    [{ id: 1, c: null, m: 0 }, { id: 2, c: null, m: 0 }, { id: 3, c: '5', m: 0 }]);
  applySync(db, data(), NOW);
  assert.equal(db.prepare('SELECT rentman_crew_id c FROM users WHERE id = 2').get().c, '7', 'Max wieder über den Namen');
  db.prepare("UPDATE users SET rentman_manual = 1, rentman_crew_id = '8' WHERE id = 1").run();
  migrate(db);
  assert.equal(db.prepare('SELECT rentman_crew_id c FROM users WHERE id = 1').get().c, '8', 'nur einmal');
});

test('createSync: liest Kunde und Ort anstehender Events in jedem Lauf, einmal je Kontakt, Änderungen in Rentman werden übernommen', async () => {
  const db = setup();
  let t = NOW;
  const calls = [];
  let failFor = null;
  const contacts = { 5: { name: 'Kunde Test GmbH', address: null }, 6: { name: 'Halle Test', address: 'Musterweg 3, 80331 München' }, 7: { name: 'Saal Test', address: null } };
  const fetchContact = async id => { calls.push(id); if (id === failFor) throw Object.assign(new Error('x'), { status: 500 }); return contacts[id]; };
  let projects = [{ id: '12', number: '1234', name: 'Firmenfeier', statusName: 'Bestätigt', customerId: '5', locationId: '6' },
    { id: '14', number: '1236', name: 'Zweites Fest', statusName: 'Bestätigt', customerId: '5', locationId: null }];
  const assignments = [...data().assignments, { projectId: '14', crewId: '8', start: '2026-12-14T15:00:00.000Z', end: '2026-12-14T22:00:00.000Z' }];
  const s = createSync(db, { fetch: async () => data({ projects, assignments }), fetchMaterial: async () => ({ v: 3, groups: [], all: [] }), fetchContact, now: () => t, log: () => {} });
  await s.run();
  assert.deepEqual(calls.sort(), ['5', '6'], 'Kunde nur einmal gelesen, obwohl zwei Events');
  let e = ev(db, '12');
  assert.equal(e.customer_name, 'Kunde Test GmbH');
  assert.equal(e.location_name, 'Halle Test');
  assert.equal(e.location_address, 'Musterweg 3, 80331 München');
  assert.equal(ev(db, '14').customer_name, 'Kunde Test GmbH');
  assert.equal(ev(db, '14').location_name, null);
  // Nächster Lauf 15 Minuten später: Kunde und Ort werden wieder gelesen, eine geänderte Adresse kommt sofort an.
  t = NOW + 15 * 60000; calls.length = 0;
  contacts[6] = { name: 'Halle Test', address: 'Neuer Weg 1, 80331 München' };
  await s.run();
  assert.deepEqual(calls.sort(), ['5', '6']);
  assert.equal(ev(db, '12').location_address, 'Neuer Weg 1, 80331 München');
  // Ort in Rentman gewechselt: Fehler lässt den alten Stand stehen, der nächste Lauf versucht es wieder.
  projects = [{ ...projects[0], locationId: '7' }, projects[1]];
  failFor = '7'; calls.length = 0;
  await s.run();
  assert.deepEqual(calls.sort(), ['5', '7']);
  e = ev(db, '12');
  assert.equal(e.location_name, 'Halle Test');
  failFor = null; calls.length = 0;
  await s.run();
  assert.deepEqual(calls.sort(), ['5', '7']);
  assert.equal(ev(db, '12').location_name, 'Saal Test');
  assert.equal(ev(db, '12').location_address, null);
  // Ort in Rentman entfernt: Angaben fallen weg, ohne Abruf.
  projects = [{ ...projects[0], locationId: null }, projects[1]];
  calls.length = 0;
  await s.run();
  assert.deepEqual(calls, ['5']);
  assert.equal(ev(db, '12').location_name, null);
});

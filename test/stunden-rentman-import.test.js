// Stundenerfassung: Zeiteinträge aus Rentman übernehmen. Erfundene Personen, Events und Rentman-Daten.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, inhaber, buero, maxId, lisaId;
const NOW = Date.parse('2026-12-18T10:00:00Z');
let rows = [];
let calls = [];

// Rentman-Zeiteintrag wie von /timeregistration (Zeiten mit Berliner Versatz, Pause in Sekunden, Kommentar als HTML).
const reg = (id, crew, start, end, { pause = 0, remark = '', type = 1, hash = 'h1' } = {}) => ({
  id, crewmember: `/crew/${crew}`, start, end, break_duration: pause, remark, leavetype: `/leavetypes/${type}`,
  status: 'approved', updateHash: hash });
const fake = {
  fetchTimes: async (from, to) => { calls.push([from, to]); return rows; },
  fetchWorkTypes: async () => new Set(['1']),
};
const run = (c = inhaber, month = '2026-12') => c.call('POST', '/api/admin/stunden/rentman', { month });
const entries = id => P.db.prepare('SELECT day, start_at, end_at, pause_min, kind, project_id, label FROM st_entries WHERE user_id = ? ORDER BY start_at').all(id);
const event = (id, name, start, end, crew, customer = null, location = null) => {
  P.db.prepare(`INSERT INTO ea_events (project_id, number, name, confirmed_seen, first_start, last_start, last_end, customer_name, location_name)
    VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)`).run(id, 'P' + id, name, start, start, end, customer, location);
  for (const c of crew) P.db.prepare('INSERT INTO ea_assignments (project_id, crew_id, start, end) VALUES (?, ?, ?, ?)').run(id, c, start, end);
};

const R1 = reg(1, 7, '2026-12-05T16:00:00+01:00', '2026-12-05T23:30:00+01:00', { remark: '<p>Weihnachtsfeier</p>' });
const R2 = reg(2, 8, '2026-12-09T09:00:00+01:00', '2026-12-09T19:00:00+01:00', { pause: 1800, remark: '<p>Musterfirma&nbsp;Aufbau</p>' });
const R3 = reg(3, 8, '2026-12-02T10:00:00+01:00', '2026-12-02T14:00:00+01:00', { remark: '<p>Lager</p>' });
const R4 = reg(4, 9, '2026-12-03T10:00:00+01:00', '2026-12-03T14:00:00+01:00');
const R5 = reg(5, 7, '2026-12-04T00:00:00+01:00', '2026-12-04T08:00:00+01:00', { type: 2 });
const R6 = reg(6, 7, '2026-11-30T10:00:00+01:00', '2026-11-30T12:00:00+01:00');
const R7 = reg(7, 7, '2026-12-03T10:00:00+01:00', '2026-12-03T12:00:00+01:00');

test.before(async () => {
  P = await startPortal();
  P.app.locals.stundenNow = NOW;
  P.app.locals.stundenRentman = fake;
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  const bueroId = P.addUser('buero', 'buero-passwort-12', 'admin', 'Büro Beispiel');
  P.db.prepare(`UPDATE users SET admin_programs = '["catering"]' WHERE id = ?`).run(bueroId);
  maxId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Beispiel');
  lisaId = P.addUser('lisa', 'lisa-passwort-12', 'employee', 'Lisa Muster');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE id = ?").run(maxId);
  P.db.prepare("UPDATE users SET rentman_crew_id = '8' WHERE id = ?").run(lisaId);
  P.db.prepare("INSERT INTO ea_crew (id, name) VALUES ('9', 'Rentman Ohne')").run();
  event('701', 'Weihnachtsfeier Beispiel', '2026-12-05T15:00:00Z', '2026-12-05T22:00:00Z', ['7'], 'Beispiel AG');
  event('702', 'Messe Probe', '2026-12-09T07:00:00Z', '2026-12-09T17:00:00Z', ['9'], 'Musterfirma GmbH', 'Halle Ost');
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
  buero = P.client(); await buero.login('buero', 'buero-passwort-12');
});
test.after(() => P.close());

test('Nur bei Abrechnung oder Schalter an', async () => {
  rows = [R1];
  const r = await run();
  assert.equal(r.status, 409);
  assert.match(r.json.error, /Abrechnung/);
  assert.equal(entries(maxId).length, 0);
  assert.equal((await inhaber.call('PUT', '/api/admin/stunden/abrechnung', { enabled: true })).status, 200);
});

test('Ohne Freigabe Personal kein Zugriff, ungültiger Monat 400', async () => {
  assert.equal((await run(buero)).status, 403);
  assert.equal((await run(inhaber, '2026-13')).status, 400);
  const nov = await run(inhaber, '2026-11');
  assert.equal(nov.status, 409);
  assert.equal(nov.json.error, 'Die Stundenerfassung läuft erst ab Dezember 2026.');
});

test('Erster Lauf legt an: Pflichtpause, Event aus Einteilung oder Kommentar, sonst Sonstiges', async () => {
  rows = [R1, R2, R3, R4, R5, R6, R7];
  calls = [];
  const r = await run();
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(calls, [['2026-11-30', '2027-01-02']], 'ein Tag Rand auf jeder Seite');
  assert.equal(r.json.neu, 4);
  assert.equal(r.json.angepasst, 0);
  assert.equal(r.json.entfernt, 0);
  assert.equal(r.json.unveraendert, 0);
  assert.deepEqual(r.json.ohneKonto, ['Rentman Ohne']);
  assert.equal(r.json.andereArten, 1);
  assert.deepEqual(r.json.uebersprungen, []);

  assert.deepEqual(entries(maxId), [
    { day: '2026-12-03', start_at: '2026-12-03T09:00:00.000Z', end_at: '2026-12-03T11:00:00.000Z', pause_min: 0, kind: 'sonstiges', project_id: null, label: 'Aus Rentman' },
    // 7:30 brutto ohne Pause in Rentman: gesetzliche 30 Minuten. Einteilung bei Event 701.
    { day: '2026-12-05', start_at: '2026-12-05T15:00:00.000Z', end_at: '2026-12-05T22:30:00.000Z', pause_min: 30, kind: 'event', project_id: '701', label: 'Weihnachtsfeier' },
  ]);
  assert.deepEqual(entries(lisaId), [
    { day: '2026-12-02', start_at: '2026-12-02T09:00:00.000Z', end_at: '2026-12-02T13:00:00.000Z', pause_min: 0, kind: 'sonstiges', project_id: null, label: 'Lager' },
    // Nicht eingeteilt, aber der Kommentar nennt den Kunden des Events an diesem Tag. 10 h brutto, 30 min eingetragen: 45.
    { day: '2026-12-09', start_at: '2026-12-09T08:00:00.000Z', end_at: '2026-12-09T18:00:00.000Z', pause_min: 45, kind: 'event', project_id: '702', label: 'Musterfirma Aufbau' },
  ]);
  // Verlauf je Eintrag.
  const log = (await inhaber.call('GET', `/api/admin/stunden/person/${lisaId}?month=2026-12`)).json.log;
  assert.equal(log.length, 2);
  assert.match(log[0].text, /^Aus Rentman übernommen: /);
  // Eingesprungen-Markierung wie bei Einträgen in der App.
  const d = (await inhaber.call('GET', `/api/admin/stunden/person/${lisaId}?month=2026-12`)).json;
  assert.ok(d.entries.find(e => e.projectId === '702').flags.includes('eingesprungen'));
});

test('Zweiter Lauf ändert nichts', async () => {
  const r = await run();
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.neu, 0);
  assert.equal(r.json.unveraendert, 4);
  assert.equal(entries(maxId).length + entries(lisaId).length, 4);
});

test('In Rentman geändert: angepasst; in der App geändert: bleibt', async () => {
  // Admin ändert Max am 03.12. in der App.
  const id = P.db.prepare("SELECT id FROM st_entries WHERE user_id = ? AND day = '2026-12-03'").get(maxId).id;
  const e = await inhaber.call('PUT', `/api/admin/stunden/eintrag/${id}`, { day: '2026-12-03', start: '10:00', end: '13:00', pauseMin: 0, kind: 'sonstiges', label: 'Lager' });
  assert.equal(e.status, 200, e.text);
  rows = [R1, R2, { ...R3, end: '2026-12-02T15:00:00+01:00', updateHash: 'h2' }, R4, R5, R6,
    { ...R7, end: '2026-12-03T12:30:00+01:00', updateHash: 'h2' }];
  const r = await run();
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.angepasst, 1);
  assert.equal(r.json.unveraendert, 2);
  assert.deepEqual(r.json.uebersprungen, [{ name: 'Max Beispiel', day: '2026-12-03', grund: 'In der App geändert, bleibt so.' }]);
  assert.equal(entries(lisaId)[0].end_at, '2026-12-02T14:00:00.000Z');
  assert.equal(entries(maxId)[0].end_at, '2026-12-03T12:00:00.000Z', 'Änderung aus der App bleibt');
});

test('In Rentman gelöscht: entfernt', async () => {
  rows = rows.filter(x => x.id !== 1);
  const r = await run();
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.entfernt, 1);
  assert.equal(entries(maxId).filter(e => e.day === '2026-12-05').length, 0);
});

test('Überschneidung mit einem Eintrag aus der App wird übersprungen', async () => {
  const a = await inhaber.call('POST', '/api/admin/stunden/eintrag', { userId: lisaId, day: '2026-12-10', start: '10:00', end: '12:00', pauseMin: 0, kind: 'sonstiges', label: 'Lager' });
  assert.equal(a.status, 200, a.text);
  rows = [...rows, reg(8, 8, '2026-12-10T11:00:00+01:00', '2026-12-10T13:00:00+01:00')];
  const r = await run();
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.neu, 0);
  assert.deepEqual(r.json.uebersprungen.find(u => u.day === '2026-12-10'),
    { name: 'Lisa Muster', day: '2026-12-10', grund: 'Überschneidet sich mit einem anderen Eintrag.' });
});

test('In Rentman gelöscht und am selben Platz neu angelegt: in einem Lauf ersetzt', async () => {
  const old = rows.find(x => x.id === 3);
  rows = [...rows.filter(x => x.id !== 3), { ...old, id: 30, updateHash: 'h1' }];
  const r = await run();
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.entfernt, 1);
  assert.equal(r.json.neu, 1);
  assert.deepEqual(r.json.uebersprungen.filter(u => u.day === '2026-12-02'), []);
  assert.equal(entries(lisaId).filter(e => e.day === '2026-12-02').length, 1);
});

test('Admin speichert einen Event-Eintrag unverändert: Kommentar bleibt, Rentman-Änderungen kommen weiter', async () => {
  const e = P.db.prepare("SELECT id, pause_min, label FROM st_entries WHERE user_id = ? AND day = '2026-12-09'").get(lisaId);
  assert.equal(e.label, 'Musterfirma Aufbau');
  const u = await inhaber.call('PUT', `/api/admin/stunden/eintrag/${e.id}`, { day: '2026-12-09', start: '09:00', end: '19:00', pauseMin: e.pause_min, kind: 'event', projectId: '702' });
  assert.equal(u.status, 200, u.text);
  assert.equal(P.db.prepare('SELECT label FROM st_entries WHERE id = ?').get(e.id).label, 'Musterfirma Aufbau');
  rows = rows.map(x => (x.id === 2 ? { ...x, end: '2026-12-09T19:30:00+01:00', updateHash: 'h3' } : x));
  const r = await run();
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.angepasst, 1);
});

test('Leere Antwort von Rentman ändert nichts', async () => {
  const before = P.db.prepare('SELECT COUNT(*) n FROM st_entries').get().n;
  const keep = rows;
  rows = [];
  try {
    const r = await run();
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'Rentman liefert für Dezember 2026 keine Arbeitszeiten. Es wurde nichts geändert.');
    assert.equal(P.db.prepare('SELECT COUNT(*) n FROM st_entries').get().n, before);
  } finally { rows = keep; }
  P.app.locals.stundenRentman = { ...fake, fetchWorkTypes: async () => new Set() };
  try {
    const r = await run();
    assert.equal(r.status, 502);
    assert.equal(P.db.prepare('SELECT COUNT(*) n FROM st_entries').get().n, before);
  } finally { P.app.locals.stundenRentman = fake; }
});

test('Rentman-Fehler: 502 ohne Einzelheiten', async () => {
  P.app.locals.stundenRentman = { ...fake, fetchTimes: async () => { const e = new Error('geheim'); e.status = 401; e.name = 'RentmanError'; throw e; } };
  try {
    const r = await run();
    assert.equal(r.status, 502);
    assert.equal(r.json.error, 'Rentman ist gerade nicht erreichbar. Bitte später noch einmal versuchen.');
  } finally { P.app.locals.stundenRentman = fake; }
});

test('Freigegebener Monat: 409', async () => {
  P.db.prepare("INSERT INTO st_months (month, probe, approved_at, approved_by) VALUES ('2026-12', 0, '2027-01-02T10:00:00Z', 1)").run();
  const r = await run();
  assert.equal(r.status, 409);
  assert.equal(r.json.error, 'Dezember 2026 ist schon freigegeben.');
});

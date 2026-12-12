const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');
const { applySync, autoMatch } = require('../modules/eventabschluss/sync');
const { setMeta } = require('../modules/eventabschluss/schema');

const H = 3600 * 1000;
const iso = ms => new Date(ms).toISOString();
let P, admin, a, b, aId, bId, pushes;

test.before(async () => {
  P = await startPortal();
  P.addUser('chef', 'passwort-chef-1', 'admin', 'Chef');
  aId = P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  bId = P.addUser('lisa', 'passwort-lisa-1', 'employee', 'Lisa Muster');
  const now = Date.now();
  applySync(P.db, {
    crew: [{ id: '7', name: 'Max Beispiel', email: null }, { id: '8', name: 'Lisa Muster', email: null }, { id: '9', name: 'Ohne Konto', email: null }],
    projects: [
      { id: '12', number: '1234', name: 'Firmenfeier', statusName: 'Bestätigt' },
      { id: '13', number: '1235', name: 'Morgen', statusName: 'Bestätigt' },
      { id: '14', number: '1236', name: 'Fest von Lisa', statusName: 'Bestätigt' },
    ],
    assignments: [
      { projectId: '12', crewId: '7', start: iso(now - 6 * H), end: iso(now - 1 * H) },
      { projectId: '12', crewId: '9', start: iso(now - 6 * H), end: iso(now - 1 * H) },
      { projectId: '13', crewId: '7', start: iso(now + 24 * H), end: iso(now + 30 * H) },
      { projectId: '14', crewId: '8', start: iso(now - 80 * H), end: iso(now - 72 * H) },
    ],
  }, now);
  setMeta(P.db, 'ab', '2000-01-01');
  pushes = [];
  P.app.locals.eventabschlussNotify = (...args) => { pushes.push(args); };
  admin = P.client(); a = P.client(); b = P.client();
  await admin.login('chef', 'passwort-chef-1');
  await a.login('max', 'passwort-max-1');
  await b.login('lisa', 'passwort-lisa-1');
});
test.after(() => P.close());

const report = () => ({
  counts: { 'g:cocktails': '160', 'f:bier': '24' }, diverse: { n: '', text: '' }, other: [],
  times: [{ name: 'Max Beispiel', crewId: '7', day: '2026-12-12', arrive: '16:30', leave: '01:15' }],
  issues: { any: false, list: [], text: '' },
});

test('Zuordnung per Name: Max und Lisa haben ihre Rentman-Person', () => {
  const rows = P.db.prepare('SELECT id, rentman_crew_id c FROM users WHERE id IN (?, ?) ORDER BY id').all(aId, bId);
  assert.deepEqual(rows.map(r => r.c), ['7', '8']);
});

test('Mitarbeiter sieht nur eigene Events, fremde sind 404', async () => {
  const mine = await a.call('GET', '/api/eventabschluss/mine');
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.json.open.map(e => e.projectId), ['12']);
  assert.ok(mine.json.week.some(e => e.projectId === '13'));
  const other = await b.call('GET', '/api/eventabschluss/event/12');
  assert.equal(other.status, 404);
  assert.equal((await b.call('POST', '/api/eventabschluss/event/12', report())).status, 404);
  const ev = await a.call('GET', '/api/eventabschluss/event/12');
  assert.equal(ev.status, 200);
  assert.equal(ev.json.event.name, 'Firmenfeier');
  assert.deepEqual(ev.json.crew.map(c => c.name), ['Max Beispiel', 'Ohne Konto']);
  assert.equal(ev.json.fields.source, 'standard', 'Material noch nicht gelesen');
  assert.ok(ev.json.fields.counts.some(d => d.key === 'f:bier'));
  // Mit gelesenem Material: nur die gebuchten Gruppen
  P.db.prepare("UPDATE ea_events SET material = ? WHERE project_id = '13'").run(JSON.stringify({ groups: [
    { name: 'Cocktails und Longdrinks', kind: 'gesamt', items: [] }, { name: 'Getränke', kind: 'flaschen', items: ['Bier', 'Spezi'] },
    { name: 'Kaffee', kind: 'pauschal', items: [] }] }));
  const withMat = (await a.call('GET', '/api/eventabschluss/event/13')).json.fields;
  assert.deepEqual(withMat.counts.map(c => c.label), ['Cocktails und Longdrinks', 'Bier', 'Spezi']);
  assert.deepEqual(withMat.pauschal, ['Kaffee']);
});

test('Noch nicht ausfüllbar: 403; ungültig: 400', async () => {
  assert.equal((await a.call('POST', '/api/eventabschluss/event/13', report())).status, 403);
  const bad = report(); bad.counts['g:cocktails'] = '-3';
  const r = await a.call('POST', '/api/eventabschluss/event/12', bad);
  assert.equal(r.status, 400);
  assert.match(r.json.error, /Cocktails/);
});

test('Abgabe: erste gewinnt, Push an Admins, Verlauf, danach nicht mehr offen', async () => {
  const r = await a.call('POST', '/api/eventabschluss/event/12', report());
  assert.equal(r.status, 200);
  assert.deepEqual(pushes, [['Abschlussliste eingegangen', 'Firmenfeier', '/admin.html#eventabschluss=12']]);
  const again = await a.call('POST', '/api/eventabschluss/event/12', report());
  assert.equal(again.status, 409);
  assert.match(again.json.error, /^Schon ausgefüllt von Max Beispiel um \d\d:\d\d\./);
  assert.deepEqual(P.db.prepare("SELECT action FROM ea_history WHERE project_id = '12'").all(), [{ action: 'abgeschickt' }]);
  assert.deepEqual((await a.call('GET', '/api/eventabschluss/mine')).json.open, []);
  const read = await a.call('GET', '/api/eventabschluss/event/12');
  assert.equal(read.json.report.status, 'eingegangen');
  assert.match(read.json.summary, /Cocktails 160 Stück/);
});

test('Admin: Übersicht, Zusammenfassung, wieder öffnen, bearbeiten, ohne Liste schließen', async () => {
  const list = await admin.call('GET', '/api/admin/eventabschluss');
  assert.equal(list.status, 200);
  assert.deepEqual(list.json.done.map(e => e.projectId), ['12']);
  assert.deepEqual(list.json.open.map(e => e.projectId), ['14']);
  assert.deepEqual(list.json.counts, { overdue: 1, unmatched: 1 });
  assert.deepEqual(list.json.unmatched, [{ crewId: '9', name: 'Ohne Konto' }]);

  const det = await admin.call('GET', '/api/admin/eventabschluss/12');
  assert.equal(det.status, 200);
  assert.match(det.json.summary, /^Firmenfeier, .*Rentman-Projekt 1234\nAusgefüllt von Max Beispiel/);

  const edited = report(); edited.counts['g:cocktails'] = '170';
  assert.equal((await admin.call('PUT', '/api/admin/eventabschluss/12', edited)).status, 200);
  assert.match((await admin.call('GET', '/api/admin/eventabschluss/12')).json.summary, /Cocktails 170 Stück/);

  assert.equal((await admin.call('POST', '/api/admin/eventabschluss/12/reopen')).status, 200);
  const reopened = await a.call('GET', '/api/eventabschluss/event/12');
  assert.equal(reopened.json.report.status, 'offen');
  assert.equal(reopened.json.report.data.counts.find(c => c.key === 'g:cocktails').n, 170, 'alte Angaben bleiben als Vorlage');
  assert.deepEqual((await a.call('GET', '/api/eventabschluss/mine')).json.open.map(e => e.projectId), ['12']);

  assert.equal((await admin.call('POST', '/api/admin/eventabschluss/14/close', { reason: ' ' })).status, 400);
  assert.equal((await admin.call('POST', '/api/admin/eventabschluss/14/close', { reason: 'Kunde hat abgesagt' })).status, 200);
  assert.deepEqual((await b.call('GET', '/api/eventabschluss/mine')).json.open, []);
  const hist = P.db.prepare("SELECT action, by_name FROM ea_history ORDER BY id").all();
  assert.deepEqual(hist.map(h => h.action), ['abgeschickt', 'geaendert', 'geoeffnet', 'ohne']);
  assert.equal(hist[1].by_name, 'Chef');
});

test('Admin: Rentman-Person von Hand zuordnen', async () => {
  const crew = await admin.call('GET', '/api/admin/rentman-crew');
  assert.deepEqual(crew.json.find(c => c.id === '7'), { id: '7', name: 'Max Beispiel', userId: aId });
  assert.equal((await admin.call('PUT', `/api/admin/employees/${bId}/rentman`, { crewId: '7' })).status, 409, 'schon vergeben');
  assert.equal((await admin.call('PUT', `/api/admin/employees/${bId}/rentman`, { crewId: '404' })).status, 400);
  assert.equal((await admin.call('PUT', `/api/admin/employees/${bId}/rentman`, { crewId: '9' })).status, 200);
  assert.equal(P.db.prepare('SELECT rentman_crew_id c FROM users WHERE id = ?').get(bId).c, '9');
  assert.equal((await admin.call('PUT', `/api/admin/employees/${bId}/rentman`, { crewId: null })).status, 200);
  assert.equal(P.db.prepare('SELECT rentman_crew_id c FROM users WHERE id = ?').get(bId).c, null);
  // Die Hand-Zuordnung gewinnt: Der nächste Abgleich ordnet Lisa nicht wieder „Lisa Muster“ zu.
  autoMatch(P.db);
  assert.equal(P.db.prepare('SELECT rentman_crew_id c FROM users WHERE id = ?').get(bId).c, null, 'Keine bleibt Keine');
  const emps = await admin.call('GET', '/api/admin/employees');
  assert.equal(emps.json.find(e => e.id === aId).rentman_crew_id, '7');
});

test('Admin: Rentman-Person ausblenden und wieder zeigen', async () => {
  assert.equal((await admin.call('PUT', '/api/admin/rentman-crew/404/ignored', { ignored: true })).status, 404);
  assert.equal((await admin.call('PUT', '/api/admin/rentman-crew/9/ignored', { ignored: 'ja' })).status, 400);
  assert.equal((await a.call('PUT', '/api/admin/rentman-crew/9/ignored', { ignored: true })).status, 403);
  assert.equal((await admin.call('PUT', '/api/admin/rentman-crew/9/ignored', { ignored: true })).status, 200);
  let list = (await admin.call('GET', '/api/admin/eventabschluss')).json;
  // Lisa ist seit dem Test davor von Hand auf „Keine“ gesetzt und bleibt im Hinweis.
  assert.deepEqual(list.unmatched.map(u => u.crewId), ['8'], 'ausgeblendet: kein Hinweis mehr');
  assert.equal(list.counts.unmatched, 1);
  assert.deepEqual(list.ignored, [{ crewId: '9', name: 'Ohne Konto' }]);
  const det = await a.call('GET', '/api/eventabschluss/event/12');
  assert.deepEqual(det.json.crew.map(c => [c.name, c.ignored]), [['Max Beispiel', false], ['Ohne Konto', true]]);
  assert.equal((await admin.call('PUT', '/api/admin/rentman-crew/9/ignored', { ignored: false })).status, 200);
  list = (await admin.call('GET', '/api/admin/eventabschluss')).json;
  assert.deepEqual(list.ignored, []);
});

test('Admin: erkanntes Material der anstehenden Events', async () => {
  P.db.prepare("UPDATE ea_events SET material = ?, material_at = ? WHERE project_id = '13'").run(JSON.stringify({ groups: [],
    all: [{ name: 'Getränke', kind: 'flaschen', booked: true }, { name: 'Technik', kind: null, booked: true }] }), new Date().toISOString());
  const r = await admin.call('GET', '/api/admin/eventabschluss/material');
  assert.equal(r.status, 200);
  const e = r.json.find(x => x.projectId === '13');
  assert.equal(e.name, 'Morgen');
  assert.deepEqual(e.groups, [{ name: 'Getränke', kind: 'flaschen', booked: true }, { name: 'Technik', kind: null, booked: true }]);
  assert.equal((await a.call('GET', '/api/admin/eventabschluss/material')).status, 403);
});

test('Mitarbeiter auf Admin-Routen: 403', async () => {
  for (const [m, p] of [['GET', '/api/admin/eventabschluss'], ['GET', '/api/admin/eventabschluss/12'], ['PUT', '/api/admin/eventabschluss/12'],
    ['POST', '/api/admin/eventabschluss/12/reopen'], ['POST', '/api/admin/eventabschluss/12/close'], ['GET', '/api/admin/rentman-crew'],
    ['PUT', `/api/admin/employees/${aId}/rentman`], ['POST', '/api/admin/eventabschluss/sync'], ['GET', '/api/admin/eventabschluss/diagnose']]) {
    assert.equal((await a.call(m, p, m === 'GET' ? undefined : {})).status, 403, `${m} ${p}`);
  }
});

test('Testkonto: sieht alle Events, kann jede Liste durchgehen, Abschicken speichert nichts', async () => {
  const wId = P.addUser('willi.test', 'passwort-willi-1', 'employee', 'Willi Test');
  const w = P.client(); await w.login('willi.test', 'passwort-willi-1');
  assert.equal((await w.call('GET', '/api/eventabschluss/mine')).json.linked, false);
  assert.equal((await w.call('GET', '/api/eventabschluss/event/13')).status, 404);

  assert.equal((await admin.call('PUT', `/api/admin/employees/${wId}/rentman`, { test: true })).status, 200);
  const emp = (await admin.call('GET', '/api/admin/employees')).json.find(e => e.id === wId);
  assert.equal(emp.ea_test, true);
  const mine = (await w.call('GET', '/api/eventabschluss/mine')).json;
  assert.equal(mine.linked, true);
  assert.equal(mine.test, true);
  assert.ok(mine.week.some(e => e.projectId === '13'), 'kommendes Event ohne Einteilung');

  const det = await w.call('GET', '/api/eventabschluss/event/13');
  assert.equal(det.status, 200);
  assert.equal(det.json.event.fillable, true, 'Testkonto darf auch vor dem Event durchgehen');
  pushes.length = 0;
  const sent = await w.call('POST', '/api/eventabschluss/event/13', report());
  assert.equal(sent.status, 200);
  assert.equal(sent.json.test, true);
  assert.match(sent.json.summary, /Cocktails 160 Stück/);
  assert.equal(P.db.prepare("SELECT COUNT(*) n FROM ea_reports WHERE project_id = '13'").get().n, 0, 'nichts gespeichert');
  assert.equal(pushes.length, 0, 'keine Push-Nachricht');
  assert.equal((await w.call('POST', '/api/eventabschluss/event/13', { ...report(), issues: {} })).status, 400, 'Prüfung wie echt');

  assert.equal((await admin.call('PUT', `/api/admin/employees/${wId}/rentman`, { crewId: null })).status, 200);
  assert.equal((await w.call('GET', '/api/eventabschluss/mine')).json.linked, false, 'Keine schaltet das Testkonto ab');
});

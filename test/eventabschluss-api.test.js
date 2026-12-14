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
  P.app.locals.eventabschlussPush = (to, ...args) => { pushes.push([to, ...args]); };
  admin = P.client(); a = P.client(); b = P.client();
  await admin.login('chef', 'passwort-chef-1');
  await a.login('max', 'passwort-max-1');
  await b.login('lisa', 'passwort-lisa-1');
});
test.after(() => P.close());

const { fieldsFor } = require('../modules/eventabschluss/logic');
const report = () => ({
  counts: { ...Object.fromEntries(fieldsFor(null).counts.map(c => [c.key, '0'])), 'g:cocktails': '160', 'f:bier': '24' }, diverse: { n: '', text: '' }, other: [],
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
  assert.deepEqual(pushes, [['owner', 'Abschlussliste eingegangen', 'Firmenfeier: Die Rechnung kann gestellt werden.', '/admin.html#eventabschluss=12']]);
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
  assert.deepEqual(list.json.counts, { overdue: 1, unmatched: 1, invoice: 1 });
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

test('Zuordnung von Hand gibt es nicht mehr', async () => {
  assert.equal((await admin.call('GET', '/api/admin/rentman-crew')).status, 404);
  assert.equal((await admin.call('PUT', `/api/admin/employees/${bId}/rentman`, { crewId: '9' })).status, 404);
});

test('Admin: Rechnung gestellt markieren, Hinweis zählt offene Rechnungen, Wieder öffnen setzt zurück', async () => {
  const id = '15';
  P.db.prepare(`INSERT INTO ea_events (project_id, number, name, status_name, confirmed_seen, first_start, last_start, last_end)
    VALUES (?, '1240', 'Rechnungsfest', 'Bestätigt', 1, ?, ?, ?)`).run(id, iso(Date.now() - 5 * H), iso(Date.now() - 5 * H), iso(Date.now() - 2 * H));
  assert.equal((await admin.call('POST', `/api/admin/eventabschluss/${id}/invoiced`, { done: true })).status, 409, 'erst nach Eingang');
  assert.equal((await admin.call('PUT', `/api/admin/eventabschluss/${id}`, report())).status, 200);
  let list = (await admin.call('GET', '/api/admin/eventabschluss')).json;
  assert.ok(list.counts.invoice >= 1);
  assert.ok(list.toInvoice.some(e => e.projectId === id && e.name === 'Rechnungsfest'));
  let det = (await admin.call('GET', `/api/admin/eventabschluss/${id}`)).json;
  assert.equal(det.report.invoicedAt, null);
  assert.equal(det.parts.head.name, 'Rechnungsfest');
  assert.equal((await admin.call('POST', `/api/admin/eventabschluss/${id}/invoiced`, { done: 'ja' })).status, 400);
  assert.equal((await a.call('POST', `/api/admin/eventabschluss/${id}/invoiced`, { done: true })).status, 403);
  assert.equal((await admin.call('POST', `/api/admin/eventabschluss/${id}/invoiced`, { done: true })).status, 200);
  det = (await admin.call('GET', `/api/admin/eventabschluss/${id}`)).json;
  assert.ok(det.report.invoicedAt);
  assert.equal(det.report.invoicedBy, 'Chef');
  list = (await admin.call('GET', '/api/admin/eventabschluss')).json;
  assert.ok(!list.toInvoice.some(e => e.projectId === id));
  assert.equal(list.done.find(e => e.projectId === id).invoiced, true);
  assert.equal((await admin.call('POST', `/api/admin/eventabschluss/${id}/reopen`)).status, 200);
  assert.equal(P.db.prepare('SELECT invoiced_at FROM ea_reports WHERE project_id = ?').get(id).invoiced_at, null, 'nach Wieder öffnen neu abrechnen');
  const hist = P.db.prepare('SELECT action FROM ea_history WHERE project_id = ? ORDER BY id').all(id).map(h => h.action);
  assert.deepEqual(hist, ['abgeschickt', 'rechnung', 'geoeffnet']);
});

test('Admin: Rentman-Person ausblenden und wieder zeigen', async () => {
  assert.equal((await admin.call('PUT', '/api/admin/rentman-crew/404/ignored', { ignored: true })).status, 404);
  assert.equal((await admin.call('PUT', '/api/admin/rentman-crew/9/ignored', { ignored: 'ja' })).status, 400);
  assert.equal((await a.call('PUT', '/api/admin/rentman-crew/9/ignored', { ignored: true })).status, 403);
  assert.equal((await admin.call('PUT', '/api/admin/rentman-crew/9/ignored', { ignored: true })).status, 200);
  let list = (await admin.call('GET', '/api/admin/eventabschluss')).json;
  assert.deepEqual(list.unmatched, [], 'ausgeblendet: kein Hinweis mehr');
  assert.equal(list.counts.unmatched, 0);
  assert.deepEqual(list.ignored, [{ crewId: '9', name: 'Ohne Konto' }]);
  const det = await a.call('GET', '/api/eventabschluss/event/12');
  assert.deepEqual(det.json.crew.map(c => [c.name, c.ignored]), [['Max Beispiel', false], ['Ohne Konto', true]]);
  // Bekommt die ausgeblendete Person später ein App-Konto, steht sie wieder in der Auftragszeit (kein Wieder-zeigen nötig).
  const kId = P.addUser('ohnekonto', 'passwort-ohne-1', 'employee', 'Ohne Konto');
  P.db.prepare("UPDATE users SET rentman_crew_id = '9' WHERE id = ?").run(kId);
  const det2 = await a.call('GET', '/api/eventabschluss/event/12');
  assert.deepEqual(det2.json.crew.map(c => [c.name, c.ignored]), [['Max Beispiel', false], ['Ohne Konto', false]]);
  P.db.prepare('DELETE FROM users WHERE id = ?').run(kId);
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
    ['POST', '/api/admin/eventabschluss/12/reopen'], ['POST', '/api/admin/eventabschluss/12/close'], 
    ['POST', '/api/admin/eventabschluss/sync'], ['GET', '/api/admin/eventabschluss/diagnose']]) {
    assert.equal((await a.call(m, p, m === 'GET' ? undefined : {})).status, 403, `${m} ${p}`);
  }
});

test('Admin-Startseite: bevorstehende Events der nächsten 7 Tage mit Team und Material, nur für Admins', async () => {
  const now = Date.now();
  P.db.prepare(`INSERT INTO ea_events (project_id, number, name, status_name, confirmed_seen, cancelled, first_start, last_start, last_end)
    VALUES ('30', '1300', 'Weit weg', 'Bestätigt', 1, 0, ?, ?, ?), ('31', '1301', 'Abgesagt', 'Bestätigt', 1, 1, ?, ?, ?)`)
    .run(iso(now + 10 * 24 * H), iso(now + 10 * 24 * H), iso(now + 10 * 24 * H + 5 * H), iso(now + 48 * H), iso(now + 48 * H), iso(now + 52 * H));
  P.db.prepare("UPDATE ea_events SET material = ? WHERE project_id = '13'").run(JSON.stringify({ groups: [
    { name: 'Cocktails und Longdrinks', kind: 'gesamt', items: [] }, { name: 'Getränke', kind: 'flaschen', items: ['Bier', 'Spezi'] },
    { name: 'Kaffee', kind: 'pauschal', items: [] }, { name: 'Auftragspauschale', kind: 'pauschal', items: [] }] }));
  P.db.prepare("UPDATE ea_events SET customer_name = 'Kunde Test GmbH', location_name = 'Halle Test', location_address = 'Musterweg 3, 80331 München' WHERE project_id = '13'").run();
  const r = await admin.call('GET', '/api/admin/eventabschluss/woche');
  assert.equal(r.status, 200);
  // Vorbei (12), zu weit weg (30) und abgesagt (31) fehlen
  assert.deepEqual(r.json.events.map(e => e.projectId), ['13']);
  const e = r.json.events[0];
  assert.equal(e.name, 'Morgen');
  assert.equal(e.number, '1235');
  assert.equal(e.status, 'Bestätigt');
  assert.ok(e.start && e.end);
  assert.equal(e.customer, 'Kunde Test GmbH');
  assert.deepEqual(e.location, { name: 'Halle Test', address: 'Musterweg 3, 80331 München' });
  assert.deepEqual(e.crew.map(c => [c.name, c.hasAccount]), [['Max Beispiel', true]]);
  assert.ok(e.crew[0].start && e.crew[0].end);
  assert.deepEqual(e.material, ['Cocktails und Longdrinks', 'Getränke', 'Kaffee'], 'nur Gruppennamen, Pauschalen fallen weg');
  assert.equal((await a.call('GET', '/api/admin/eventabschluss/woche')).status, 403);
});

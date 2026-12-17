'use strict';
// Einsätze: Einsatz absagen mit Grund, Admin bestätigt oder lehnt ab, danach plant das Büro in Rentman neu.
// Nur erfundene Personen, Projekte und Gründe.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

const NOW = Date.parse('2027-06-01T08:00:00Z');
let P, max, lisa, chef, maxId, lisaId, pushes, calls, eaPushes, now;
const REASON = 'Erfundener Grund: Prüfung an der Uni';

const event = (id, name, start, end) => {
  P.db.prepare(`INSERT INTO ea_events (project_id, number, name, status_name, confirmed_seen, cancelled, gone, first_start, last_start, last_end)
    VALUES (?, ?, ?, 'Bestätigt', 1, 0, 0, ?, ?, ?)`).run(id, '2027-' + id, name, start, start, end);
};
const assign = (project, crew, start, end) => P.db.prepare('INSERT OR REPLACE INTO ea_assignments (project_id, crew_id, start, end) VALUES (?, ?, ?, ?)').run(project, crew, start, end);

test.before(async () => {
  P = await startPortal();
  maxId = P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  lisaId = P.addUser('lisa', 'passwort-lisa-1', 'employee', 'Lisa Muster');
  P.addUser('chef', 'passwort-chef-1', 'admin', 'Chef Beispiel');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE id = ?").run(maxId);
  P.db.prepare("UPDATE users SET rentman_crew_id = '8' WHERE id = ?").run(lisaId);
  P.db.prepare("INSERT INTO ea_crew (id, name) VALUES ('7', 'Max Beispiel'), ('8', 'Lisa Muster'), ('9', 'Tom Vorschlag')").run();
  P.db.prepare("INSERT INTO user_programs (user_id, program) VALUES (?, 'einsatz')").run(maxId);
  now = NOW;
  P.app.locals.einsatzNow = () => now;
  P.app.locals.eventabschlussNow = () => now;
  pushes = []; calls = []; eaPushes = [];
  P.app.locals.einsatzPush = (to, title, body, url) => { pushes.push([to, title, body, url]); };
  P.app.locals.eventabschlussPush = (to, title, body) => { eaPushes.push([to, title, body]); };
  P.app.locals.einsatzRentman = {
    fetchInvitations: async () => [],
    createAvailability: async (crew, body) => { calls.push(['create', crew, body.status, body.start, body.end]); return { id: '700' }; },
    updateAvailability: async () => {}, deleteAvailability: async () => {}, listAvailability: async () => [],
  };
  event('801', 'Sommerfest Beispiel', '2027-06-12T14:00:00Z', '2027-06-12T22:00:00Z');
  assign('801', '7', '2027-06-12T14:00:00Z', '2027-06-12T22:00:00Z');
  assign('801', '8', '2027-06-12T15:00:00Z', '2027-06-12T22:00:00Z');
  event('802', 'Firmenfeier Muster', '2027-06-02T16:00:00Z', '2027-06-02T23:00:00Z');   // in 32 Stunden
  assign('802', '7', '2027-06-02T16:00:00Z', '2027-06-02T23:00:00Z');
  event('803', 'Hochzeit Beispiel', '2027-06-20T14:00:00Z', '2027-06-20T22:00:00Z');
  assign('803', '7', '2027-06-20T14:00:00Z', '2027-06-20T22:00:00Z');
  // Verfügbarkeitsanfrage zu 801: Tom hat in Rentman zugesagt, Lisa ist schon eingeteilt.
  P.db.prepare(`INSERT INTO ei_invitations (id, crew_id, start, end, project_id, project_name, rentman_answer, first_seen, last_seen)
    VALUES ('901', '9', '2027-06-12T14:00:00Z', '2027-06-12T22:00:00Z', '801', 'Sommerfest Beispiel', 'yes', 'x', 'x'),
           ('902', '8', '2027-06-12T14:00:00Z', '2027-06-12T22:00:00Z', '801', 'Sommerfest Beispiel', 'yes', 'x', 'x')`).run();
  max = P.client(); lisa = P.client(); chef = P.client();
  await max.login('max', 'passwort-max-1');
  await lisa.login('lisa', 'passwort-lisa-1');
  await chef.login('chef', 'passwort-chef-1');
});
test.after(() => P.close());

test('Regeln: unter 48 Stunden 409, Grund zu kurz 400, nicht eingeteilt 404, ohne Freischaltung 403', async () => {
  let r = await max.call('POST', '/api/einsatz/absage', { projectId: '802', reason: REASON });
  assert.equal(r.status, 409);
  assert.match(r.json.error, /Kurzfristig/);
  r = await max.call('POST', '/api/einsatz/absage', { projectId: '801', reason: 'zu kurz' });
  assert.equal(r.status, 400);
  r = await max.call('POST', '/api/einsatz/absage', { projectId: '999', reason: REASON });
  assert.equal(r.status, 404);
  r = await lisa.call('POST', '/api/einsatz/absage', { projectId: '801', reason: REASON });
  assert.equal(r.status, 403);
});

test('Absage anfragen: Push an Admins, doppelt 409, /mine zeigt Stand, Frist und Büronummer', async () => {
  process.env.BUERO_TELEFON = '089 000000';
  const r = await max.call('POST', '/api/einsatz/absage', { projectId: '801', reason: REASON });
  assert.equal(r.status, 200);
  assert.equal(r.json.absage.state, 'angefragt');
  assert.deepEqual(pushes, [['admins', 'Absage angefragt', 'Max Beispiel möchte Sommerfest Beispiel am Sa 12.06. absagen.', '/admin.html#verfuegbarkeiten']]);
  const again = await max.call('POST', '/api/einsatz/absage', { projectId: '801', reason: REASON });
  assert.equal(again.status, 409);
  const mine = (await max.call('GET', '/api/eventabschluss/mine')).json;
  assert.equal(mine.pilot, true);
  assert.deepEqual(mine.cancel['801'], { id: r.json.absage.id, state: 'angefragt' });
  assert.equal(mine.cancelUntil['801'], '2027-06-10T14:00:00.000Z');
  assert.equal(mine.officePhone, '089 000000');
  assert.ok(mine.week.some(w => w.id === '801' || w.projectId === '801'));
});

test('Zurückziehen: nur eigene, nur solange angefragt', async () => {
  const id = P.db.prepare("SELECT id FROM ei_cancellations WHERE project_id = '801'").get().id;
  assert.equal((await lisa.call('DELETE', `/api/einsatz/absage/${id}`)).status, 403);
  P.db.prepare("INSERT INTO user_programs (user_id, program) VALUES (?, 'einsatz')").run(lisaId);
  assert.equal((await lisa.call('DELETE', `/api/einsatz/absage/${id}`)).status, 404);
  const r = await max.call('DELETE', `/api/einsatz/absage/${id}`);
  assert.equal(r.status, 200);
  assert.equal(P.db.prepare('SELECT state FROM ei_cancellations WHERE id = ?').get(id).state, 'zurueckgezogen');
  assert.equal((await max.call('DELETE', `/api/einsatz/absage/${id}`)).status, 409);
});

test('Admin-Liste mit Vorschlägen, nur für Admins', async () => {
  pushes.length = 0;
  await max.call('POST', '/api/einsatz/absage', { projectId: '801', reason: REASON });
  assert.equal((await max.call('GET', '/api/admin/einsatz/absagen')).status, 403);
  const list = (await chef.call('GET', '/api/admin/einsatz/absagen')).json.absagen;
  const a = list.find(x => x.state === 'angefragt');
  assert.equal(a.name, 'Max Beispiel');
  assert.equal(a.projectName, 'Sommerfest Beispiel');
  assert.equal(a.reason, REASON);
  assert.deepEqual(a.suggestions, ['Tom Vorschlag']);
});

test('Ablehnen: Push mit Notiz, bleibt eingeteilt', async () => {
  pushes.length = 0;
  const id = P.db.prepare("SELECT id FROM ei_cancellations WHERE project_id = '801' AND state = 'angefragt'").get().id;
  assert.equal((await chef.call('POST', `/api/admin/einsatz/absage/${id}`, { decision: 'vielleicht' })).status, 400);
  const r = await chef.call('POST', `/api/admin/einsatz/absage/${id}`, { decision: 'abgelehnt', note: 'Bitte ruf mich kurz an.' });
  assert.equal(r.status, 200);
  assert.deepEqual(pushes, [[{ user: maxId }, 'Absage abgelehnt', 'Sommerfest Beispiel am Sa 12.06.: Bitte ruf mich kurz an.', '/employee.html']]);
  assert.equal((await chef.call('POST', `/api/admin/einsatz/absage/${id}`, { decision: 'bestaetigt' })).status, 409);
});

test('Bestätigen: N-Eintrag in Rentman, Event ausgeblendet, ausgetragen merkt der Lauf', async () => {
  pushes.length = 0;
  const r0 = await max.call('POST', '/api/einsatz/absage', { projectId: '803', reason: REASON });
  pushes.length = 0;
  const r = await chef.call('POST', `/api/admin/einsatz/absage/${r0.json.absage.id}`, { decision: 'bestaetigt' });
  assert.equal(r.status, 200);
  assert.deepEqual(pushes, [[{ user: maxId }, 'Absage bestätigt', 'Hochzeit Beispiel am So 20.06.: Du bist ausgetragen.', '/employee.html']]);
  assert.deepEqual(calls, [['create', '7', 'N', '2027-06-20T14:00:00Z', '2027-06-20T22:00:00Z']]);
  const mine = (await max.call('GET', '/api/eventabschluss/mine')).json;
  assert.ok(!mine.week.some(w => w.id === '803' || w.projectId === '803'));
  let row = P.db.prepare('SELECT * FROM ei_cancellations WHERE id = ?').get(r0.json.absage.id);
  assert.equal(row.rentman_cleared_at, null);
  await P.app.locals.einsatzJobs.run();
  assert.equal(P.db.prepare('SELECT rentman_cleared_at FROM ei_cancellations WHERE id = ?').get(row.id).rentman_cleared_at, null);
  P.db.prepare("DELETE FROM ea_assignments WHERE project_id = '803' AND crew_id = '7'").run();
  await P.app.locals.einsatzJobs.run();
  assert.ok(P.db.prepare('SELECT rentman_cleared_at FROM ei_cancellations WHERE id = ?').get(row.id).rentman_cleared_at);
});

test('Erinnerung „Abschlussliste ausfüllen“ übergeht bestätigte Absage', async () => {
  // Zweite Einteilung in 803 bleibt (Büro hat noch nicht ausgetragen): Erinnerung am Ende nur an Lisa.
  assign('803', '7', '2027-06-20T14:00:00Z', '2027-06-20T22:00:00Z');
  assign('803', '8', '2027-06-20T14:00:00Z', '2027-06-20T22:00:00Z');
  now = Date.parse('2027-06-20T22:30:00Z');
  await P.app.locals.eventabschlussReminders.run();
  const fill = eaPushes.filter(p => p[1] === 'Abschlussliste ausfüllen');
  assert.deepEqual(fill.map(p => p[0]), [{ user: lisaId }]);
});

'use strict';
// Meldungen zum Eventabschluss: überfällig ab 1 Tag, Push an die Mitarbeiter am Eventende, Push an die Admins bei
// überfälliger Liste, Hinweis und Push „Rechnung stellen“ nur an den Inhaber. Nur Testpersonen und erfundene Events.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');
const { applySync } = require('../modules/eventabschluss/sync');
const { setMeta } = require('../modules/eventabschluss/schema');

const H = 3600 * 1000;
const NOW = Date.parse('2026-12-14T12:00:00Z');
const iso = ms => new Date(ms).toISOString();
let P, inhaber, buero, max, maxId, lisaId, pushes;

test.before(async () => {
  P = await startPortal();
  P.addUser('inhaber', 'passwort-inhaber-1', 'admin', 'Inhaber Beispiel');
  P.addUser('buero', 'passwort-buero-1', 'admin', 'Büro Beispiel');
  maxId = P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  lisaId = P.addUser('lisa', 'passwort-lisa-1', 'employee', 'Lisa Muster');
  applySync(P.db, {
    crew: [{ id: '7', name: 'Max Beispiel', email: null }, { id: '8', name: 'Lisa Muster', email: null }],
    projects: ['21', '22', '23', '24', '25'].map((id, i) => ({ id, number: `90${i}`, name: `Testfest ${id}`, statusName: 'Bestätigt' })),
    assignments: [
      { projectId: '21', crewId: '7', start: iso(NOW - 7 * H), end: iso(NOW - 1 * H) },    // gerade vorbei
      { projectId: '21', crewId: '8', start: iso(NOW - 7 * H), end: iso(NOW - 2 * H) },
      { projectId: '22', crewId: '7', start: iso(NOW - 36 * H), end: iso(NOW - 30 * H) },  // seit 6 Stunden überfällig
      { projectId: '23', crewId: '7', start: iso(NOW - 80 * H), end: iso(NOW - 72 * H) },  // schon lange überfällig
      { projectId: '24', crewId: '8', start: iso(NOW + 20 * H), end: iso(NOW + 26 * H) },  // kommt noch
      { projectId: '25', crewId: '8', start: iso(NOW - 6 * H), end: iso(NOW - 2 * H) },    // vorbei, Liste schon da
    ],
  }, NOW);
  setMeta(P.db, 'ab', '2000-01-01');
  P.db.prepare(`INSERT INTO ea_reports (project_id, status, data, snapshot, by_name, at) VALUES ('25', 'eingegangen', '{}', '{}', 'Lisa Muster', ?)`).run(iso(NOW - H));
  P.app.locals.eventabschlussNow = () => NOW;
  pushes = [];
  P.app.locals.eventabschlussPush = (to, title, body, url) => { pushes.push([to, title, body, url]); };
  inhaber = P.client(); buero = P.client(); max = P.client();
  await inhaber.login('inhaber', 'passwort-inhaber-1');
  await buero.login('buero', 'passwort-buero-1');
  await max.login('max', 'passwort-max-1');
});
test.after(() => P.close());

test('überfällig schon ab 1 Tag nach dem Event', async () => {
  const list = (await inhaber.call('GET', '/api/admin/eventabschluss')).json;
  const overdue = Object.fromEntries(list.open.map(e => [e.projectId, e.overdue]));
  assert.deepEqual(overdue, { 21: false, 22: true, 23: true });
  assert.equal(list.counts.overdue, 2);
});

test('Erinnerungen: Mitarbeiter am Eventende, Admins bei überfälliger Liste, jede nur einmal', async () => {
  pushes.length = 0;
  await P.app.locals.eventabschlussReminders.run(NOW);
  const sorted = pushes.map(p => JSON.stringify(p)).sort().map(s => JSON.parse(s));
  assert.deepEqual(sorted, [
    ['admins', 'Abschlussliste überfällig', 'Testfest 22: Die Abschlussliste fehlt seit über einem Tag.', '/admin.html#eventabschluss=22'],
    [{ user: maxId }, 'Abschlussliste ausfüllen', 'Testfest 21 ist vorbei. Bitte fülle die Abschlussliste aus.', '/eventabschluss.html?id=21'],
    [{ user: lisaId }, 'Abschlussliste ausfüllen', 'Testfest 21 ist vorbei. Bitte fülle die Abschlussliste aus.', '/eventabschluss.html?id=21'],
  ].map(s => JSON.stringify(s)).sort().map(s => JSON.parse(s)));
  pushes.length = 0;
  await P.app.locals.eventabschlussReminders.run(NOW + 10 * 60 * 1000);
  assert.deepEqual(pushes, [], 'nicht noch einmal');
});

test('„Rechnungen stellen“ nur für den Inhaber, Push bei Eingang nur an ihn', async () => {
  pushes.length = 0;
  const { fieldsFor } = require('../modules/eventabschluss/logic');
  const report = {
    counts: Object.fromEntries(fieldsFor(null).counts.map(c => [c.key, '0'])), diverse: { n: '', text: '' }, other: [],
    times: [{ name: 'Max Beispiel', crewId: '7', day: '2026-12-14', arrive: '05:00', leave: '11:00' }],
    issues: { any: false, list: [], text: '' },
  };
  assert.equal((await max.call('POST', '/api/eventabschluss/event/21', report)).status, 200);
  assert.deepEqual(pushes, [['owner', 'Abschlussliste eingegangen', 'Testfest 21: Die Rechnung kann gestellt werden.', '/admin.html#eventabschluss=21']]);
  const mine = (await inhaber.call('GET', '/api/admin/eventabschluss')).json;
  assert.ok(mine.counts.invoice >= 1);
  assert.ok(mine.toInvoice.some(e => e.projectId === '21'));
  const other = (await buero.call('GET', '/api/admin/eventabschluss')).json;
  assert.equal(other.counts.invoice, 0);
  assert.deepEqual(other.toInvoice, []);
  assert.ok(other.done.some(e => e.projectId === '21'), 'die Liste selbst sieht jeder Admin');
});

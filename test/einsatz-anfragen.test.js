'use strict';
// Einsätze: Verfügbarkeitsanfragen aus Rentman lesen, in der App je Tag beantworten, als Verfügbarkeit in Rentman
// eintragen (mit Wiederholung bei Fehlern, ohne doppelte Einträge). Nur erfundene Personen und Projekte.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

const H = 3600000, DAY = 24 * H;
const NOW = Date.parse('2027-06-01T08:00:00Z');
const iso = ms => new Date(ms).toISOString();
let P, max, lisa, maxId, pushes, calls, invitations, failCreate, existing, failList = false;

// Zweitägige Anfrage: Sa 05.06. 10 Uhr bis So 06.06. 22 Uhr (Berlin), mit Funktion; dazu eine ohne Funktion.
const INV1 = { id: 101, type: 'availability', crewmember: '/crew/7', function: '/projectfunctions/31', start: '2027-06-05T08:00:00Z', end: '2027-06-06T20:00:00Z',
  expiration_date: '2027-06-04T20:00:00Z', remark: 'Wer kann am Wochenende?', accepted: false, responded_timestamp: null };
const INV2 = { id: 102, type: 'availability', crewmember: '/crew/7', function: null, start: '2027-06-12T14:00:00Z', end: '2027-06-12T22:00:00Z',
  expiration_date: null, remark: '', accepted: false, responded_timestamp: null };
const OTHER = { id: 103, type: 'availability', crewmember: '/crew/8', function: null, start: '2027-06-12T14:00:00Z', end: '2027-06-12T22:00:00Z', accepted: false, responded_timestamp: null };
// Planungsentwurf: Einladung für eine Funktion; Rentman plant bei „Ja“ unsichtbar ein. Die App liest sie wie eine Verfügbarkeitsanfrage.
const DRAFT = { id: 105, type: 'draft_planning', crewmember: '/crew/7', function: '/projectfunctions/31', start: '2027-06-19T14:00:00Z', end: '2027-06-19T22:00:00Z',
  expiration_date: null, remark: '', accepted: false, responded_timestamp: null };
const FINAL = { id: 106, type: 'final_planning', crewmember: '/crew/7', function: '/projectfunctions/31', start: '2027-06-26T14:00:00Z', end: '2027-06-26T22:00:00Z' };
const RESERVATION = { id: 104, type: 'reservation', crewmember: '/crew/7', start: '2027-06-20T14:00:00Z', end: '2027-06-20T22:00:00Z' };

test.before(async () => {
  P = await startPortal();
  maxId = P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  P.addUser('lisa', 'passwort-lisa-1', 'employee', 'Lisa Muster');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE username = 'max'").run();
  P.db.prepare("UPDATE users SET rentman_crew_id = '8' WHERE username = 'lisa'").run();
  P.db.prepare("INSERT INTO user_programs (user_id, program) VALUES (?, 'einsatz')").run(maxId);
  P.app.locals.einsatzNow = () => NOW;
  pushes = []; calls = []; invitations = []; failCreate = null; existing = [];
  P.app.locals.einsatzPush = (to, title, body, url) => { pushes.push([to, title, body, url]); };
  let nextId = 500;
  P.app.locals.einsatzRentman = {
    fetchInvitations: async () => { if (invitations === 'kaputt') throw Object.assign(new Error('weg'), { status: 502 }); return invitations; },
    fetchFunction: async id => (id === '31' ? { projectId: '501', name: 'Barkeeper' } : null),
    fetchProject: async id => (id === '501' ? { name: 'Sommerfest Beispiel', number: '2027-12' } : null),
    createAvailability: async (crew, body) => {
      calls.push(['create', crew, body.status, body.start, body.remark]);
      if (failCreate) { const e = failCreate; failCreate = null; throw e; }
      return { id: String(nextId++) };
    },
    updateAvailability: async (id, body) => { calls.push(['update', id, body.status]); },
    deleteAvailability: async id => { calls.push(['delete', id]); },
    listAvailability: async crew => {
      calls.push(['list', crew]);
      if (failList) throw Object.assign(new Error('Rentman antwortet mit Fehler 502'), { status: 502 });
      return existing;
    },
  };
  max = P.client(); lisa = P.client();
  await max.login('max', 'passwort-max-1');
  await lisa.login('lisa', 'passwort-lisa-1');
});
test.after(() => P.close());
const run = () => P.app.locals.einsatzJobs.run();

test('Einladungen lesen: Push nur an Testpersonen, nur einmal, nicht beim allerersten Lauf', async () => {
  invitations = [INV1];
  await run();   // erster Lauf: alles Bekannte still merken
  assert.deepEqual(pushes, []);
  invitations = [INV1, INV2, OTHER, RESERVATION, DRAFT, FINAL];
  await run();
  assert.deepEqual(pushes, [[{ user: maxId }, 'Hast du Zeit?', 'Verfügbarkeitsanfrage, Sa 12.06., 16:00 bis 00:00 Uhr', '/employee.html'],
    [{ user: maxId }, 'Hast du Zeit?', 'Sommerfest Beispiel, Sa 19.06., 16:00 bis 00:00 Uhr', '/employee.html']]);
  await run();
  assert.equal(pushes.length, 2);
  assert.equal(P.db.prepare("SELECT COUNT(*) n FROM ei_invitations WHERE id = '104'").get().n, 0, 'Reservierungen nicht');
  assert.equal(P.db.prepare("SELECT COUNT(*) n FROM ei_invitations WHERE id = '106'").get().n, 0, 'Fest planen nicht');
});

test('Karten: Projekt, Funktion, Tage; nur für Testpersonen', async () => {
  assert.equal((await lisa.call('GET', '/api/einsatz/anfragen')).status, 403);
  const r = (await max.call('GET', '/api/einsatz/anfragen')).json;
  assert.equal(r.anfragen.length, 3);
  const d = r.anfragen.find(x => x.id === '105');
  assert.equal(d.projectName, 'Sommerfest Beispiel', 'Planungsentwurf mit Projekt');
  assert.equal(d.fn, 'Barkeeper');
  const a = r.anfragen.find(x => x.id === '101');
  assert.equal(a.projectName, 'Sommerfest Beispiel');
  assert.equal(a.fn, 'Barkeeper');
  assert.equal(a.remark, 'Wer kann am Wochenende?');
  assert.deepEqual(a.days.map(d => d.day), ['2027-06-05', '2027-06-06']);
  assert.equal(a.done, false);
  assert.equal(r.anfragen.find(x => x.id === '102').projectName, null);
});

test('Antworten je Tag: Verfügbarkeit B und N in Rentman, Umstellen ändert denselben Eintrag', async () => {
  calls.length = 0;
  const r = await max.call('PUT', '/api/einsatz/anfragen/101', { answers: [{ day: '2027-06-05', answer: 'yes' }, { day: '2027-06-06', answer: 'no' }], note: 'Erst ab 12 Uhr' });
  assert.equal(r.status, 200);
  assert.deepEqual(calls, [
    ['create', '7', 'B', '2027-06-05T08:00:00.000Z', 'Über die Munich-Flavour-App: Erst ab 12 Uhr'],
    ['create', '7', 'N', '2027-06-05T22:00:00.000Z', 'Über die Munich-Flavour-App: Erst ab 12 Uhr'],
  ]);
  assert.equal(r.json.anfrage.done, true);
  assert.deepEqual(r.json.anfrage.days.map(d => [d.answer, d.sync]), [['yes', 'ok'], ['no', 'ok']]);
  calls.length = 0;
  await max.call('PUT', '/api/einsatz/anfragen/101', { answers: [{ day: '2027-06-06', answer: 'yes' }], note: 'Erst ab 12 Uhr' });
  assert.deepEqual(calls, [['update', '501', 'B']]);
});

test('Nur die Notiz ändern: auch nicht mitgeschickte Tage bekommen die neue Bemerkung', async () => {
  calls.length = 0;
  const r = await max.call('PUT', '/api/einsatz/anfragen/101', { answers: [{ day: '2027-06-05', answer: 'yes' }], note: 'Doch ganztags' });
  assert.equal(r.status, 200);
  assert.deepEqual(calls.slice().sort(), [['update', '500', 'B'], ['update', '501', 'B']]);
  const remarks = P.db.prepare("SELECT v.remark FROM ei_answers a JOIN ei_avail v ON v.id = a.avail_id WHERE a.invitation_id = '101' ORDER BY a.day").all().map(x => x.remark);
  assert.deepEqual(remarks, ['Über die Munich-Flavour-App: Doch ganztags', 'Über die Munich-Flavour-App: Doch ganztags']);
});

test('Fehler beim Eintragen: bleibt sichtbar und der nächste Lauf versucht es erneut', async () => {
  calls.length = 0;
  failCreate = Object.assign(new Error('Rentman antwortet mit Fehler 403'), { status: 403 });
  const r = await max.call('PUT', '/api/einsatz/anfragen/102', { answers: [{ day: '2027-06-12', answer: 'yes' }] });
  assert.equal(r.json.anfrage.days[0].sync, 'error');
  await run();
  assert.deepEqual(calls.filter(c => c[0] === 'create').length, 2);
  const again = (await max.call('GET', '/api/einsatz/anfragen')).json.anfragen.find(x => x.id === '102');
  assert.equal(again.days[0].sync, 'ok');
});

test('Unsichere Antwort von Rentman: erst nachsehen, nicht doppelt anlegen', async () => {
  invitations = [INV1, INV2, OTHER, { ...INV2, id: 105, start: '2027-06-19T14:00:00Z', end: '2027-06-19T22:00:00Z' }];
  await run();
  calls.length = 0;
  failCreate = Object.assign(new Error('Rentman nicht erreichbar'), { status: 502, unsicher: true });
  await max.call('PUT', '/api/einsatz/anfragen/105', { answers: [{ day: '2027-06-19', answer: 'no' }] });
  existing = [{ id: 900, start: '2027-06-19T14:00:00+00:00', end: '2027-06-19T22:00:00+00:00', remark: 'Über die Munich-Flavour-App', status: 'N' }];
  calls.length = 0;
  await run();
  assert.deepEqual(calls.filter(c => c[0] !== 'list' || c[1] === '7'), [['list', '7'], ['update', '900', 'N']]);
});

test('Fremde Einladung 404, falscher Tag 400', async () => {
  assert.equal((await max.call('PUT', '/api/einsatz/anfragen/103', { answers: [{ day: '2027-06-12', answer: 'yes' }] })).status, 404);
  assert.equal((await max.call('PUT', '/api/einsatz/anfragen/101', { answers: [{ day: '2027-06-09', answer: 'yes' }] })).status, 400);
  assert.equal((await max.call('PUT', '/api/einsatz/anfragen/101', { answers: [{ day: '2027-06-05', answer: 'vielleicht' }] })).status, 400);
});

test('Rentman nicht lesbar: nichts verschwindet; Einladung zurückgezogen: eigene Einträge werden gelöscht', async () => {
  invitations = 'kaputt';
  calls.length = 0;
  await run();
  assert.equal(calls.filter(c => c[0] === 'delete').length, 0);
  assert.equal((await max.call('GET', '/api/einsatz/anfragen')).json.anfragen.length, 3);
  invitations = [INV2, OTHER];
  await run();
  assert.equal(calls.filter(c => c[0] === 'delete').length, 0, 'einmal fehlend löscht noch nichts');
  await run();
  assert.deepEqual(calls.filter(c => c[0] === 'delete').map(c => c[1]).sort(), ['500', '501', '900']);
  assert.deepEqual((await max.call('GET', '/api/einsatz/anfragen')).json.anfragen.map(a => a.id), ['102']);
});

test('Abgelaufene Anfragen verschwinden, beantworten geht dann nicht mehr', async () => {
  P.app.locals.einsatzNow = () => Date.parse('2027-06-12T15:00:00Z');
  try {
    assert.equal((await max.call('GET', '/api/einsatz/anfragen')).json.anfragen.length, 0);
    assert.equal((await max.call('PUT', '/api/einsatz/anfragen/102', { answers: [{ day: '2027-06-12', answer: 'no' }] })).status, 409);
  } finally { P.app.locals.einsatzNow = () => NOW; }
});

test('Unsicher angelegt und Nachsehen scheitert: es wird nicht blind neu angelegt', async () => {
  const INV = { ...INV2, id: 120, start: '2027-07-03T14:00:00Z', end: '2027-07-03T22:00:00Z' };
  invitations = [INV2, OTHER, INV];
  await run();
  failCreate = Object.assign(new Error('Rentman nicht erreichbar'), { status: 502, unsicher: true });
  await max.call('PUT', '/api/einsatz/anfragen/120', { answers: [{ day: '2027-07-03', answer: 'yes' }] });
  failList = true;
  calls.length = 0;
  try { await run(); } finally { failList = false; }
  assert.equal(calls.filter(c => c[0] === 'create').length, 0, 'ohne Nachsehen kein zweites Anlegen');
  existing = [];
  calls.length = 0;
  await run();
  const list = calls.findIndex(c => c[0] === 'list' && c[1] === '7');
  const create = calls.findIndex(c => c[0] === 'create' && c[3] === '2027-07-03T14:00:00.000Z');
  assert.ok(list >= 0 && create > list, JSON.stringify(calls));
});

test('Leere oder lückenhafte Liste löscht nichts; zurückgezogen erst nach zwei Läufen; kommt sie wieder, wird neu eingetragen', async () => {
  const INV = { ...INV2, id: 121, start: '2027-07-10T14:00:00Z', end: '2027-07-10T22:00:00Z' };
  invitations = [INV2, OTHER, INV];
  await run();
  await max.call('PUT', '/api/einsatz/anfragen/121', { answers: [{ day: '2027-07-10', answer: 'yes' }] });
  const own = () => P.db.prepare("SELECT v.rentman_id, v.state FROM ei_answers a JOIN ei_avail v ON v.id = a.avail_id WHERE a.invitation_id = '121'").get();
  assert.equal(own().state, 'ok');
  const rid = own().rentman_id;
  const deletes = () => calls.filter(c => c[0] === 'delete' && c[1] === rid).map(c => c[1]);
  calls.length = 0;
  invitations = [];
  await run(); await run();
  assert.deepEqual(deletes(), [], 'leere Liste löscht nichts');
  invitations = [INV2, OTHER];
  await run();
  invitations = [INV2, OTHER, INV];
  await run();
  invitations = [INV2, OTHER];
  await run();
  assert.deepEqual(deletes(), [], 'Fehlen zählt nur am Stück');
  await run();
  assert.deepEqual(deletes(), [rid]);
  calls.length = 0;
  invitations = [INV2, OTHER, INV];
  await run();
  assert.equal(calls.filter(c => c[0] === 'create' && c[3] === '2027-07-10T14:00:00.000Z').length, 1, 'kommt sie wieder, wird neu eingetragen');
  const card = (await max.call('GET', '/api/einsatz/anfragen')).json.anfragen.find(a => a.id === '121');
  assert.equal(card.days[0].sync, 'ok');
});

test('Nach Ablauf der Antwortfrist fehlende Anfrage: eigene Einträge bleiben in Rentman', async () => {
  const INV = { ...INV2, id: 122, start: '2027-07-17T14:00:00Z', end: '2027-07-17T22:00:00Z', expiration_date: '2027-06-01T12:00:00Z' };
  invitations = [INV2, OTHER, INV];
  await run();
  await max.call('PUT', '/api/einsatz/anfragen/122', { answers: [{ day: '2027-07-17', answer: 'yes' }] });
  P.app.locals.einsatzNow = () => NOW + 6 * H;
  try {
    invitations = [INV2, OTHER];
    const rid = P.db.prepare("SELECT v.rentman_id FROM ei_answers a JOIN ei_avail v ON v.id = a.avail_id WHERE a.invitation_id = '122'").get().rentman_id;
    calls.length = 0;
    await run(); await run();
    assert.equal(P.db.prepare("SELECT gone FROM ei_invitations WHERE id = '122'").get().gone, 1);
    assert.equal(calls.filter(c => c[0] === 'delete' && c[1] === rid).length, 0);
  } finally { P.app.locals.einsatzNow = () => NOW; }
});

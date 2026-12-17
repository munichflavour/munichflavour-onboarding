'use strict';
// Einsätze: eigener Rentman-Zugang (nur erlaubte Pfade, Token nie im Fehlertext) und Prüfseite nur für den Inhaber.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../modules/einsatz/rentman');
const { startPortal } = require('./portal-helpers');

const TOKEN = 'geheim-test-token-123';
function withFetch(fn, impl) {
  return async () => {
    const old = global.fetch, oldEnv = process.env.RENTMAN_API;
    process.env.RENTMAN_API = TOKEN;
    const calls = [];
    global.fetch = async (url, opts) => { calls.push({ url: String(url), method: opts.method, body: opts.body }); return impl(String(url), opts); };
    try { await fn(calls); } finally { global.fetch = old; if (oldEnv === undefined) delete process.env.RENTMAN_API; else process.env.RENTMAN_API = oldEnv; }
  };
}
const json = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });

test('Verfügbarkeit anlegen: POST an /crew/7/crewavailability mit Status und Bemerkung', withFetch(async calls => {
  const r = await R.createAvailability('7', { start: 'a', end: 'b', status: 'B', remark: 'Über die Munich-Flavour-App' });
  assert.equal(r.id, '55');
  assert.equal(calls[0].method, 'POST');
  assert.ok(calls[0].url.endsWith('/crew/7/crewavailability'));
  assert.deepEqual(JSON.parse(calls[0].body), { start: 'a', end: 'b', status: 'B', remark: 'Über die Munich-Flavour-App' });
}, () => json(200, { data: { id: 55 } })));

test('Nur erlaubte Pfade: kein Löschen von Projekten, keine fremden Ids', async () => {
  await assert.rejects(() => R.request('DELETE', '/projects/1'), e => e.status === 405);
  await assert.rejects(() => R.deleteAvailability('1; DROP'), e => e.status === 400);
  await assert.rejects(() => R.createAvailability('../x', { start: 'a', end: 'b', status: 'B', remark: 'x' }), e => e.status === 400);
});

test('Fehlertext ohne Token, Serverfehler beim Schreiben gilt als unsicher', withFetch(async () => {
  await assert.rejects(() => R.updateAvailability('9', { status: 'N' }), e => {
    assert.ok(!String(e.detail).includes(TOKEN));
    assert.equal(e.unsicher, true);
    return e.status === 500;
  });
}, () => ({ ok: false, status: 500, json: async () => ({}), text: async () => `kaputt ${TOKEN}` })));

test('Netzwerkfehler beim Anlegen: unsicher, kein zweiter Versuch', withFetch(async calls => {
  await assert.rejects(() => R.createAvailability('7', { start: 'a', end: 'b', status: 'B', remark: 'x' }), e => e.unsicher === true);
  assert.equal(calls.length, 1);
}, () => { throw new Error('offline'); }));

test('Einladungen lesen: alle Seiten', withFetch(async calls => {
  const rows = await R.fetchInvitations();
  assert.equal(rows.length, 2);
  assert.ok(calls[0].url.includes('/invitations'));
}, () => json(200, { data: [{ id: 1 }, { id: 2 }] })));

let P, inhaber, buero;
test.describe('Prüfseite', () => {
  test.before(async () => {
    P = await startPortal();
    P.addUser('inhaber', 'passwort-inhaber-1', 'admin', 'Inhaber Beispiel');
    P.addUser('buero', 'passwort-buero-1', 'admin', 'Büro Beispiel');
    inhaber = P.client(); buero = P.client();
    await inhaber.login('inhaber', 'passwort-inhaber-1');
    await buero.login('buero', 'passwort-buero-1');
  });
  test.after(() => P.close());

  test('nur der Inhaber', async () => {
    assert.equal((await buero.call('GET', '/api/admin/einsatz/diagnose')).status, 403);
    assert.equal((await buero.call('POST', '/api/admin/einsatz/diagnose/schreibtest')).status, 403);
  });

  test('Lesen: Anzahl je Art und Feldnamen, keine Namen', async () => {
    P.db.prepare("INSERT INTO users (username, password_hash, full_name, role, rentman_crew_id) VALUES ('max', 'x', 'Max Beispiel', 'employee', '7')").run();
    P.app.locals.einsatzRentman = {
      fetchInvitations: async () => [
        { id: 1, type: 'availability', crewmember: '/crew/7', function: '/projectfunctions/3', remark: 'Hallo Max' },
        { id: 2, type: 'availability', crewmember: '/crew/8', function: null },
        { id: 3, type: 'reservation', crewmember: '/crew/7' },
      ],
    };
    const r = await inhaber.call('GET', '/api/admin/einsatz/diagnose');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.arten, { availability: 2, reservation: 1 });
    assert.equal(r.json.verfuegbarkeit.mitFunktion, 1);
    assert.equal(r.json.verfuegbarkeit.mitAppKonto, 1);
    assert.ok(r.json.felder.includes('remark'));
    assert.ok(!r.text.includes('Hallo Max') && !r.text.includes('Max Beispiel'));
  });

  test('Schreibtest: ohne Testperson 409, sonst anlegen, finden, löschen', async () => {
    assert.equal((await inhaber.call('POST', '/api/admin/einsatz/diagnose/schreibtest')).status, 409);
    const uid = P.db.prepare("SELECT id FROM users WHERE username = 'max'").get().id;
    P.db.prepare("INSERT INTO user_programs (user_id, program) VALUES (?, 'einsatz')").run(uid);
    const log = [], starts = [];
    P.app.locals.einsatzRentman = {
      createAvailability: async (crew, body) => { log.push(['create', crew, body.status]); starts.push(body.start, body.end); return { id: '77' }; },
      listAvailability: async crew => { log.push(['list', crew]); return [{ id: 77 }]; },
      deleteAvailability: async id => { log.push(['delete', id]); },
    };
    const r = await inhaber.call('POST', '/api/admin/einsatz/diagnose/schreibtest');
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    // Wie eine echte Antwort: Status verfügbar, eine Stunde in der Zukunft (der alte Probe-Eintrag mit Status „unbekannt“ im Jahr 2000 bekam Fehler 500).
    assert.deepEqual(log, [['create', '7', 'B'], ['list', '7'], ['delete', '77']]);
    const [start, end] = starts.map(Date.parse);
    assert.ok(start > Date.now() + 300 * 86400000, 'in rund einem Jahr');
    assert.equal(end - start, 3600000);
  });
});

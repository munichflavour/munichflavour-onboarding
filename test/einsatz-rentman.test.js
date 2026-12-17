'use strict';
// Verfügbarkeiten: eigener Rentman-Zugang (nur lesen, nur erlaubte Pfade, Token nie im Fehlertext) und Prüfseite nur für den Inhaber.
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

test('Nur lesen: Schreiben in Rentman und fremde Pfade werden abgelehnt', async () => {
  await assert.rejects(() => R.request('DELETE', '/projects/1'), e => e.status === 405);
  await assert.rejects(() => R.request('POST', '/crew/7/crewavailability'), e => e.status === 405);
  await assert.rejects(() => R.request('PUT', '/crewavailability/9'), e => e.status === 405);
  await assert.rejects(() => R.request('DELETE', '/crewavailability/9'), e => e.status === 405);
  await assert.rejects(() => R.request('GET', '/crew/7/crewavailability'), e => e.status === 405);
  await assert.rejects(() => R.fetchProject('1; DROP'), e => e.status === 400);
  assert.equal(R.createAvailability, undefined);
});

test('Fehlertext ohne Token', withFetch(async () => {
  await assert.rejects(() => R.fetchProject('9'), e => {
    assert.ok(!String(e.detail).includes(TOKEN));
    return e.status === 500;
  });
}, () => ({ ok: false, status: 500, json: async () => ({}), text: async () => `kaputt ${TOKEN}` })));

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
});

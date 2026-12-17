'use strict';
// „Neu in der App“: Einträge im Code, „gesehen“ im Konto (users.news_seen_id). Nur erfundene Personen.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');
const { unseenFor, maxId, NEUIGKEITEN } = require('../lib/neuigkeiten');

let portal;
before(async () => { portal = await startPortal(); });
after(async () => { if (portal) await portal.close(); });

async function employee(username, createdAt) {
  const id = portal.addUser(username, 'passwort-test-1', 'employee', 'Test Person');
  portal.db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run(createdAt, id);
  const c = portal.client();
  assert.equal((await c.login(username, 'passwort-test-1')).status, 200);
  return c;
}

test('bisheriger Mitarbeiter sieht die neuesten Einträge zuerst', async () => {
  const c = await employee('news.alt', '2026-01-01 08:00:00');
  const r = await c.call('GET', '/api/me/neuigkeiten');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.unseen.map(e => e.title), ['Deine Events: zwei Wochen im Blick', 'Abschlussliste nach jedem Event', 'Meine Unterlagen', 'Als Nächstes']);
  assert.equal(r.json.unseen[2].link, '/unterlagen.html');
  assert.ok(r.json.all.length >= 3);
});

test('gesehen merkt die Stelle, nie rückwärts, nie über die größte id', async () => {
  const c = await employee('news.seen', '2026-01-01 08:00:00');
  const top = maxId();
  assert.equal((await c.call('POST', '/api/me/neuigkeiten/gesehen', { upTo: top })).status, 200);
  assert.deepEqual((await c.call('GET', '/api/me/neuigkeiten')).json.unseen, []);
  assert.equal((await c.call('POST', '/api/me/neuigkeiten/gesehen', { upTo: 0 })).status, 200);
  assert.deepEqual((await c.call('GET', '/api/me/neuigkeiten')).json.unseen, []);
  const big = await c.call('POST', '/api/me/neuigkeiten/gesehen', { upTo: 99999 });
  assert.equal(big.json.seen, top);
  for (const upTo of ['x', -1, 1.5, null]) {
    assert.equal((await c.call('POST', '/api/me/neuigkeiten/gesehen', { upTo })).status, 400, String(upTo));
  }
});

test('nach dem Eintrag angelegt: nicht neu, aber im Verlauf', async () => {
  const c = await employee('news.neu', '2030-01-01 08:00:00');
  const r = await c.call('GET', '/api/me/neuigkeiten');
  assert.deepEqual(r.json.unseen, []);
  assert.equal(r.json.all.length, NEUIGKEITEN.length);
});

test('Admins: 403', async () => {
  portal.addUser('news.chef', 'passwort-test-1', 'admin', 'Chef Test');
  const c = portal.client();
  assert.equal((await c.login('news.chef', 'passwort-test-1')).status, 200);
  assert.equal((await c.call('GET', '/api/me/neuigkeiten')).status, 403);
  assert.equal((await c.call('POST', '/api/me/neuigkeiten/gesehen', { upTo: 1 })).status, 403);
});

test('unseenFor: nach id und Anlegetag', () => {
  const entries = [{ id: 1, date: '2026-12-01' }, { id: 2, date: '2026-12-10' }];
  assert.deepEqual(unseenFor({ news_seen_id: 1, created_at: '2026-11-01 10:00:00' }, entries).map(e => e.id), [2]);
  assert.deepEqual(unseenFor({ news_seen_id: null, created_at: '2026-12-05 10:00:00' }, entries).map(e => e.id), [2]);
  assert.deepEqual(unseenFor({ news_seen_id: 0, created_at: '2026-11-01 10:00:00' }, entries).map(e => e.id), [2, 1]);
});

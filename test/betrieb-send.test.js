'use strict';
// Rentman-Ablösung, Phase 0: Die Sendefunktion der neuen Bereiche stellt im Schattenbetrieb nur an Konten mit Zugang zu
// (modules/betrieb/send.js). Kein echter Mitarbeiter darf vor dem Stichtag etwas bekommen. Nur Testpersonen.
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { migrate, setMeta } = require('../modules/betrieb/schema');
const { createSender } = require('../modules/betrieb/send');

function setup(t) {
  const before = process.env.PORTAL_ENTWICKLER;
  t.after(() => { if (before === undefined) delete process.env.PORTAL_ENTWICKLER; else process.env.PORTAL_ENTWICKLER = before; });
  process.env.PORTAL_ENTWICKLER = 'chef';
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'employee')`);
  migrate(db);
  const add = (u, role = 'employee') => Number(db.prepare("INSERT INTO users (username, password_hash, full_name, role) VALUES (?, 'x', ?, ?)").run(u, u, role).lastInsertRowid);
  const ids = { chef: add('chef', 'admin'), testkonto: add('testkonto'), max: add('max') };
  db.prepare('INSERT INTO bt_access (user_id) VALUES (?)').run(ids.testkonto);
  const calls = [];
  const sendPushToUser = async (userId, title, body, url) => { calls.push({ userId, title, body, url }); return { gesendet: 1, fehler: 0 }; };
  return { db, ids, calls, sender: createSender({ db, sendPushToUser }) };
}

test('schatten: nur Konten mit Zugang bekommen etwas', async (t) => {
  const { ids, calls, sender } = setup(t);
  const r = await sender.send([ids.chef, ids.testkonto, ids.max], 'Titel', 'Text', '/ziel');
  assert.deepEqual(calls.map(c => c.userId).sort(), [ids.chef, ids.testkonto].sort());
  assert.deepEqual(calls[0], { userId: calls[0].userId, title: 'Titel', body: 'Text', url: '/ziel' });
  assert.deepEqual(r, { gesendet: 2, fehler: 0, gesperrt: 1 });
});

test('Zugang entzogen wirkt sofort', async (t) => {
  const { db, ids, calls, sender } = setup(t);
  await sender.send([ids.testkonto], 'a', 'b', '/');
  assert.equal(calls.length, 1);
  db.prepare('DELETE FROM bt_access WHERE user_id = ?').run(ids.testkonto);
  const r = await sender.send([ids.testkonto], 'a', 'b', '/');
  assert.equal(calls.length, 1);
  assert.deepEqual(r, { gesendet: 0, fehler: 0, gesperrt: 1 });
});

test('verwaiste Zeile und unbekannte Konten zählen nicht, doppelte IDs nur einmal', async (t) => {
  const { db, ids, calls, sender } = setup(t);
  db.prepare('INSERT INTO bt_access (user_id) VALUES (?)').run(4242);
  const r = await sender.send([4242, ids.testkonto, ids.testkonto, null], 'a', 'b', '/');
  assert.deepEqual(calls.map(c => c.userId), [ids.testkonto]);
  assert.deepEqual(r, { gesendet: 1, fehler: 0, gesperrt: 1 });
});

test('live: alle bekommen etwas', async (t) => {
  const { db, ids, calls, sender } = setup(t);
  setMeta(db, 'modus', 'live');
  const r = await sender.send([ids.chef, ids.testkonto, ids.max], 'a', 'b', '/');
  assert.equal(calls.length, 3);
  assert.deepEqual(r, { gesendet: 3, fehler: 0, gesperrt: 0 });
});

test('ein fehlgeschlagener Versand hält die anderen nicht auf', async (t) => {
  const { db, ids } = setup(t);
  const seen = [];
  const sender = createSender({ db, sendPushToUser: async (userId) => {
    seen.push(userId);
    if (userId === ids.chef) throw new Error('Push-Dienst antwortet nicht');
    return { gesendet: 2, fehler: 1 };
  } });
  const r = await sender.send([ids.chef, ids.testkonto], 'a', 'b', '/');
  assert.equal(seen.length, 2);
  assert.deepEqual(r, { gesendet: 2, fehler: 2, gesperrt: 0 });
});

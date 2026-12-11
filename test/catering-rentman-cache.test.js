// Q13: Scheitert die Aktualisierung der Rentman-Projektliste im Hintergrund, steht das im Log (nur Status),
// und sie wird höchstens einmal pro Minute neu versucht, nicht bei jeder Anfrage.
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const rentman = require('../modules/catering/rentman');

test('Hintergrund-Aktualisierung: Fehler im Log, höchstens ein Versuch pro Minute', async () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE rentman_cache (key TEXT PRIMARY KEY, payload TEXT, fetched_at TEXT)');
  db.prepare("INSERT INTO rentman_cache VALUES ('projects', '[]', datetime('now', '-1 hour'))").run();
  const saved = { fetch: global.fetch, now: Date.now, token: process.env.RENTMAN_API, error: console.error };
  let now = saved.now();
  let versuche = 0;
  const logs = [];
  process.env.RENTMAN_API = 'test-token-geheim';
  global.fetch = async url => { if (String(url).includes('/statuses')) versuche++; return new Response('{}', { status: 500 }); };
  Date.now = () => now;
  console.error = (...a) => logs.push(a.join(' '));
  try {
    const cache = rentman.createProjectCache(db);
    const tick = () => new Promise(r => setTimeout(r, 20));
    for (let i = 0; i < 5; i++) { assert.equal((await cache.get()).fresh, false); await tick(); }
    assert.equal(versuche, 1);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /500/);
    assert.doesNotMatch(logs[0], /test-token-geheim/);
    now += 61 * 1000;
    await cache.get(); await tick();
    assert.equal(versuche, 2);
  } finally {
    global.fetch = saved.fetch; Date.now = saved.now; console.error = saved.error;
    if (saved.token === undefined) delete process.env.RENTMAN_API; else process.env.RENTMAN_API = saved.token;
  }
});

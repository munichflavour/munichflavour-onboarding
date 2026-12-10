const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const Database = require('better-sqlite3');
const { mount } = require('../modules/catering');

// Minimaler Portal-Ersatz: Sitzung kommt aus dem Header x-test-user (JSON), requireAdmin wie im Portal.
async function setup() {
  const db = new Database(':memory:');
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, full_name TEXT); INSERT INTO users VALUES (1, 'Admin Test'), (2, 'Mitarbeiter Test')");
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { const u = req.get('x-test-user'); req.session = u ? JSON.parse(u) : {}; next(); });
  const requireAdmin = (req, res, next) => (!req.session.userId || req.session.role !== 'admin') ? res.status(403).json({ error: 'Kein Zugriff' }) : next();
  mount(app, db, { requireAdmin });
  const server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const as = user => async (method, path, body) => {
    const res = await fetch(base + path, { method, redirect: 'manual',
      headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': JSON.stringify(user) } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* keine JSON-Antwort */ }
    return { status: res.status, json, headers: res.headers };
  };
  return { db, admin: as({ userId: 1, role: 'admin', cateringUnlocked: true }), employee: as({ userId: 2, role: 'employee' }), anon: as(null),
    close: () => { server.close(); db.close(); } };
}

test('Berechtigungen: nur Admins, serverseitig', async () => {
  const t = await setup();
  try {
    for (const path of ['/api/catering/status', '/api/catering/suppliers', '/api/catering/meta']) {
      assert.equal((await t.anon('GET', path)).status, 403, path);
      assert.equal((await t.employee('GET', path)).status, 403, path);
      assert.equal((await t.admin('GET', path)).status, 200, path);
    }
    assert.equal((await t.employee('POST', '/api/catering/suppliers', { name: 'Lieferant (Testdaten)' })).status, 403);
    assert.equal((await t.anon('GET', '/catering/')).status, 302);       // Seite: Weiterleitung zum Login
    assert.equal((await t.employee('GET', '/catering/')).status, 302);
    assert.equal((await t.admin('GET', '/catering/')).status, 200);
  } finally { t.close(); }
});

test('Änderungsprotokoll hält Benutzer fest', async () => {
  const t = await setup();
  try {
    const sup = (await t.admin('POST', '/api/catering/suppliers', { name: 'Lieferant (Testdaten)' })).json;
    const log = (await t.admin('GET', `/api/catering/audit?entity=lieferant&id=${sup.id}`)).json;
    assert.equal(log[0].action, 'angelegt');
    assert.equal(log[0].userName, 'Admin Test');
  } finally { t.close(); }
});

// V8: Zutaten und Rezepturen (frühere Phase 2) sind gestrichen, Einheiten für die Oberfläche bleiben.
test('Gestrichene Zutaten- und Rezeptur-Routen antworten mit 404, /meta liefert nur Einheiten', async () => {
  const t = await setup();
  try {
    for (const [method, path] of [['GET', '/api/catering/ingredients'], ['POST', '/api/catering/ingredients'], ['GET', '/api/catering/recipes'],
      ['POST', '/api/catering/recipes'], ['POST', '/api/catering/categories'], ['POST', '/api/catering/goods-groups']]) {
      assert.equal((await t.admin(method, path, method === 'POST' ? { name: 'X' } : undefined)).status, 404, `${method} ${path}`);
    }
    const meta = (await t.admin('GET', '/api/catering/meta')).json;
    assert.deepEqual(Object.keys(meta), ['units']);
    assert.equal(meta.units.hscheibe, 'halbe Scheibe');
  } finally { t.close(); }
});

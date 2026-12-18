'use strict';
// Rückruf-Formular der Website (Netlify-Formular „rueckruf“): Eingang, Liste, Zurückgerufen, Wieder öffnen.
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { startPortal } = require('./portal-helpers');
const { sign } = require('./anfragen-helpers');
const { migrate, MIGRATIONS } = require('../modules/anfragen/schema');

const SECRET = 'test-geheimnis-rueckruf';
process.env.ANFRAGEN_WEBHOOK_SECRET = SECRET;

let P, admin;
const pushes = [];
test.before(async () => {
  P = await startPortal();
  P.app.locals.anfragenNotify = (a) => { pushes.push(a); };
  P.addUser('chef', 'passwort-chef-1', 'admin', 'Chef Beispiel');
  admin = P.client();
  await admin.login('chef', 'passwort-chef-1');
});
test.after(() => P.close());

const rueckruf = (id, over = {}) => ({
  id, form_name: 'rueckruf', created_at: '2026-12-18T08:56:00Z',
  ordered_human_fields: [
    { name: 'subject', title: 'Subject', value: 'Rückruf · Max Beispiel · 089 1234567 · Preise' },
    { name: 'name', title: 'Name', value: 'Max Beispiel' },
    { name: 'telefon', title: 'Telefon', value: '089 1234567' },
    { name: 'grund', title: 'Grund', value: 'Preise' },
    { name: 'notiz', title: 'Notiz', value: 'Firmenfeier im Juni, ca. 100 Gäste' },
    { name: 'seite', title: 'Seite', value: '/kontakt/' },
    { name: 'sprache', title: 'Sprache', value: 'Deutsch' },
  ],
  ...over,
});
async function post(bodyObj) {
  const body = JSON.stringify(bodyObj);
  const res = await fetch(P.base + '/api/anfragen/eingang', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-webhook-signature': sign(body, SECRET) }, body });
  return { status: res.status, json: await res.json() };
}
const rowOf = id => P.db.prepare('SELECT * FROM anfragen WHERE id = ?').get(id);

test('Rückruf wird angenommen, als Rückruf gespeichert und meldet „Rückruf erbeten“', async () => {
  pushes.length = 0;
  const r = await post(rueckruf('r-1'));
  assert.equal(r.status, 200);
  assert.ok(r.json.id);
  const row = rowOf(r.json.id);
  assert.equal(row.art, 'rueckruf');
  assert.equal(row.form_name, 'rueckruf');
  assert.equal(row.status, 'neu');
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].title, 'Rückruf erbeten');
  assert.equal(pushes[0].body, 'Max Beispiel · Preise');
  assert.equal(pushes[0].url, `/anfragen/#${r.json.id}`);
});

test('andere Formulare werden weiter ignoriert, Anfragen bleiben Anfragen', async () => {
  const r = await post(rueckruf('r-x', { form_name: 'newsletter' }));
  assert.equal(r.json.ignoriert, true);
  const a = await post({ id: 'a-1', form_name: 'anfrage', created_at: '2026-12-18T09:00:00Z',
    ordered_human_fields: [{ name: 'name', title: 'Name', value: 'Erika Muster' }] });
  assert.equal(rowOf(a.json.id).art, 'anfrage');
});

test('Liste und Detail zeigen den Rückruf mit Telefon, Grund, Notiz und Seite', async () => {
  const { json: { id } } = await post(rueckruf('r-2'));
  const list = await admin.call('GET', '/api/anfragen');
  const z = list.json.anfragen.find(a => a.id === id);
  assert.equal(z.art, 'rueckruf');
  assert.equal(z.name, 'Max Beispiel');
  assert.equal(z.telefon, '089 1234567');
  assert.equal(z.grund, 'Preise');
  const d = await admin.call('GET', `/api/anfragen/${id}`);
  assert.equal(d.status, 200);
  assert.equal(d.json.anfrage.art, 'rueckruf');
  assert.equal(d.json.normalisiert.grund, 'Preise');
  assert.equal(d.json.normalisiert.notiz, 'Firmenfeier im Juni, ca. 100 Gäste');
  assert.equal(d.json.normalisiert.seite, '/kontakt/');
  assert.deepEqual(d.json.normalisiert.weitere, []);
});

test('Zurückgerufen: nur für offene Rückrufe, landet unter Erledigt, Wieder öffnen geht', async () => {
  const { json: { id } } = await post(rueckruf('r-3'));
  const r = await admin.call('POST', `/api/anfragen/${id}/zurueckgerufen`);
  assert.equal(r.status, 200);
  assert.equal(r.json.status, 'zurueckgerufen');
  const row = rowOf(id);
  assert.equal(row.status, 'zurueckgerufen');
  assert.ok(row.status_by); assert.ok(row.status_at);
  assert.equal((await admin.call('POST', `/api/anfragen/${id}/zurueckgerufen`)).status, 409);
  const neu = await admin.call('GET', '/api/anfragen');
  assert.ok(!neu.json.anfragen.some(a => a.id === id));
  const erledigt = await admin.call('GET', '/api/anfragen?status=erledigt');
  assert.ok(erledigt.json.anfragen.some(a => a.id === id && a.status === 'zurueckgerufen'));
  const auf = await admin.call('POST', `/api/anfragen/${id}/oeffnen`);
  assert.equal(auf.status, 200);
  assert.equal(rowOf(id).status, 'neu');
});

test('Zurückgerufen geht nicht für eine normale Anfrage', async () => {
  const a = await post({ id: 'a-2', form_name: 'anfrage', created_at: '2026-12-18T09:00:00Z',
    ordered_human_fields: [{ name: 'name', title: 'Name', value: 'Erika Muster' }] });
  assert.equal((await admin.call('POST', `/api/anfragen/${a.json.id}/zurueckgerufen`)).status, 409);
  assert.equal(rowOf(a.json.id).status, 'neu');
});

test('Umstellung der Tabelle behält alle bisherigen Anfragen', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE anfragen_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  for (const sql of MIGRATIONS.slice(0, 2)) db.exec(sql);
  db.prepare("INSERT INTO anfragen_meta (key, value) VALUES ('schema_version', '2')").run();
  db.prepare("INSERT INTO anfragen (id, netlify_id, quelle, form_name, eingang_at, felder, status, rentman_project_id, geloescht_at) VALUES (7, 'n-7', 'netlify', 'anfrage', '2026-01-01T00:00:00Z', '[]', 'angelegt', 500, NULL)").run();
  db.prepare("INSERT INTO anfragen (id, netlify_id, quelle, eingang_at, felder, status, geloescht_at) VALUES (9, 'n-9', 'netlify', '2026-01-02T00:00:00Z', '[]', 'abgelehnt', '2026-01-03T00:00:00Z')").run();
  migrate(db);
  const rows = db.prepare('SELECT * FROM anfragen ORDER BY id').all();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].art, 'anfrage'); assert.equal(rows[0].status, 'angelegt'); assert.equal(rows[0].rentman_project_id, 500);
  assert.equal(rows[1].geloescht_at, '2026-01-03T00:00:00Z');
  const neu = db.prepare("INSERT INTO anfragen (quelle, eingang_at, felder, art) VALUES ('netlify', 'x', '[]', 'rueckruf')").run();
  assert.equal(Number(neu.lastInsertRowid), 10);
  assert.throws(() => db.prepare("INSERT INTO anfragen (netlify_id, quelle, eingang_at, felder) VALUES ('n-7', 'netlify', 'x', '[]')").run(), /UNIQUE/);
  db.prepare("UPDATE anfragen SET status = 'zurueckgerufen' WHERE id = 10").run();
  assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'idx_anfragen_status'").get());
  db.close();
});

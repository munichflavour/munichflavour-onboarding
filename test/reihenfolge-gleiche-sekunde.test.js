// Ankündigungen und Dokumente aus derselben Sekunde: die zuletzt angelegten stehen oben, und bei mehr als
// 20 Ankündigungen fallen die ältesten weg, nicht die neuesten.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, admin, emp;
test.before(async () => {
  P = await startPortal();
  P.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  P.addUser('test.emp', 'pw-test-emp-1234', 'employee', 'Testperson');
  admin = P.client(); await admin.login('chef', 'geheim-passwort-1');
  emp = P.client(); await emp.login('test.emp', 'pw-test-emp-1234');
  const SECOND = '2026-01-01 10:00:00';
  const ins = P.db.prepare('INSERT INTO announcements (title, body, created_at) VALUES (?, ?, ?)');
  for (let i = 1; i <= 25; i++) ins.run(`Test ${i}`, 'Text', SECOND);
  const doc = P.db.prepare('INSERT INTO documents (folder_id, original_name, stored_name, uploaded_at) VALUES (NULL, ?, ?, ?)');
  for (let i = 1; i <= 5; i++) doc.run(`test-${i}.pdf`, `test-${i}.pdf`, SECOND);
});
test.after(() => P.close());

const expected = [25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6].map(i => `Test ${i}`);

test('Ankündigungen für Mitarbeiter: gleiche Sekunde, neueste zuerst, die 20 neuesten', async () => {
  const r = await emp.call('GET', '/api/announcements');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.map(a => a.title), expected);
});

test('Ankündigungen für Admins: gleiche Sekunde, neueste zuerst, die 20 neuesten', async () => {
  const r = await admin.call('GET', '/api/admin/announcements');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.map(a => a.title), expected);
});

test('Dokumente und Suche: gleiche Sekunde, zuletzt hochgeladenes zuerst', async () => {
  const names = ['test-5.pdf', 'test-4.pdf', 'test-3.pdf', 'test-2.pdf', 'test-1.pdf'];
  const all = (await emp.call('GET', '/api/documents')).json.documents;
  assert.deepEqual(all.map(d => d.original_name), names);
  const found = (await emp.call('GET', '/api/documents/search?q=test-')).json;
  assert.deepEqual(found.map(d => d.original_name), names);
});

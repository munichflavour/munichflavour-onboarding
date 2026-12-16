const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, admin;
test.before(async () => {
  P = await startPortal();
  P.addUser('chef', 'chefpass1', 'admin', 'Chef');
  admin = P.client(); await admin.login('chef', 'chefpass1');
});
test.after(() => P.close());

const upload = async (name, folderId) => {
  const fd = new FormData();
  fd.append('files', new Blob(['%PDF-1.4'], { type: 'application/pdf' }), name);
  if (folderId) fd.append('folder_id', String(folderId));
  return (await admin.call('POST', '/api/admin/documents', fd)).json.ids[0];
};
const docById = async (id) => (await admin.call('GET', '/api/documents')).json.documents.find(d => d.id === id);

test('Dokument umbenennen, Beschreibung ändern und in einen anderen Ordner verschieben', async () => {
  const a = (await admin.call('POST', '/api/admin/folders', { name: 'Alt' })).json.id;
  const b = (await admin.call('POST', '/api/admin/folders', { name: 'Neu' })).json.id;
  const id = await upload('scan001.pdf', a);
  const r = await admin.call('PUT', `/api/admin/documents/${id}`, { original_name: 'Cocktail – Gin Basil', description: 'Stand 2026', folder_id: b });
  assert.equal(r.status, 200, r.text);
  const doc = await docById(id);
  assert.equal(doc.original_name, 'Cocktail – Gin Basil.pdf', 'Endung bleibt, damit die Vorschau weiter funktioniert');
  assert.equal(doc.description, 'Stand 2026');
  assert.equal(doc.folder_id, b);
  assert.equal((await admin.call('PUT', `/api/admin/documents/${id}`, { folder_id: null })).status, 200);
  assert.equal((await docById(id)).folder_id, null);
  assert.equal((await admin.call('PUT', `/api/admin/documents/${id}`, { folder_id: 9999 })).status, 400);
  assert.equal((await admin.call('PUT', `/api/admin/documents/${id}`, { original_name: '  ' })).status, 400);
  assert.equal((await admin.call('PUT', '/api/admin/documents/9999', { description: 'x' })).status, 404);
  const lisa = P.client(); P.addUser('lisa', 'lisapass1'); await lisa.login('lisa', 'lisapass1');
  assert.equal((await lisa.call('PUT', `/api/admin/documents/${id}`, { description: 'x' })).status, 403);
});

test('Ankündigung mit Bestätigung: Admin sieht, wer noch nicht bestätigt hat', async () => {
  P.addUser('anna', 'annapass1', 'employee', 'Anna Huber');
  P.addUser('ben', 'benpass12', 'employee', 'Ben Maier');
  const id = (await admin.call('POST', '/api/admin/announcements', { title: 'Hygiene', requires_confirmation: true })).json.id;
  const anna = P.client(); await anna.login('anna', 'annapass1');
  await anna.call('POST', `/api/announcements/${id}/confirm`);
  const row = (await admin.call('GET', '/api/admin/announcements')).json.find(a => a.id === id);
  assert.ok(!row.missing.includes('Anna Huber'));
  assert.ok(row.missing.includes('Ben Maier'));
  assert.deepEqual(row.missing, [...row.missing].sort((x, y) => x.localeCompare(y, 'de')));
});

test('Mitarbeiterliste zeigt, wann sich jemand zuletzt angemeldet hat', async () => {
  P.addUser('carl', 'carlpass1', 'employee', 'Carl');
  let carl = (await admin.call('GET', '/api/admin/employees')).json.find(e => e.username === 'carl');
  assert.equal(carl.last_login_at, null);
  await P.client().login('carl', 'carlpass1');
  carl = (await admin.call('GET', '/api/admin/employees')).json.find(e => e.username === 'carl');
  assert.match(carl.last_login_at, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
});

test('Benutzername portal-system ist für das Portal selbst reserviert (S8)', async () => {
  for (const username of ['portal-system', 'Portal-System', ' PORTAL-SYSTEM ']) {
    const r = await admin.call('POST', '/api/admin/employees', { username, full_name: 'Test System', is_new: false });
    assert.equal(r.status, 409, username);
  }
});

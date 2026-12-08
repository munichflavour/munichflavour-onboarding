// Ankündigungen mit Anhängen: Dateien hochladen und vorhandene Dokumente verlinken.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startPortal } = require('./portal-helpers');

let P, admin, lisa;
test.before(async () => {
  P = await startPortal();
  P.addUser('chef', 'chefpass1', 'admin', 'Chef');
  P.addUser('lisa', 'lisapass1');
  admin = P.client(); await admin.login('chef', 'chefpass1');
  lisa = P.client(); await lisa.login('lisa', 'lisapass1');
});
test.after(() => P.close());

async function uploadDoc(name) {
  const fd = new FormData();
  fd.append('files', new Blob(['%PDF-1.4 doc'], { type: 'application/pdf' }), name);
  return (await admin.call('POST', '/api/admin/documents', fd)).json.ids[0];
}
function annForm(fields, files = []) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  for (const [name, content, type] of files) fd.append('files', new Blob([content], { type }), name);
  return fd;
}

test('Ankündigung mit hochgeladener Datei und verlinktem Dokument: Mitarbeiter sehen und öffnen beide', async () => {
  const docId = await uploadDoc('Dienstplan Dezember.pdf');
  const r = await admin.call('POST', '/api/admin/announcements', annForm(
    { title: 'Weihnachtsfeier', body: 'Infos im Anhang', requires_confirmation: 'true', document_ids: JSON.stringify([docId]) },
    [['Anfahrt – Lageplan.jpg', 'JPGDATA', 'image/jpeg']],
  ));
  assert.equal(r.status, 200, r.text);
  const ann = (await lisa.call('GET', '/api/announcements')).json.find((a) => a.id === r.json.id);
  assert.equal(ann.requires_confirmation, 1);
  assert.deepEqual(ann.attachments.map((a) => [a.kind, a.name]), [['upload', 'Anfahrt – Lageplan.jpg'], ['document', 'Dienstplan Dezember.pdf']]);
  const up = ann.attachments[0];
  const view = await lisa.call('GET', `/api/announcements/attachments/${up.id}/view`);
  assert.equal(view.status, 200);
  assert.equal(view.text, 'JPGDATA');
  assert.equal(view.headers.get('x-content-type-options'), 'nosniff');
  assert.match(view.headers.get('content-security-policy') || '', /sandbox/);
  assert.equal(ann.attachments[1].id, docId);
  const adminRow = (await admin.call('GET', '/api/admin/announcements')).json.find((a) => a.id === r.json.id);
  assert.equal(adminRow.attachments.length, 2);
});

test('JSON ohne Anhänge geht weiter; unbekanntes Dokument 400 und keine Datei bleibt liegen', async () => {
  const plain = await admin.call('POST', '/api/admin/announcements', { title: 'Nur Text' });
  assert.equal(plain.status, 200);
  const ann = (await lisa.call('GET', '/api/announcements')).json.find((a) => a.id === plain.json.id);
  assert.deepEqual(ann.attachments, []);
  const dir = path.join(P.dir, 'uploads', 'announcements');
  const before = fs.existsSync(dir) ? fs.readdirSync(dir).length : 0;
  const bad = await admin.call('POST', '/api/admin/announcements', annForm(
    { title: 'Kaputt', document_ids: JSON.stringify([99999]) }, [['x.pdf', '%PDF', 'application/pdf']]));
  assert.equal(bad.status, 400);
  assert.equal(fs.existsSync(dir) ? fs.readdirSync(dir).length : 0, before);
  assert.ok(!(await admin.call('GET', '/api/admin/announcements')).json.some((a) => a.title === 'Kaputt'));
});

test('Löschen der Ankündigung entfernt hochgeladene Anhänge, verlinkte Dokumente bleiben', async () => {
  const docId = await uploadDoc('Bleibt.pdf');
  const r = await admin.call('POST', '/api/admin/announcements', annForm(
    { title: 'Weg damit', document_ids: JSON.stringify([docId]) }, [['weg.pdf', '%PDF weg', 'application/pdf']]));
  const att = (await lisa.call('GET', '/api/announcements')).json.find((a) => a.id === r.json.id).attachments[0];
  const stored = P.db.prepare('SELECT stored_name FROM announcement_attachments WHERE id = ?').get(att.id).stored_name;
  const file = path.join(P.dir, 'uploads', 'announcements', stored);
  assert.ok(fs.existsSync(file));
  await admin.call('DELETE', `/api/admin/announcements/${r.json.id}`);
  assert.ok(!fs.existsSync(file));
  assert.equal((await lisa.call('GET', `/api/announcements/attachments/${att.id}/view`)).status, 404);
  assert.equal((await lisa.call('GET', `/api/documents/${docId}/view`)).status, 200);
});

test('Gelöschtes Dokument verschwindet aus dem Anhang; Anhänge nur angemeldet und Hochladen nur für Admins', async () => {
  const docId = await uploadDoc('Kurzlebig.pdf');
  const r = await admin.call('POST', '/api/admin/announcements', annForm({ title: 'Mit Link', document_ids: JSON.stringify([docId]) }));
  await admin.call('DELETE', `/api/admin/documents/${docId}`);
  const ann = (await lisa.call('GET', '/api/announcements')).json.find((a) => a.id === r.json.id);
  assert.deepEqual(ann.attachments, []);
  const anon = P.client();
  assert.equal((await anon.call('GET', '/api/announcements/attachments/1/view')).status, 401);
  assert.notEqual((await lisa.call('POST', '/api/admin/announcements', annForm({ title: 'Nein' }))).status, 200);
});

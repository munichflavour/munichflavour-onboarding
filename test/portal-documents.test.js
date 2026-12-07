const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');
const { repairName } = require('../lib/dateiname');

let P, admin, lisa;
test.before(async () => {
  P = await startPortal();
  P.addUser('chef', 'chefpass1', 'admin', 'Chef');
  P.addUser('lisa', 'lisapass1');
  admin = P.client(); await admin.login('chef', 'chefpass1');
  lisa = P.client(); await lisa.login('lisa', 'lisapass1');
});
test.after(() => P.close());

const upload = async (name, type = 'application/pdf', content = '%PDF-1.4 test') => {
  const fd = new FormData();
  fd.append('files', new Blob([content], { type }), name);
  const r = await admin.call('POST', '/api/admin/documents', fd);
  assert.equal(r.status, 200, r.text);
  return r.json.ids[0];
};

test('Umlaute und Gedankenstriche im Dateinamen bleiben erhalten, Ansehen klappt', async () => {
  const id = await upload('Cocktail – Moscow Mule für Gäste.pdf');
  const doc = (await lisa.call('GET', '/api/documents')).json.documents.find(d => d.id === id);
  assert.equal(doc.original_name, 'Cocktail – Moscow Mule für Gäste.pdf');
  const view = await lisa.call('GET', `/api/documents/${id}/view`);
  assert.equal(view.status, 200);
  assert.match(view.headers.get('content-disposition'), /^inline;/);
  assert.match(view.headers.get('content-disposition'), /filename\*=UTF-8''Cocktail%20%E2%80%93/);
  assert.equal(view.headers.get('content-security-policy'), null, 'PDF ohne Sandbox, sonst zeigt Chrome es nicht');
  assert.equal((await lisa.call('GET', `/api/documents/${id}/download`)).status, 200);
});

test('hochgeladene HTML-Dateien laufen beim Ansehen nicht als Seite des Portals', async () => {
  const id = await upload('trick.html', 'text/html', '<script>alert(1)</script>');
  const view = await lisa.call('GET', `/api/documents/${id}/view`);
  assert.equal(view.headers.get('x-content-type-options'), 'nosniff');
  assert.match(view.headers.get('content-security-policy') || '', /sandbox/);
});

test('repairName repariert verstümmelte Namen und lässt richtige in Ruhe', () => {
  assert.equal(repairName(Buffer.from('Datenblätter – Spülmaschine.pdf', 'utf8').toString('latin1')), 'Datenblätter – Spülmaschine.pdf');
  assert.equal(repairName('Datenblätter.pdf'), 'Datenblätter.pdf');
  assert.equal(repairName('Rezept.pdf'), 'Rezept.pdf');
  assert.equal(repairName('Cocktail – Mule.pdf'), 'Cocktail – Mule.pdf');
});

// Personalakte, Admin-Seite: Liste, Akte, Angaben, Lohn, Dokumente, Verlauf. Nur mit Freigabe „Personal“.
// Erfundene Personen und Beträge.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startPortal } = require('./portal-helpers');

let P, inhaber, chef, ma, maId, ma2Id;
test.before(async () => {
  P = await startPortal();
  P.app.locals.personalNow = () => new Date('2026-12-16T10:00:00Z');
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  P.addUser('chef', 'chef-passwort-1', 'admin', 'Chef Beispiel');
  maId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Muster');
  ma2Id = P.addUser('erika', 'erika-passwort-1', 'employee', 'Erika Beispiel');
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
  chef = P.client(); await chef.login('chef', 'chef-passwort-1');
  ma = P.client(); await ma.login('max', 'max-passwort-12');
});
test.after(() => P.close());

const pdf = (name = 'bogen.pdf', body = '%PDF-1.4 test') => new Blob([body], { type: 'application/pdf' });
function form(fields, file = pdf(), name = 'bogen.pdf') {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  if (file) f.append('file', file, name);
  return f;
}

test('ohne Freigabe: Liste, Akte, Zähler und Datei sind gesperrt, auch für Mitarbeiter', async () => {
  for (const c of [chef, ma]) {
    assert.equal((await c.call('GET', '/api/admin/personal')).status, 403);
    assert.equal((await c.call('GET', '/api/admin/personal/count')).status, 403);
    assert.equal((await c.call('GET', `/api/admin/personal/${maId}`)).status, 403);
    assert.equal((await c.call('PUT', `/api/admin/personal/${maId}/profile`, { phone: '0' })).status, 403);
    assert.equal((await c.call('GET', `/api/admin/personal/${maId}/docs/1/file`)).status, 403);
  }
});

test('Liste zeigt aktive Mitarbeiter mit Hinweisen, keine Admins', async () => {
  const r = await inhaber.call('GET', '/api/admin/personal');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.active.map(u => u.name).sort(), ['Erika Beispiel', 'Max Muster']);
  assert.ok(r.json.active.every(u => u.hints.some(h => h.code === 'fragebogen')));
  assert.deepEqual(r.json.former, []);
  assert.equal((await inhaber.call('GET', '/api/admin/personal/count')).json.count, 2);
});

test('Angaben speichern und lesen; ungültige Werte werden abgelehnt', async () => {
  const ok = await inhaber.call('PUT', `/api/admin/personal/${maId}/profile`, {
    birth_date: '2000-05-04', street: 'Beispielstraße 1', zip: '80331', city: 'München', phone: '0151 000000',
    employment: 'werkstudent', clothing_size: 'M', notes: 'Nur intern', license_has: true, license_classes: ['B', 'BE'], license_valid_until: '2030-01-01', license_checked_at: '2026-01-01',
  });
  assert.equal(ok.status, 200, ok.text);
  const akte = (await inhaber.call('GET', `/api/admin/personal/${maId}`)).json;
  assert.equal(akte.user.name, 'Max Muster');
  assert.equal(akte.profile.city, 'München');
  assert.equal(akte.profile.notes, 'Nur intern');
  assert.deepEqual(akte.profile.license_classes, ['B', 'BE']);
  assert.equal(akte.profile.license_has, true);
  assert.equal('license_valid_until' in akte.profile, false, 'kein Ablaufdatum mehr');
  assert.equal('license_checked_at' in akte.profile, false, 'keine Prüfung mehr');
  assert.ok(!akte.hints.some(h => /^fs_/.test(h.code)));
  assert.ok(akte.log.some(l => /Angaben geändert/.test(l.text) && l.by_name === 'Inhaber Beispiel'));
  for (const bad of [{ birth_date: '04.05.2000' }, { employment: 'chef' }, { license_classes: ['X'] }, { is_new: 'ja' }, { license_has: 'ja' }]) {
    assert.equal((await inhaber.call('PUT', `/api/admin/personal/${maId}/profile`, bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await inhaber.call('GET', '/api/admin/personal/99999')).status, 404);
});

test('Führerschein: Nein leert die Klassen, ohne Angabe gilt vorhandene Klasse als Ja', async () => {
  assert.equal((await inhaber.call('PUT', `/api/admin/personal/${maId}/profile`, { license_has: false, license_classes: ['B'], license_other: 'L17' })).status, 200);
  let p = (await inhaber.call('GET', `/api/admin/personal/${maId}`)).json.profile;
  assert.equal(p.license_has, false);
  assert.deepEqual(p.license_classes, []);
  assert.equal(p.license_other, null);
  assert.equal((await inhaber.call('PUT', `/api/admin/personal/${maId}/profile`, { license_has: null })).status, 200);
  assert.equal((await inhaber.call('GET', `/api/admin/personal/${maId}`)).json.profile.license_has, null);
  // Alter Stand: Klassen eingetragen, aber noch kein Ja/Nein gespeichert.
  P.db.prepare(`UPDATE personal_profiles SET license_has = NULL, license_classes = '["C1"]' WHERE user_id = ?`).run(maId);
  p = (await inhaber.call('GET', `/api/admin/personal/${maId}`)).json.profile;
  assert.equal(p.license_has, true);
});

test('Führerschein-Kopie lässt sich nicht mehr hochladen', async () => {
  const list = (await inhaber.call('GET', '/api/admin/personal')).json;
  assert.equal('fuehrerschein' in list.kinds, false);
});

test('Neu im Team lässt sich in der Akte ändern', async () => {
  assert.equal((await inhaber.call('PUT', `/api/admin/personal/${ma2Id}/profile`, { is_new: true })).status, 200);
  const akte = (await inhaber.call('GET', `/api/admin/personal/${ma2Id}`)).json;
  assert.equal(akte.user.is_new, true);
  assert.ok(akte.hints.some(h => h.code === 'hygiene_fehlt'));
  assert.equal((await inhaber.call('PUT', `/api/admin/personal/${ma2Id}/profile`, { is_new: false })).status, 200);
});

test('Lohn mit Datum, aktueller Lohn in der Liste, Mindestlohn-Hinweis, Löschen', async () => {
  assert.equal((await inhaber.call('POST', `/api/admin/personal/${maId}/wages`, { valid_from: '2026-01-01', euro: '13,90' })).status, 200);
  assert.equal((await inhaber.call('POST', `/api/admin/personal/${maId}/wages`, { valid_from: '2027-01-01', euro: '15' })).status, 200);
  for (const bad of [{ valid_from: '2026-01-01', euro: 'viel' }, { valid_from: '', euro: '14' }, { valid_from: '2026-01-01', euro: '-1' }]) {
    assert.equal((await inhaber.call('POST', `/api/admin/personal/${maId}/wages`, bad)).status, 400);
  }
  const row = (await inhaber.call('GET', '/api/admin/personal')).json.active.find(u => u.id === maId);
  assert.equal(row.wage, 1390);
  const akte = (await inhaber.call('GET', `/api/admin/personal/${maId}`)).json;
  assert.equal(akte.wages.length, 2);
  assert.ok(!akte.hints.some(h => h.code.startsWith('mindestlohn')), 'ab 2027 ist ein Lohn über dem Mindestlohn eingetragen');
  const future = akte.wages.find(w => w.valid_from === '2027-01-01');
  assert.equal((await inhaber.call('DELETE', `/api/admin/personal/${maId}/wages/${future.id}`)).status, 200);
  const nachher = (await inhaber.call('GET', `/api/admin/personal/${maId}`)).json;
  assert.ok(nachher.hints.some(h => h.code === 'mindestlohn_bald'));
  assert.ok(nachher.log.some(l => /Lohn/.test(l.text)));
});

test('Dokument hochladen: eigener Ordner, nicht in den Dokumenten, Abruf ohne Zwischenspeichern', async () => {
  const r = await inhaber.call('POST', `/api/admin/personal/${maId}/docs`, form({ kind: 'fragebogen', doc_date: '2026-12-01' }));
  assert.equal(r.status, 200, r.text);
  const doc = P.db.prepare('SELECT * FROM personal_docs WHERE id = ?').get(r.json.id);
  assert.ok(fs.existsSync(path.join(P.dir, 'uploads', 'personal', doc.stored_name)));
  assert.ok(!fs.readdirSync(path.join(P.dir, 'uploads', 'documents')).includes(doc.stored_name));
  assert.notEqual(doc.stored_name, 'bogen.pdf');
  const docs = await inhaber.call('GET', '/api/documents');
  assert.ok(!docs.text.includes('bogen.pdf'));
  const file = await inhaber.call('GET', `/api/admin/personal/${maId}/docs/${r.json.id}/file`);
  assert.equal(file.status, 200);
  assert.match(file.headers.get('cache-control'), /no-store/);
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
  // Datei eines anderen Mitarbeiters über die falsche Akte: 404.
  assert.equal((await inhaber.call('GET', `/api/admin/personal/${ma2Id}/docs/${r.json.id}/file`)).status, 404);
  const akte = (await inhaber.call('GET', `/api/admin/personal/${maId}`)).json;
  assert.ok(!akte.hints.some(h => h.code === 'fragebogen'));
  assert.equal(akte.docs[0].stored_name, undefined);
});

test('Upload wird abgelehnt: falsche Dateiart, ohne Datei, ohne Pflichtangaben; nichts bleibt liegen', async () => {
  const before = fs.readdirSync(path.join(P.dir, 'uploads', 'personal')).length;
  const html = new Blob(['<script>alert(1)</script>'], { type: 'text/html' });
  assert.equal((await inhaber.call('POST', `/api/admin/personal/${maId}/docs`, form({ kind: 'sonstiges', title: 'x' }, html, 'boese.html'))).status, 400);
  assert.equal((await inhaber.call('POST', `/api/admin/personal/${maId}/docs`, form({ kind: 'fragebogen' }, null))).status, 400);
  assert.equal((await inhaber.call('POST', `/api/admin/personal/${maId}/docs`, form({ kind: 'unbekannt' }))).status, 400);
  assert.equal((await inhaber.call('POST', `/api/admin/personal/${maId}/docs`, form({ kind: 'hygiene' }))).status, 400, 'Hygiene braucht ein Datum');
  assert.equal((await inhaber.call('POST', `/api/admin/personal/${maId}/docs`, form({ kind: 'immatrikulation' }))).status, 400, 'gültig bis fehlt');
  assert.equal((await inhaber.call('POST', `/api/admin/personal/${maId}/docs`, form({ kind: 'sonstiges' }))).status, 400, 'Bezeichnung fehlt');
  assert.equal(fs.readdirSync(path.join(P.dir, 'uploads', 'personal')).length, before);
});

test('Dokument ändern und löschen (Datei weg), alles im Verlauf', async () => {
  const r = await inhaber.call('POST', `/api/admin/personal/${maId}/docs`, form({ kind: 'hygiene', doc_date: '2026-11-01' }, pdf(), 'hygiene.pdf'));
  assert.equal(r.status, 200, r.text);
  assert.equal((await inhaber.call('PUT', `/api/admin/personal/${maId}/docs/${r.json.id}`, { kind: 'hygiene', doc_date: '2026-11-02' })).status, 200);
  assert.equal(P.db.prepare('SELECT doc_date FROM personal_docs WHERE id = ?').get(r.json.id).doc_date, '2026-11-02');
  assert.equal((await inhaber.call('PUT', `/api/admin/personal/${maId}/docs/${r.json.id}`, { kind: 'hygiene', doc_date: '' })).status, 400);
  const stored = P.db.prepare('SELECT stored_name FROM personal_docs WHERE id = ?').get(r.json.id).stored_name;
  assert.equal((await inhaber.call('DELETE', `/api/admin/personal/${maId}/docs/${r.json.id}`)).status, 200);
  assert.ok(!fs.existsSync(path.join(P.dir, 'uploads', 'personal', stored)));
  const log = (await inhaber.call('GET', `/api/admin/personal/${maId}`)).json.log.map(l => l.text).join('\n');
  assert.match(log, /Hygienebelehrung hochgeladen/);
  assert.match(log, /Hygienebelehrung gelöscht/);
});

test('freigegebener Admin darf, Zähler zählt Mitarbeiter mit Hinweis', async () => {
  const chefId = P.db.prepare("SELECT id FROM users WHERE username = 'chef'").get().id;
  assert.equal((await inhaber.call('PUT', `/api/admin/employees/${chefId}/programs`, { programs: ['personal'] })).status, 200);
  assert.equal((await chef.call('GET', `/api/admin/personal/${maId}`)).status, 200);
  assert.equal((await chef.call('GET', '/api/admin/personal/count')).json.count, 2);
});

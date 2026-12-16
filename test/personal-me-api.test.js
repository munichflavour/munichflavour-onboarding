// Personalakte, Mitarbeiter: „Meine Unterlagen“ lesen und hochladen, nur die eigene Akte, ohne Notizen.
// Erfundene Personen.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, inhaber, ma, ma2, maId, ma2Id;
const pushes = [];
test.before(async () => {
  P = await startPortal();
  P.app.locals.personalNow = () => new Date('2026-12-16T10:00:00Z');
  P.app.locals.personalPush = (to, title, body, url) => pushes.push({ to, title, body, url });
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  maId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Muster');
  ma2Id = P.addUser('erika', 'erika-passwort-1', 'employee', 'Erika Beispiel');
  P.db.prepare('UPDATE users SET is_new = 1 WHERE id = ?').run(maId);
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
  ma = P.client(); await ma.login('max', 'max-passwort-12');
  ma2 = P.client(); await ma2.login('erika', 'erika-passwort-1');
});
test.after(() => P.close());

const form = (fields, name = 'beleg.pdf', body = '%PDF-1.4 test') => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  if (name) f.append('file', new Blob([body], { type: 'application/pdf' }), name);
  return f;
};

test('eigene Akte ohne Notizen und ohne interne Prüfung, mit Lohn und Hinweisen für mich', async () => {
  await inhaber.call('PUT', `/api/admin/personal/${maId}/profile`, { city: 'München', notes: 'Nur intern', license_has: true, license_classes: ['B'], license_checked_at: '2026-01-01', license_valid_until: '2030-01-01' });
  await inhaber.call('POST', `/api/admin/personal/${maId}/wages`, { valid_from: '2026-01-01', euro: '15,00' });
  const r = await ma.call('GET', '/api/me/unterlagen');
  assert.equal(r.status, 200, r.text);
  assert.match(r.headers.get('cache-control'), /no-store/);
  assert.equal(r.json.profile.city, 'München');
  assert.equal('notes' in r.json.profile, false);
  assert.equal('license_checked_at' in r.json.profile, false);
  assert.equal('license_valid_until' in r.json.profile, false);
  assert.equal(r.json.profile.license_has, true);
  assert.equal('fuehrerschein' in r.json.kinds, false, 'keine Führerschein-Kopie zum Hochladen');
  assert.equal(r.json.currentWage.cents, 1500);
  const codes = r.json.hints.map(h => h.code).sort();
  assert.deepEqual(codes, ['hygiene_fehlt'], 'Personalfragebogen und Führerscheinprüfung sieht nur der Admin');
  assert.ok(r.json.hints.every(h => h.text));
});

test('Admins haben keine eigenen Unterlagen', async () => {
  assert.equal((await inhaber.call('GET', '/api/me/unterlagen')).status, 403);
  assert.equal((await inhaber.call('POST', '/api/me/unterlagen', form({ kind: 'fragebogen' }))).status, 403);
});

test('Hochladen legt das Dokument an, meldet es den Admins mit Freigabe und erledigt den Hinweis', async () => {
  const r = await ma.call('POST', '/api/me/unterlagen', form({ kind: 'hygiene', doc_date: '2026-12-10' }, 'hygiene.pdf'));
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(pushes.at(-1), { to: 'admins', title: 'Neue Unterlage', body: 'Max Muster: Hygienebelehrung', url: `/personal.html#${maId}` });
  const mine = (await ma.call('GET', '/api/me/unterlagen')).json;
  assert.ok(!mine.hints.some(h => h.code === 'hygiene_fehlt'));
  assert.equal(mine.docs[0].by_self, true);
  assert.equal(mine.docs[0].stored_name, undefined);
  const akte = (await inhaber.call('GET', `/api/admin/personal/${maId}`)).json;
  assert.ok(akte.hints.some(h => h.code === 'neue_dokumente'));
  assert.match(akte.log[0].text, /Hygienebelehrung hochgeladen \(selbst\)/);
  // Ansehen durch den Admin erledigt „neu“.
  await inhaber.call('GET', `/api/admin/personal/${maId}/docs/${r.json.id}/file`);
  assert.ok(!(await inhaber.call('GET', `/api/admin/personal/${maId}`)).json.hints.some(h => h.code === 'neue_dokumente'));
});

test('eigene Datei öffnen ja, fremde nein; ändern oder löschen gibt es für Mitarbeiter nicht', async () => {
  const id = (await ma.call('GET', '/api/me/unterlagen')).json.docs[0].id;
  const own = await ma.call('GET', `/api/me/unterlagen/${id}/file`);
  assert.equal(own.status, 200);
  assert.match(own.headers.get('cache-control'), /no-store/);
  assert.equal((await ma2.call('GET', `/api/me/unterlagen/${id}/file`)).status, 404);
  assert.equal((await ma.call('DELETE', `/api/me/unterlagen/${id}`)).status, 404);
  assert.equal((await ma.call('PUT', `/api/me/unterlagen/${id}`, { kind: 'sonstiges' })).status, 404);
  assert.equal(ma2Id > 0, true);
});

test('falsche Dateiart oder fehlende Angaben: 400, keine Meldung', async () => {
  const n = pushes.length;
  assert.equal((await ma.call('POST', '/api/me/unterlagen', form({ kind: 'sonstiges', title: 'x' }, 'seite.html', '<b>x</b>'))).status, 400);
  assert.equal((await ma.call('POST', '/api/me/unterlagen', form({ kind: 'immatrikulation' }))).status, 400);
  assert.equal((await ma.call('POST', '/api/me/unterlagen', form({ kind: 'fragebogen' }, null))).status, 400);
  assert.equal(pushes.length, n);
});

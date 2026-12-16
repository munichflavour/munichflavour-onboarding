// Personalakte: Erinnerungen per Push. Je Frist und Person höchstens einmal, Mitarbeiter nur mit Push-Abo,
// Führerschein an Admins, Ehemalige nie. Erfundene Personen.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, run, maId, ma2Id;
let day = '2026-12-16';
const pushes = [];
test.before(async () => {
  P = await startPortal();
  P.app.locals.personalNow = () => new Date(`${day}T10:00:00Z`);
  P.app.locals.personalPush = (to, title, body, url) => { pushes.push({ to, title, body, url }); return { gesendet: 1, fehler: 0 }; };
  run = () => P.app.locals.personalReminders.run();
  maId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Muster');
  ma2Id = P.addUser('erika', 'erika-passwort-1', 'employee', 'Erika Beispiel');
  P.db.prepare('UPDATE users SET is_new = 1 WHERE id = ?').run(maId);
  // Fragebogen für beide da, damit nur die geprüften Fristen zählen.
  for (const id of [maId, ma2Id]) {
    P.db.prepare("INSERT INTO personal_docs (user_id, kind, stored_name) VALUES (?, 'fragebogen', 'x.pdf')").run(id);
  }
});
test.after(() => P.close());

const subscribe = id => P.db.prepare("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, 'k', 'a')")
  .run(id, `https://fcm.googleapis.com/${id}`);

test('ohne Push-Abo bekommt der Mitarbeiter nichts, und nichts wird als gesendet gemerkt', async () => {
  await run();
  assert.deepEqual(pushes, []);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM personal_push').get().n, 0);
});

test('mit Abo: neue Person bekommt die Hygiene-Erinnerung einmal, auch nach weiteren Läufen', async () => {
  subscribe(maId);
  await run();
  assert.deepEqual(pushes, [{ to: { user: maId }, title: 'Hygienebelehrung', body: 'Hygienebelehrung machen und hochladen', url: '/unterlagen.html' }]);
  await run();
  await run();
  assert.equal(pushes.length, 1);
});

test('neue Frist (anderes Datum) erinnert wieder', async () => {
  pushes.length = 0;
  subscribe(ma2Id);
  P.db.prepare("INSERT INTO personal_docs (user_id, kind, doc_date, stored_name) VALUES (?, 'hygiene', '2025-01-10', 'h.pdf')").run(ma2Id);
  await run();
  assert.deepEqual(pushes.map(p => [p.to.user, p.title, p.body]), [[ma2Id, 'Hygienebelehrung', 'Hygienebelehrung bis 10.01.2027 erneuern']]);
  day = '2027-01-10';
  await run();
  assert.deepEqual(pushes.at(-1).body, 'Hygienebelehrung erneuern und hochladen');
  assert.equal(pushes.length, 2);
  day = '2026-12-16';
});

test('Führerschein: Admins bekommen die Meldung einmal', async () => {
  pushes.length = 0;
  P.db.prepare("INSERT INTO personal_profiles (user_id, license_classes, license_valid_until, license_checked_at) VALUES (?, '[\"B\"]', '2027-01-05', '2026-10-01')").run(ma2Id);
  await run();
  await run();
  assert.deepEqual(pushes, [{ to: 'admins', title: 'Führerschein', body: 'Erika Beispiel: Führerschein läuft am 05.01.2027 ab', url: `/personal.html#${ma2Id}` }]);
});

test('kommt nichts an (Push aus), wird es beim nächsten Lauf noch einmal versucht', async () => {
  pushes.length = 0;
  const id = P.addUser('moritz', 'moritz-passwort-1', 'employee', 'Moritz Beispiel');
  P.db.prepare('UPDATE users SET is_new = 1 WHERE id = ?').run(id);
  P.db.prepare("INSERT INTO personal_docs (user_id, kind, stored_name) VALUES (?, 'fragebogen', 'x.pdf')").run(id);
  subscribe(id);
  const real = P.app.locals.personalPush;
  P.app.locals.personalPush = () => ({ gesendet: 0, fehler: 0 });
  await run();
  P.app.locals.personalPush = real;
  await run();
  assert.deepEqual(pushes.map(p => p.to.user), [id]);
});

test('Ehemalige bekommen nichts', async () => {
  pushes.length = 0;
  const id = P.addUser('lena', 'lena-passwort-12', 'employee', 'Lena Beispiel');
  P.db.prepare("UPDATE users SET is_new = 1, left_at = '2026-12-01' WHERE id = ?").run(id);
  subscribe(id);
  await run();
  assert.deepEqual(pushes, []);
});

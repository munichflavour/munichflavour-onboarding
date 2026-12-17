// Personalakte: Mitarbeiter ändern Anschrift, Telefon und E-Mail selbst; Admins mit Freigabe Personal bekommen
// eine Push-Mitteilung und ein Schild „Angaben geändert“, bis jemand „Gesehen“ drückt. Erfundene Personen.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, inhaber, chef, ma, maId;
const pushes = [];
test.before(async () => {
  P = await startPortal();
  P.app.locals.personalNow = () => new Date('2026-12-16T10:00:00Z');
  P.app.locals.personalPush = (to, title, body, url) => pushes.push({ to, title, body, url });
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  const chefId = P.addUser('chef', 'chef-passwort-12', 'admin', 'Chef Ohne Personal');
  P.db.prepare('UPDATE users SET admin_programs = ? WHERE id = ?').run(JSON.stringify(['catering']), chefId);
  maId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Muster');
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
  chef = P.client(); await chef.login('chef', 'chef-passwort-12');
  ma = P.client(); await ma.login('max', 'max-passwort-12');
  await inhaber.call('PUT', `/api/admin/personal/${maId}/profile`, { street: 'Alte Gasse 1', zip: '80331', city: 'München', notes: 'Nur intern', clothing_size: 'M', employment: 'minijob' });
});
test.after(() => P.close());

const profile = () => P.db.prepare('SELECT * FROM personal_profiles WHERE user_id = ?').get(maId);
const lastLog = () => P.db.prepare('SELECT by_name, text FROM personal_log WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(maId);
const listRow = async () => (await inhaber.call('GET', '/api/admin/personal')).json.active.find(u => u.id === maId);

test('Mitarbeiter ändert Anschrift, Telefon und E-Mail; andere Felder bleiben, Admins bekommen Bescheid', async () => {
  pushes.length = 0;
  const r = await ma.call('PUT', '/api/me/angaben', {
    street: 'Neue Straße 5', zip: '80333', city: 'München', phone: '0170 1234567', email: 'max@example.org',
    notes: 'gehackt', clothing_size: 'XXL', employment: 'vollzeit', birth_date: '2000-01-01',
  });
  assert.equal(r.status, 200, r.text);
  const p = profile();
  assert.equal(p.street, 'Neue Straße 5');
  assert.equal(p.zip, '80333');
  assert.equal(p.phone, '0170 1234567');
  assert.equal(p.email, 'max@example.org');
  assert.equal(p.notes, 'Nur intern');
  assert.equal(p.clothing_size, 'M');
  assert.equal(p.employment, 'minijob');
  assert.equal(p.birth_date, null);
  assert.deepEqual(pushes, [{ to: 'admins', title: 'Angaben geändert', body: 'Max Muster: Anschrift, Telefon, E-Mail', url: `/personal.html#${maId}` }]);
  assert.deepEqual(lastLog(), { by_name: 'Max Muster', text: 'Angaben geändert (selbst): Anschrift, Telefon, E-Mail' });
});

test('Schild in Liste und Akte, bis ein Admin „Gesehen“ drückt; weitere Änderungen kommen dazu', async () => {
  let row = await listRow();
  assert.deepEqual(row.selfChange.fields, ['Anschrift', 'Telefon', 'E-Mail']);
  assert.ok(row.selfChange.at);
  pushes.length = 0;
  assert.equal((await ma.call('PUT', '/api/me/angaben', { phone: '0170 7654321' })).status, 200);
  assert.equal(pushes[0].body, 'Max Muster: Telefon');
  row = await listRow();
  assert.deepEqual(row.selfChange.fields, ['Anschrift', 'Telefon', 'E-Mail'], 'keine Doppelten, Reihenfolge fest');
  const akte = (await inhaber.call('GET', `/api/admin/personal/${maId}`)).json;
  assert.deepEqual(akte.selfChange.fields, ['Anschrift', 'Telefon', 'E-Mail']);

  assert.equal((await chef.call('POST', `/api/admin/personal/${maId}/angaben-gesehen`)).status, 403, 'ohne Freigabe Personal');
  assert.equal((await ma.call('POST', `/api/admin/personal/${maId}/angaben-gesehen`)).status, 403);
  const seen = await inhaber.call('POST', `/api/admin/personal/${maId}/angaben-gesehen`);
  assert.equal(seen.status, 200, seen.text);
  assert.equal((await listRow()).selfChange, null);
  assert.equal((await inhaber.call('GET', `/api/admin/personal/${maId}`)).json.selfChange, null);
  assert.deepEqual(lastLog(), { by_name: 'Inhaber Beispiel', text: 'Geänderte Angaben gesehen' });
});

test('Ohne Änderung keine Mitteilung, kein Schild, kein Verlauf', async () => {
  pushes.length = 0;
  const before = lastLog();
  const r = await ma.call('PUT', '/api/me/angaben', { street: ' Neue Straße 5 ', zip: '80333', city: 'München', phone: '0170 7654321', email: 'max@example.org' });
  assert.equal(r.status, 200, r.text);
  assert.equal(pushes.length, 0);
  assert.equal((await listRow()).selfChange, null);
  assert.deepEqual(lastLog(), before);
});

test('Prüfungen: E-Mail mit @, PLZ nur Ziffern, Längen; leer löscht', async () => {
  pushes.length = 0;
  const bad = async (body, re) => {
    const r = await ma.call('PUT', '/api/me/angaben', body);
    assert.equal(r.status, 400, r.text);
    assert.match(r.json.error, re);
  };
  await bad({ email: 'keine-adresse' }, /E-Mail/);
  await bad({ email: 'a b@example.org' }, /E-Mail/);
  await bad({ zip: '80a33' }, /PLZ/);
  await bad({ street: 'x'.repeat(201) }, /zu lang/);
  await bad({ phone: 12345 }, /Ungültig/);
  assert.equal(pushes.length, 0);
  assert.equal(profile().email, 'max@example.org', 'nichts gespeichert');
  const r = await ma.call('PUT', '/api/me/angaben', { email: '' });
  assert.equal(r.status, 200, r.text);
  assert.equal(profile().email, null);
  assert.equal(pushes[0].body, 'Max Muster: E-Mail');
  await inhaber.call('POST', `/api/admin/personal/${maId}/angaben-gesehen`);
});

test('Nur Mitarbeiter; Änderungen des Admins lösen kein Schild und keine Mitteilung aus', async () => {
  assert.equal((await inhaber.call('PUT', '/api/me/angaben', { phone: '1' })).status, 403);
  pushes.length = 0;
  assert.equal((await inhaber.call('PUT', `/api/admin/personal/${maId}/profile`, { phone: '089 123' })).status, 200);
  assert.equal(pushes.length, 0);
  assert.equal((await listRow()).selfChange, null);
});

test('Mitarbeiter sieht die eigenen Angaben ohne Schild-Daten', async () => {
  await ma.call('PUT', '/api/me/angaben', { phone: '0170 1111111' });
  const me = (await ma.call('GET', '/api/me/unterlagen')).json;
  assert.equal(me.profile.phone, '0170 1111111');
  assert.equal('self_changed' in me.profile, false);
  assert.equal('self_changed_at' in me.profile, false);
});

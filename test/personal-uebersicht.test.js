// Personalakte, Ausbau der Übersicht: Notfallkontakt entfällt (Daten werden gelöscht), neue Hinweise
// „Stundenlohn fehlt“ und „Beschäftigungsart fehlt“ (nur für Admins), Führerschein in der Liste,
// Programme und Überstunden in der Akte. Erfundene Personen und Beträge.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const R = require('../modules/personal/rules');
const schema = require('../modules/personal/schema');
const { startPortal } = require('./portal-helpers');

const base = (over = {}) => ({
  user: { is_new: 0, left_at: null },
  profile: { employment: 'minijob', werk_new: 0, ...(over.profile || {}) },
  docs: [{ kind: 'fragebogen', doc_date: '2025-03-01' }],
  wages: over.wages || [{ valid_from: '2026-01-01', cents: 1500 }],
});

test('Regeln: fehlender Stundenlohn und fehlende Beschäftigungsart sind offene Punkte nur für Admins', () => {
  const h = R.hintsFor(base({ profile: { employment: null }, wages: [] }), '2026-12-16');
  assert.deepEqual(h.map(x => [x.code, x.level, x.forEmployee, x.text]).sort(), [
    ['art_fehlt', 'open', false, 'Beschäftigungsart fehlt'],
    ['lohn_fehlt', 'open', false, 'Stundenlohn fehlt'],
  ]);
  // Ein Lohn, der erst später gilt, zählt als eingetragen (kein „fehlt“).
  assert.deepEqual(R.hintsFor(base({ wages: [{ valid_from: '2027-03-01', cents: 1600 }] }), '2026-12-16').map(x => x.code), []);
});

test('Migration löscht Notfallkontakt samt Spalten, andere Angaben bleiben', () => {
  const db = new Database(':memory:');
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, full_name TEXT, role TEXT)");
  db.exec('CREATE TABLE personal_meta (key TEXT PRIMARY KEY, value TEXT)');
  schema.MIGRATIONS.slice(0, 2).forEach(sql => db.exec(sql));
  db.prepare("INSERT INTO personal_meta (key, value) VALUES ('version', '2')").run();
  db.exec("INSERT INTO users (id, full_name, role) VALUES (1, 'Max Muster', 'employee')");
  db.exec("INSERT INTO personal_profiles (user_id, city, emergency_name, emergency_phone) VALUES (1, 'München', 'Erika Beispiel', '0151 1')");
  schema.migrate(db);
  const cols = db.prepare('PRAGMA table_info(personal_profiles)').all().map(c => c.name);
  assert.ok(!cols.includes('emergency_name') && !cols.includes('emergency_phone'), cols.join(','));
  assert.equal(db.prepare('SELECT city FROM personal_profiles WHERE user_id = 1').get().city, 'München');
  schema.migrate(db); // läuft ein zweites Mal ohne Fehler
});

let P, inhaber, maId;
test.before(async () => {
  P = await startPortal();
  P.app.locals.personalNow = () => new Date('2026-12-16T10:00:00Z');
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  maId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Muster');
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
});
test.after(() => P && P.close());

test('Notfallkontakt lässt sich nicht mehr speichern und kommt in der Akte nicht vor', async () => {
  const r = await inhaber.call('PUT', `/api/admin/personal/${maId}/profile`, { city: 'München', emergency_name: 'Erika Beispiel', emergency_phone: '0151 1' });
  assert.equal(r.status, 200, r.text);
  const akte = (await inhaber.call('GET', `/api/admin/personal/${maId}`)).json;
  assert.equal(akte.profile.city, 'München');
  assert.ok(!('emergency_name' in akte.profile) && !('emergency_phone' in akte.profile));
});

test('Liste liefert Führerschein ja/nein und die neuen Hinweise', async () => {
  await inhaber.call('PUT', `/api/admin/personal/${maId}/profile`, { license_has: false });
  const row = (await inhaber.call('GET', '/api/admin/personal')).json.active.find(u => u.id === maId);
  assert.equal(row.license_has, false);
  assert.ok(row.hints.some(h => h.code === 'lohn_fehlt'));
  assert.ok(row.hints.some(h => h.code === 'art_fehlt'));
  await inhaber.call('PUT', `/api/admin/personal/${maId}/profile`, { license_has: true, license_classes: ['B'] });
  const row2 = (await inhaber.call('GET', '/api/admin/personal')).json.active.find(u => u.id === maId);
  assert.equal(row2.license_has, true);
  assert.deepEqual(row2.licenseClasses, ['B']);
});

test('Akte liefert Programme und Überstunden', async () => {
  let akte = (await inhaber.call('GET', `/api/admin/personal/${maId}`)).json;
  assert.deepEqual(akte.programs.granted, []);
  assert.deepEqual(akte.programs.available.map(p => p.key).sort(), ['catering', 'einsatz', 'karten']);
  assert.ok(akte.programs.available.every(p => p.title));
  assert.equal(akte.overtime, null);
  assert.equal((await inhaber.call('PUT', `/api/admin/employees/${maId}/programs`, { programs: ['karten'] })).status, 200);
  assert.equal((await inhaber.call('PUT', `/api/admin/employees/${maId}/overtime`, { hours: 7.5, note: 'Stand Dezember' })).status, 200);
  akte = (await inhaber.call('GET', `/api/admin/personal/${maId}`)).json;
  assert.deepEqual(akte.programs.granted, ['karten']);
  assert.equal(akte.overtime.hours, 7.5);
  assert.ok(akte.overtime.updated_at);
  assert.deepEqual(akte.overtime.history.map(h => [h.hours, h.note]), [[7.5, 'Stand Dezember']]);
});

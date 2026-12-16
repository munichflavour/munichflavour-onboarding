// Regeln der Personalakte (reine Funktionen): welche Hinweise eine Akte an einem Tag hat. Erfundene Daten.
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../modules/personal/rules');

const base = (over = {}) => ({
  user: { is_new: 0, left_at: null, ...(over.user || {}) },
  profile: { employment: 'minijob', werk_new: 0, license_classes: null, license_valid_until: null, license_checked_at: null, ...(over.profile || {}) },
  docs: over.docs || [{ kind: 'fragebogen', doc_date: '2025-03-01' }],
  wages: over.wages || [{ valid_from: '2026-01-01', cents: 1500 }],
});
const codes = (akte, day) => R.hintsFor(akte, day).map(h => h.code).sort();

test('Mindestlohn: 13,90 € ab 2026, 14,60 € ab 2027', () => {
  assert.equal(R.minimumWage('2025-12-31'), null);
  assert.equal(R.minimumWage('2026-06-01'), 1390);
  assert.equal(R.minimumWage('2027-01-01'), 1460);
});

test('aktueller Lohn ist der jüngste mit Beginn bis heute, spätere gelten noch nicht', () => {
  const wages = [{ valid_from: '2026-01-01', cents: 1400 }, { valid_from: '2027-01-01', cents: 1500 }];
  assert.equal(R.currentWage(wages, '2026-12-16').cents, 1400);
  assert.equal(R.currentWage(wages, '2027-01-01').cents, 1500);
  assert.equal(R.currentWage([], '2026-12-16'), null);
});

test('alles da und Bestandskraft ohne Hygienebelehrung: kein Hinweis', () => {
  assert.deepEqual(codes(base(), '2026-12-16'), []);
});

test('ohne Personalfragebogen: Hinweis nur für Admins, nicht für den Mitarbeiter', () => {
  const h = R.hintsFor(base({ docs: [] }), '2026-12-16');
  assert.deepEqual(h.map(x => x.code), ['fragebogen']);
  assert.equal(h[0].level, 'open');
  assert.equal(h[0].forEmployee, false);
  assert.equal(h[0].meText, null);
});

test('neu im Team ohne Hygienebelehrung: sofort Hinweis', () => {
  const h = R.hintsFor(base({ user: { is_new: 1 } }), '2026-12-16');
  assert.deepEqual(h.map(x => x.code), ['hygiene_fehlt']);
  assert.equal(h[0].forEmployee, true);
  assert.equal(h[0].meText, 'Hygienebelehrung machen und hochladen');
});

test('Hygienebelehrung: 30 Tage vorher bald, nach 2 Jahren fällig, Fälligkeitstag als Schlüssel', () => {
  const akte = base({ docs: [{ kind: 'fragebogen' }, { kind: 'hygiene', doc_date: '2025-01-10' }] });
  assert.deepEqual(codes(akte, '2026-12-10'), []);
  const bald = R.hintsFor(akte, '2026-12-16');
  assert.deepEqual(bald.map(x => [x.code, x.level, x.dueKey]), [['hygiene_bald', 'todo', '2027-01-10']]);
  const faellig = R.hintsFor(akte, '2027-01-10');
  assert.deepEqual(faellig.map(x => [x.code, x.level, x.dueKey]), [['hygiene_faellig', 'open', '2027-01-10']]);
  // Die jüngste Belehrung zählt.
  akte.docs.push({ kind: 'hygiene', doc_date: '2027-01-05' });
  assert.deepEqual(codes(akte, '2027-01-10'), []);
});

test('Werkstudent neu ohne Bescheinigung: Hinweis; Minijob oder Bestand: nichts', () => {
  assert.deepEqual(codes(base({ user: { is_new: 1 }, profile: { employment: 'werkstudent' },
    docs: [{ kind: 'fragebogen' }, { kind: 'hygiene', doc_date: '2026-11-01' }] }), '2026-12-16'), ['immatrikulation_fehlt']);
  assert.deepEqual(codes(base({ profile: { employment: 'werkstudent' } }), '2026-12-16'), []);
  assert.deepEqual(codes(base({ profile: { employment: 'werkstudent', werk_new: 1 } }), '2026-12-16'), ['immatrikulation_fehlt']);
});

test('Immatrikulation: 14 Tage vorher bald, danach abgelaufen, nur solange Werkstudent', () => {
  const akte = base({ profile: { employment: 'werkstudent' }, docs: [{ kind: 'fragebogen' }, { kind: 'immatrikulation', valid_until: '2027-03-31' }] });
  assert.deepEqual(codes(akte, '2027-03-16'), []);
  assert.deepEqual(codes(akte, '2027-03-17'), ['immatrikulation_bald']);
  assert.deepEqual(codes(akte, '2027-04-01'), ['immatrikulation_abgelaufen']);
  akte.profile.employment = 'minijob';
  assert.deepEqual(codes(akte, '2027-04-01'), []);
});

test('Führerschein: läuft in 30 Tagen ab, abgelaufen; nur für Admins', () => {
  const akte = base({ profile: { license_classes: '["B"]', license_valid_until: '2027-01-10', license_checked_at: '2026-10-01' } });
  const bald = R.hintsFor(akte, '2026-12-16');
  assert.deepEqual(bald.map(x => [x.code, x.forEmployee]), [['fs_bald', false]]);
  assert.deepEqual(codes(akte, '2027-01-11'), ['fs_abgelaufen']);
});

test('Führerscheinprüfung: nie geprüft = zu tun, 6 Monate nach der Prüfung fällig', () => {
  const nie = R.hintsFor(base({ profile: { license_classes: '["B","BE"]' } }), '2026-12-16');
  assert.deepEqual(nie.map(x => [x.code, x.level, x.dueKey]), [['fs_pruefen', 'todo', 'nie']]);
  const akte = base({ profile: { license_classes: '["B"]', license_checked_at: '2026-06-01' } });
  assert.deepEqual(codes(akte, '2026-11-30'), []);
  assert.deepEqual(R.hintsFor(akte, '2026-12-01').map(x => [x.code, x.level, x.dueKey]), [['fs_pruefen', 'open', '2026-12-01']]);
  // Ohne Klassen keine Prüfung.
  assert.deepEqual(codes(base({ profile: { license_classes: '[]' } }), '2026-12-16'), []);
});

test('Lohn unter Mindestlohn: offen; vor einer Erhöhung schon vorher als bald', () => {
  assert.deepEqual(codes(base({ wages: [{ valid_from: '2026-01-01', cents: 1300 }] }), '2026-06-01'), ['mindestlohn']);
  // 13,90 € reichen 2026, ab 2027 nicht mehr: ab 60 Tage vorher Hinweis.
  const akte = base({ wages: [{ valid_from: '2026-01-01', cents: 1390 }] });
  assert.deepEqual(codes(akte, '2026-10-01'), []);
  assert.deepEqual(R.hintsFor(akte, '2026-12-16').map(x => [x.code, x.level, x.forEmployee]), [['mindestlohn_bald', 'todo', false]]);
  assert.deepEqual(codes(akte, '2027-01-02'), ['mindestlohn']);
  akte.wages.push({ valid_from: '2027-01-01', cents: 1460 });
  assert.deepEqual(codes(akte, '2026-12-16'), []);
  assert.deepEqual(codes(akte, '2027-01-02'), []);
});

test('selbst hochgeladene, ungesehene Unterlagen: Hinweis nur für Admins', () => {
  const h = R.hintsFor(base({ docs: [{ kind: 'fragebogen', by_self: 1, seen_at: null }] }), '2026-12-16');
  assert.deepEqual(h.map(x => [x.code, x.forEmployee]), [['neue_dokumente', false]]);
});

test('ausgeschieden: keine Hinweise', () => {
  assert.deepEqual(codes(base({ user: { is_new: 1, left_at: '2026-11-30' }, docs: [] }), '2026-12-16'), []);
});

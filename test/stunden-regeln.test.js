const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../modules/stunden/rules');

test('über Mitternacht zählt zum Tag des Beginns', () => {
  const t = R.entryTimes('2026-12-13', '16:00', '01:45', 30);
  assert.equal(t.minutes, 555);
  assert.equal(t.startAt, '2026-12-13T15:00:00.000Z');
});
test('Zeitumstellung Oktober: 20:00 bis 04:00 sind 9 Stunden', () => {
  assert.equal(R.entryTimes('2026-10-24', '20:00', '04:00', 0).minutes, 540);
});
test('Zeitumstellung März: 20:00 bis 04:00 sind 7 Stunden', () => {
  assert.equal(R.entryTimes('2026-03-28', '20:00', '04:00', 0).minutes, 420);
});
test('ungültig: Pause länger als Dauer, Ende gleich Beginn, falsches Format', () => {
  assert.throws(() => R.entryTimes('2026-12-13', '10:00', '11:00', 61), R.Invalid);
  assert.throws(() => R.entryTimes('2026-12-13', '10:00', '10:00', 0), R.Invalid);
  assert.throws(() => R.entryTimes('2026-12-13', '25:00', '10:00', 0), R.Invalid);
  assert.throws(() => R.entryTimes('2026-12-13', '10:00', '11:00', -5), R.Invalid);
  assert.throws(() => R.entryTimes('13.12.2026', '10:00', '11:00', 0), R.Invalid);
});
test('Pause nach Gesetz', () => {
  assert.deepEqual([360, 361, 540, 541].map(R.minPause), [0, 30, 30, 45]);
});
test('Grenzen je Art', () => {
  const wages = [{ valid_from: '2026-01-01', cents: 1500 }];
  const L = o => R.limitFor({ wages, regeln: R.DEFAULT_REGELN, ...o });
  assert.deepEqual(L({ employment: 'minijob', month: '2026-12' }), { mode: 'konto', limitMin: 2400, missing: null });
  assert.deepEqual(L({ employment: 'minijob', month: '2027-01' }), { mode: 'konto', limitMin: 2520, missing: null });
  assert.deepEqual(L({ employment: 'werkstudent', month: '2027-01' }), { mode: 'konto', limitMin: 4800, missing: null });
  assert.equal(L({ employment: 'vollzeit', month: '2027-01' }).mode, 'fest');
  assert.equal(L({ employment: 'teilzeit', month: '2027-01' }).mode, 'fest');
  assert.equal(L({ employment: 'aushilfe', month: '2027-01' }).mode, 'aushilfe');
  assert.deepEqual(R.limitFor({ employment: null, wages, month: '2027-01', regeln: R.DEFAULT_REGELN }), { mode: 'fehlt', limitMin: null, missing: 'art' });
  assert.deepEqual(R.limitFor({ employment: 'minijob', wages: [], month: '2027-01', regeln: R.DEFAULT_REGELN }), { mode: 'fehlt', limitMin: null, missing: 'lohn' });
  // erster Lohn ab dem 15.: gilt für den ganzen Monat
  assert.equal(R.limitFor({ employment: 'minijob', wages: [{ valid_from: '2027-01-15', cents: 1500 }], month: '2027-01', regeln: R.DEFAULT_REGELN }).limitMin, 2520);
});
test('Vorschlag auszahlen', () => {
  assert.deepEqual(R.proposePaid({ workedMin: 3120, limitMin: 2400, balanceMin: 360, mode: 'konto' }), { paidMin: 2400, deltaMin: 720 });
  assert.deepEqual(R.proposePaid({ workedMin: 1860, limitMin: 2400, balanceMin: 1080, mode: 'konto' }), { paidMin: 2400, deltaMin: -540 });
  assert.deepEqual(R.proposePaid({ workedMin: 1860, limitMin: 2400, balanceMin: 120, mode: 'konto' }), { paidMin: 1980, deltaMin: -120 });
  assert.deepEqual(R.proposePaid({ workedMin: 1860, limitMin: 2400, balanceMin: -300, mode: 'konto' }), { paidMin: 1860, deltaMin: 0 });
  assert.deepEqual(R.proposePaid({ workedMin: 720, limitMin: null, balanceMin: 0, mode: 'aushilfe' }), { paidMin: 720, deltaMin: null });
  assert.deepEqual(R.proposePaid({ workedMin: 9000, limitMin: null, balanceMin: 0, mode: 'fest' }), { paidMin: null, deltaMin: null });
});
test('Markierungen', () => {
  const e = (id, day, s, en, p, onSiteMin) => ({ id, day, ...R.entryTimes(day, s, en, p), pauseMin: p, onSiteMin });
  const f = R.flagsFor([e(1, '2026-12-12', '14:00', '01:00', 45), e(2, '2026-12-13', '09:00', '16:00', 0), e(3, '2026-12-15', '18:00', '22:00', 0, 300)]);
  assert.deepEqual(f[1], ['ueber10']);
  assert.deepEqual(f[2].sort(), ['pause', 'ruhezeit']);
  assert.deepEqual(f[3], ['vorort']);
});
test('kürzer als vor Ort: Zeit von Beginn bis Ende zählt, nicht die Arbeitszeit ohne Pause', () => {
  const e = (id, day, s, en, p, onSiteMin) => ({ id, day, ...R.entryTimes(day, s, en, p), pauseMin: p, onSiteMin });
  // Vor Ort 15:00 bis 23:00 (480 min).
  const f = R.flagsFor([e(1, '2026-12-12', '15:00', '23:00', 30, 480), e(2, '2026-12-14', '15:00', '22:00', 30, 480)]);
  assert.deepEqual(f[1], [], '15:00 bis 23:00 mit 30 min Pause');
  assert.deepEqual(f[2], ['vorort'], '15:00 bis 22:00');
});
test('Hilfsfunktionen', () => {
  assert.equal(R.fmtMin(465), '7:45');
  assert.equal(R.fmtMin(5), '0:05');
  assert.equal(R.monthOf('2026-12-13'), '2026-12');
  assert.equal(R.monthEnd('2026-12'), '2026-12-31');
  assert.equal(R.monthEnd('2028-02'), '2028-02-29');
});
test('Warnungen 50 Prozent und 12 Monate', () => {
  assert.deepEqual(R.warningsFor({ deltaMin: 1260, limitMin: 2400, ledger: [], monthEnd: '2027-01-31' }), ['ueber50']);
  assert.deepEqual(R.warningsFor({ deltaMin: 0, limitMin: 2400, ledger: [{ at: '2026-01-10', min: 600 }, { at: '2026-03-31', min: -120 }], monthEnd: '2027-01-31' }), ['alt12']);
  assert.deepEqual(R.warningsFor({ deltaMin: 0, limitMin: 2400, ledger: [{ at: '2026-01-10', min: 600 }, { at: '2026-06-30', min: -600 }], monthEnd: '2027-01-31' }), []);
});

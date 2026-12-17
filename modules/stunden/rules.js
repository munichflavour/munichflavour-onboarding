// Reine Rechenregeln der Stundenerfassung (keine Datenbank, keine Uhr).
const { berlinMs, addDays } = require('../eventabschluss/logic');

const DEFAULT_REGELN = { minijobCents: [['2026-01-01', 60300], ['2027-01-01', 63300]], werkstudentMin: 4800 };

class Invalid extends Error {}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_ENTRY_MIN = 1440;

function entryTimes(day, start, end, pauseMin) {
  if (typeof day !== 'string' || !DAY_RE.test(day) || Number.isNaN(Date.parse(day + 'T00:00:00Z')) ||
      new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) !== day) throw new Invalid('Bitte einen gültigen Tag angeben.');
  if (typeof start !== 'string' || !HM_RE.test(start)) throw new Invalid('Bitte einen gültigen Beginn angeben.');
  if (typeof end !== 'string' || !HM_RE.test(end)) throw new Invalid('Bitte ein gültiges Ende angeben.');
  if (!Number.isInteger(pauseMin) || pauseMin < 0) throw new Invalid('Die Pause muss eine ganze Zahl von Minuten sein.');
  if (start === end) throw new Invalid('Ende und Beginn dürfen nicht gleich sein.');
  const startMs = berlinMs(day, start);
  const endMs = berlinMs(end > start ? day : addDays(day, 1), end);
  const gross = Math.round((endMs - startMs) / 60000);
  if (gross > MAX_ENTRY_MIN) throw new Invalid('Ein Eintrag darf höchstens 24 Stunden dauern.');
  const minutes = gross - pauseMin;
  if (minutes <= 0) throw new Invalid('Die Pause muss kürzer sein als die Arbeitszeit.');
  return { startAt: new Date(startMs).toISOString(), endAt: new Date(endMs).toISOString(), minutes };
}

const minPause = minutes => (minutes > 540 ? 45 : minutes > 360 ? 30 : 0);

const monthOf = day => day.slice(0, 7);
function monthEnd(month) {
  const y = +month.slice(0, 4), m = +month.slice(5, 7);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
function fmtMin(min) {
  const a = Math.abs(Math.round(min));
  return `${min < 0 ? '-' : ''}${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`;
}

// Erster im Monat gültiger Stundenlohn (Cent) oder null.
function wageFor(wages, month) {
  const first = month + '-01', last = monthEnd(month);
  const list = (wages || []).filter(w => w && w.valid_from && Number.isFinite(w.cents)).sort((a, b) => a.valid_from.localeCompare(b.valid_from));
  const before = list.filter(w => w.valid_from <= first);
  if (before.length) return before[before.length - 1].cents;
  const inMonth = list.find(w => w.valid_from <= last);
  return inMonth ? inMonth.cents : null;
}

function limitFor({ employment, wages, month, regeln }) {
  const r = regeln || DEFAULT_REGELN;
  if (employment === 'vollzeit' || employment === 'teilzeit') return { mode: 'fest', limitMin: null, missing: null };
  if (employment === 'aushilfe') return { mode: 'aushilfe', limitMin: null, missing: null };
  if (employment === 'werkstudent') return { mode: 'konto', limitMin: r.werkstudentMin, missing: null };
  if (employment === 'minijob') {
    const cents = wageFor(wages, month);
    if (!cents || cents <= 0) return { mode: 'fehlt', limitMin: null, missing: 'lohn' };
    const steps = [...r.minijobCents].sort((a, b) => a[0].localeCompare(b[0]));
    let grenze = steps[0][1];
    for (const [from, c] of steps) if (from <= month + '-01') grenze = c;
    return { mode: 'konto', limitMin: Math.floor((grenze / cents) * 60 / 15) * 15, missing: null };
  }
  return { mode: 'fehlt', limitMin: null, missing: 'art' };
}

function proposePaid({ workedMin, limitMin, balanceMin, mode }) {
  if (mode === 'aushilfe') return { paidMin: workedMin, deltaMin: null };
  if (mode !== 'konto') return { paidMin: null, deltaMin: null };
  if (workedMin >= limitMin) return { paidMin: limitMin, deltaMin: workedMin - limitMin };
  const take = Math.max(0, Math.min(limitMin - workedMin, balanceMin));
  return { paidMin: workedMin + take, deltaMin: take ? -take : 0 };
}

function flagsFor(entries) {
  const out = {}, byDay = {};
  for (const e of entries) {
    out[e.id] = [];
    (byDay[e.day] = byDay[e.day] || []).push(e);
  }
  const add = (id, code) => { if (!out[id].includes(code)) out[id].push(code); };
  for (const [day, list] of Object.entries(byDay)) {
    const sum = list.reduce((s, e) => s + e.minutes, 0);
    const pauses = list.reduce((s, e) => s + (e.pauseMin || 0), 0);
    for (const e of list) {
      if (sum > 600) add(e.id, 'ueber10');
      if (pauses < minPause(sum)) add(e.id, 'pause');
      // Brutto (Beginn bis Ende, also mit Pause) gegen die Zeit vor Ort: die Pause verbringt man auch vor Ort.
      if (typeof e.onSiteMin === 'number' && e.minutes + (e.pauseMin || 0) < e.onSiteMin) add(e.id, 'vorort');
    }
    const next = byDay[addDays(day, 1)];
    if (next) {
      const lastEnd = Math.max(...list.map(e => Date.parse(e.endAt)));
      const firstNext = next.reduce((a, b) => (Date.parse(b.startAt) < Date.parse(a.startAt) ? b : a));
      if ((Date.parse(firstNext.startAt) - lastEnd) / 60000 < 660) add(firstNext.id, 'ruhezeit');
    }
  }
  return out;
}

function warningsFor({ deltaMin, limitMin, ledger, monthEnd: end }) {
  const out = [];
  if (limitMin && deltaMin > limitMin / 2) out.push('ueber50');
  const lots = [];
  const book = (at, min) => {
    if (min > 0) lots.push({ at, min });
    else {
      let rest = -min;
      for (const l of lots) { const t = Math.min(l.min, rest); l.min -= t; rest -= t; if (!rest) break; }
    }
  };
  [...(ledger || [])].sort((a, b) => a.at.localeCompare(b.at)).forEach(l => book(l.at, l.min));
  if (deltaMin) book(end, deltaMin);
  const cutoff = `${+end.slice(0, 4) - 1}${end.slice(4)}`;
  if (lots.some(l => l.min > 0 && l.at < cutoff)) out.push('alt12');
  return out;
}

module.exports = { DEFAULT_REGELN, Invalid, entryTimes, minPause, limitFor, proposePaid, flagsFor, warningsFor, fmtMin, monthOf, monthEnd };

// Regeln der Personalakte als reine Funktionen: Welche Hinweise hat eine Akte an einem Tag (YYYY-MM-DD)?
// Ein Hinweis: { code, level: 'open' (rot: fehlt, abgelaufen) | 'todo' (gold: bald, zu tun), text (für Admins),
// meText (für den Mitarbeiter, nur wenn forEmployee), forEmployee, dueKey (Frist; je Frist höchstens eine Push) }.

// Gesetzlicher Mindestlohn je Stunde in Cent, ab Datum.
const MINDESTLOHN = [['2026-01-01', 1390], ['2027-01-01', 1460]];
const HYGIENE_JAHRE = 2;
const HYGIENE_BALD_TAGE = 30;
const IMMA_BALD_TAGE = 14;
const FS_BALD_TAGE = 30;
const FS_PRUEF_MONATE = 6;
const LOHN_BALD_TAGE = 60;

const KINDS = {
  fragebogen: 'Personalfragebogen',
  hygiene: 'Hygienebelehrung',
  immatrikulation: 'Immatrikulationsbescheinigung',
  fuehrerschein: 'Führerschein',
  aufenthalt: 'Aufenthaltstitel',
  sonstiges: 'Sonstiges',
};

const toDate = iso => new Date(`${iso}T00:00:00Z`);
const iso = d => d.toISOString().slice(0, 10);
const addDays = (day, n) => { const d = toDate(day); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const addMonths = (day, n) => { const d = toDate(day); d.setUTCMonth(d.getUTCMonth() + n); return iso(d); };
const addYears = (day, n) => addMonths(day, 12 * n);
const de = day => (day ? `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}` : '');
const euro = cents => `${(cents / 100).toFixed(2).replace('.', ',')} €`;

function minimumWage(day) {
  let cents = null;
  for (const [from, c] of MINDESTLOHN) if (from <= day) cents = c;
  return cents;
}

// Jüngster Lohn mit Beginn bis day (spätere Einträge gelten noch nicht).
function currentWage(wages, day) {
  return (wages || []).filter(w => w.valid_from <= day)
    .sort((a, b) => (a.valid_from < b.valid_from ? 1 : a.valid_from > b.valid_from ? -1 : (b.id || 0) - (a.id || 0)))[0] || null;
}

const classesOf = profile => {
  try {
    const list = JSON.parse((profile && profile.license_classes) || '[]');
    return Array.isArray(list) ? list : [];
  } catch { return []; }
};

const latest = (docs, kind, field) => (docs || []).filter(d => d.kind === kind && d[field]).map(d => d[field]).sort().pop() || null;

function hintsFor({ user, profile, docs, wages }, day) {
  if (!user || user.left_at) return [];
  const p = profile || {};
  const list = docs || [];
  const hints = [];
  const add = (code, level, text, opts = {}) => hints.push({ code, level, text, forEmployee: !!opts.meText,
    meText: opts.meText || null, dueKey: opts.dueKey || code });

  if (!list.some(d => d.kind === 'fragebogen')) {
    // Nur für Admins: Mitarbeiter bekommen dazu keine Meldung (Wunsch des Inhabers).
    add('fragebogen', 'open', 'Personalfragebogen fehlt', { dueKey: 'fehlt' });
  }

  const hygiene = latest(list, 'hygiene', 'doc_date');
  if (!hygiene && !list.some(d => d.kind === 'hygiene')) {
    if (user.is_new) add('hygiene_fehlt', 'open', 'Hygienebelehrung fehlt', { meText: 'Hygienebelehrung machen und hochladen', dueKey: 'fehlt' });
  } else if (hygiene) {
    const due = addYears(hygiene, HYGIENE_JAHRE);
    if (day >= due) add('hygiene_faellig', 'open', `Hygienebelehrung fällig seit ${de(due)}`, { meText: 'Hygienebelehrung erneuern und hochladen', dueKey: due });
    else if (day >= addDays(due, -HYGIENE_BALD_TAGE)) add('hygiene_bald', 'todo', `Hygienebelehrung fällig am ${de(due)}`, { meText: `Hygienebelehrung bis ${de(due)} erneuern`, dueKey: due });
  }

  if (p.employment === 'werkstudent') {
    const until = latest(list, 'immatrikulation', 'valid_until');
    if (!until && !list.some(d => d.kind === 'immatrikulation')) {
      if (user.is_new || p.werk_new) add('immatrikulation_fehlt', 'open', 'Immatrikulationsbescheinigung fehlt', { meText: 'Immatrikulationsbescheinigung hochladen', dueKey: 'fehlt' });
    } else if (until) {
      if (day > until) add('immatrikulation_abgelaufen', 'open', `Immatrikulationsbescheinigung abgelaufen am ${de(until)}`, { meText: 'Neue Immatrikulationsbescheinigung hochladen', dueKey: until });
      else if (day >= addDays(until, -IMMA_BALD_TAGE)) add('immatrikulation_bald', 'todo', `Immatrikulationsbescheinigung gültig bis ${de(until)}`, { meText: `Neue Immatrikulationsbescheinigung bis ${de(until)} hochladen`, dueKey: until });
    }
  }

  if (p.license_valid_until) {
    const until = p.license_valid_until;
    if (day > until) add('fs_abgelaufen', 'open', `Führerschein abgelaufen am ${de(until)}`, { dueKey: until });
    else if (day >= addDays(until, -FS_BALD_TAGE)) add('fs_bald', 'todo', `Führerschein läuft am ${de(until)} ab`, { dueKey: until });
  }
  if (classesOf(p).length) {
    if (!p.license_checked_at) add('fs_pruefen', 'todo', 'Führerschein noch nie geprüft', { dueKey: 'nie' });
    else {
      const due = addMonths(p.license_checked_at, FS_PRUEF_MONATE);
      if (day >= due) add('fs_pruefen', 'open', `Führerscheinprüfung fällig seit ${de(due)}`, { dueKey: due });
    }
  }

  const wage = currentWage(wages, day);
  const min = minimumWage(day);
  if (wage && min && wage.cents < min) add('mindestlohn', 'open', `Lohn ${euro(wage.cents)} unter Mindestlohn ${euro(min)}`, { dueKey: wage.valid_from });
  else {
    // Steht eine Erhöhung bevor und reicht der Lohn ab dann nicht mehr, schon vorher Bescheid geben.
    const next = MINDESTLOHN.find(([from]) => from > day && from <= addDays(day, LOHN_BALD_TAGE));
    const then = next && currentWage(wages, next[0]);
    if (then && then.cents < next[1]) add('mindestlohn_bald', 'todo', `Ab ${de(next[0])} Mindestlohn ${euro(next[1])}, Lohn bisher ${euro(then.cents)}`, { dueKey: next[0] });
  }

  const fresh = list.filter(d => d.by_self && !d.seen_at).length;
  if (fresh) add('neue_dokumente', 'todo', fresh === 1 ? '1 neue Unterlage' : `${fresh} neue Unterlagen`, { dueKey: 'neu' });

  return hints;
}

module.exports = { MINDESTLOHN, KINDS, minimumWage, currentWage, hintsFor, classesOf, addDays, de, euro };

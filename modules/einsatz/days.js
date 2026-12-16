// Mehrtägige Anfragen je Kalendertag (Europe/Berlin) teilen. Bis 24 Stunden bleibt es ein Stück. Ein Stück ab
// Mitternacht, das spätestens um 6 Uhr endet, gehört zum Vortag (eine Nachtschicht ist kein eigener Tag).
const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const DAY_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });
const OFFSET_FMT = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', timeZoneName: 'longOffset' });

const berlinDay = ms => DAY_FMT.format(new Date(ms));
// Versatz Berlin zu UTC in Minuten zum Zeitpunkt ms (60 im Winter, 120 im Sommer).
function offsetMin(ms) {
  const name = OFFSET_FMT.formatToParts(new Date(ms)).find(p => p.type === 'timeZoneName').value;   // „GMT+02:00“
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}
// Beginn eines Berliner Kalendertags als UTC-Zeitpunkt.
function berlinMidnight(day) {
  const guess = Date.parse(`${day}T00:00:00Z`);
  return guess - offsetMin(guess - 12 * HOUR_MS) * 60000;
}
const iso = ms => new Date(ms).toISOString();

function splitDays(startIso, endIso) {
  const start = Date.parse(startIso), end = Date.parse(endIso);
  if (!(end > start)) return [];
  if (end - start <= DAY_MS) return [{ day: berlinDay(start), start: iso(start), end: iso(end) }];
  const parts = [];
  let from = start;
  while (from < end) {
    const day = berlinDay(from);
    const next = berlinMidnight(berlinDay(berlinMidnight(day) + 36 * HOUR_MS));
    const to = Math.min(next, end);
    parts.push({ day, start: from, end: to });
    from = to;
  }
  // Letztes Stück ab Mitternacht bis höchstens 6 Uhr: zum Vortag.
  const last = parts[parts.length - 1];
  if (parts.length > 1 && last.start === berlinMidnight(last.day) && last.end - last.start <= 6 * HOUR_MS) {
    parts.pop();
    parts[parts.length - 1].end = last.end;
  }
  return parts.map(p => ({ day: p.day, start: iso(p.start), end: iso(p.end) }));
}

module.exports = { splitDays, berlinDay, berlinMidnight };

// Zeiten für Pushes und Texte in deutscher Zeit: „Sa 12.06.“, „16:00“.
const PARTS = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function parts(at) {
  const p = Object.fromEntries(PARTS.formatToParts(new Date(at)).map(x => [x.type, x.value]));
  return { day: `${p.weekday.replace('.', '')} ${p.day}.${p.month}.`, hm: `${p.hour}:${p.minute}` };
}
const dayLabel = at => parts(at).day;
const hm = at => parts(at).hm;
// Ein Tag: „Sa 12.06., 16:00 bis 00:00 Uhr“; über mehrere Tage: „Sa 05.06. 10:00 bis So 06.06. 22:00 Uhr“.
function span(start, end) {
  const a = parts(start), b = parts(end);
  const sameDay = a.day === b.day || Date.parse(end) - Date.parse(start) <= 24 * 3600000;
  return sameDay ? `${a.day}, ${a.hm} bis ${b.hm} Uhr` : `${a.day} ${a.hm} bis ${b.day} ${b.hm} Uhr`;
}
module.exports = { dayLabel, hm, span };

// Nächtlicher Import (Phase 1 der Rentman-Ablösung): fällig zwischen 3:00 und 5:59 Uhr Berliner Zeit, wenn der letzte
// erfolgreiche Lauf nicht schon in dieser Nacht (am selben Berliner Tag ab 3:00 Uhr) begann.
const FORMAT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });

function berlin(date) {
  const p = Object.fromEntries(FORMAT.formatToParts(date).map(x => [x.type, x.value]));
  return { tag: `${p.year}-${p.month}-${p.day}`, stunde: Number(p.hour) };
}

function istFaellig(letzterBeginnIso, jetzt) {
  const n = berlin(jetzt);
  if (n.stunde < 3 || n.stunde >= 6) return false;
  if (!letzterBeginnIso) return true;
  const l = berlin(new Date(letzterBeginnIso));
  return !(l.tag === n.tag && l.stunde >= 3);
}

// Voller Lauf (alles Projektmaterial neu lesen) in der Nacht auf Sonntag, Berliner Zeit (Entwurf Phase 2a, Abschnitt 6).
const WOCHENTAG = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', weekday: 'short' });
const istVollerLauf = jetzt => WOCHENTAG.format(jetzt) === 'Sun';

module.exports = { istFaellig, berlin, istVollerLauf };

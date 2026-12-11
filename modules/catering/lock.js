// Zusätzlicher Passwortschutz für den Catering-Kalkulator, solange er in Entwicklung ist.
// Zugriff hat nur, wer als Admin oder freigegebener Mitarbeiter angemeldet ist (options.mayUse) UND das Kalkulator-Passwort
// eingegeben hat (gilt für die Dauer der Sitzung).
//
// Passwort:
//   - Dasselbe wie für Buchhaltung, Finanzen und Anfragen: Variable BUCHHALTUNG_PASSWORT im Portal-Dienst.
//     Entsperrt wird trotzdem getrennt (eigenes Sitzungsmerkmal cateringUnlocked).
//   - Ohne BUCHHALTUNG_PASSWORT bleibt der Kalkulator zu (kein eingebautes Passwort), beim Start steht eine Warnung im Log.
//   - Variable CATERING_OHNE_PASSWORT=1 schaltet die Abfrage ganz ab (wenn der Kalkulator fertig ist).
const crypto = require('crypto');

const SALT = 'mf-catering-v1';
const MAX_FAILS = 5;
const WINDOW_MS = 15 * 60 * 1000;

const hash = pw => crypto.scryptSync(String(pw), SALT, 32);
const enabled = () => !['1', 'true'].includes(String(process.env.CATERING_OHNE_PASSWORT || '').toLowerCase());

function expected(override) {
  if (override) return Buffer.from(override, 'hex');
  if (process.env.BUCHHALTUNG_PASSWORT) return hash(process.env.BUCHHALTUNG_PASSWORT);
  return null;                                   // kein Passwort eingerichtet: niemand kann entsperren
}

// Vergleich in konstanter Zeit; überlange oder falsche Eingaben werden abgelehnt
function check(password, override) {
  if (typeof password !== 'string' || password.length === 0 || password.length > 200) return false;
  const soll = expected(override);
  return Boolean(soll) && crypto.timingSafeEqual(hash(password), soll);
}

// Begrenzung der Fehlversuche, damit das Passwort nicht durchprobiert werden kann: 5 Fehlversuche, dann 15 Minuten Sperre.
// Gezählt wird je Benutzer und Adresse; key ändert das (der Portal-Login zählt je Adresse).
function createLimiter(key = req => `${req.session.userId}|${req.ip}`) {
  const tries = new Map();
  return {
    blockedMinutes(req) {
      const e = tries.get(key(req));
      return e && e.lockedUntil > Date.now() ? Math.ceil((e.lockedUntil - Date.now()) / 60000) : 0;
    },
    fail(req) {
      const k = key(req), now = Date.now();
      const e = tries.get(k);
      if (!e || e.start + WINDOW_MS < now) { tries.set(k, { count: 1, start: now, lockedUntil: 0 }); return; }
      e.count += 1;
      if (e.count >= MAX_FAILS) e.lockedUntil = now + WINDOW_MS;
    },
    clear(req) { tries.delete(key(req)); },
    // Abgelaufene Einträge entfernen (Fenster vorbei und nicht gesperrt), damit die Liste nicht wächst.
    prune(now = Date.now()) {
      for (const [k, e] of tries) if (e.start + WINDOW_MS < now && e.lockedUntil < now) tries.delete(k);
    },
  };
}

// Hinweis fürs Log beim Start: Ohne BUCHHALTUNG_PASSWORT lässt sich der Kalkulator nicht entsperren.
function startupWarning() {
  if (!enabled() || process.env.BUCHHALTUNG_PASSWORT) return null;
  return 'WARNUNG: BUCHHALTUNG_PASSWORT ist nicht gesetzt. Der Catering-Kalkulator bleibt gesperrt, bis die Variable im Portal-Dienst gesetzt ist.';
}

module.exports = { check, enabled, createLimiter, hash, startupWarning };

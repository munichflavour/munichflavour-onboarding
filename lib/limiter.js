// Begrenzung der Fehlversuche (Portal-Login): 5 Fehlversuche, dann 15 Minuten Sperre.
// Gezählt wird nach key (Standard: je Benutzer und Adresse; der Login zählt je Adresse).
const MAX_FAILS = 5;
const WINDOW_MS = 15 * 60 * 1000;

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

module.exports = { createLimiter };

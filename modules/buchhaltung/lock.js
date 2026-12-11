// Zusätzlicher Passwortschutz für Buchhaltung, Finanzen und Anfragen (wie beim Catering-Kalkulator).
// Die Anfragen prüfen selbst in modules/anfragen/index.js.
// Aktiv, sobald im Portal-Dienst die Variable BUCHHALTUNG_PASSWORT gesetzt ist. Es gibt kein eingebautes Passwort,
// im Repository steht also nichts. Das Entsperren gilt für die Sitzung (nach dem Abmelden wieder gesperrt).
// Ein Entsperren gilt für alle drei Bereiche. Ohne Passwort erreichbar bleiben die Scan-Seite (Admins und Mitarbeiter)
// und der Auslagen-Zähler der Admin-Startseite (proxy.js).
const crypto = require('crypto');
const path = require('path');
const { createLimiter } = require('../catering/lock');

const SALT = 'mf-buchhaltung-v1';
const LOCK_PAGE = path.join(__dirname, 'lock.html');
const hash = pw => crypto.scryptSync(String(pw), SALT, 32);
const enabled = () => Boolean(process.env.BUCHHALTUNG_PASSWORT);
const unlocked = req => !enabled() || Boolean(req.session && req.session.buchhaltungUnlocked === true);

function check(password) {
  if (!enabled() || typeof password !== 'string' || password.length === 0 || password.length > 200) return false;
  return crypto.timingSafeEqual(hash(password), hash(process.env.BUCHHALTUNG_PASSWORT));
}

// Portal-Routen unter /api/buchhaltung (nach Body-Parser und CSRF-Prüfung einbinden), nur für Admins.
function mountLock(app, { requireAdmin }) {
  const limiter = createLimiter();
  app.get('/api/buchhaltung/lock-status', requireAdmin, (req, res) => res.json({ protected: enabled(), unlocked: unlocked(req) }));
  app.post('/api/buchhaltung/unlock', requireAdmin, (req, res) => {
    const wait = limiter.blockedMinutes(req);
    if (wait) return res.status(429).json({ error: `Zu viele Fehlversuche. Bitte in ${wait} Minute(n) erneut versuchen.` });
    if (!check(req.body && req.body.password)) {
      limiter.fail(req);
      return res.status(401).json({ error: 'Falsches Passwort.' });
    }
    limiter.clear(req);
    req.session.buchhaltungUnlocked = true;
    res.json({ ok: true });
  });
  app.post('/api/buchhaltung/lock', requireAdmin, (req, res) => { req.session.buchhaltungUnlocked = false; res.json({ ok: true }); });
}

module.exports = { enabled, unlocked, check, mountLock, LOCK_PAGE };

// Wer was sieht. Entwickler-Admin: ein Admin, dessen Benutzername in PORTAL_ENTWICKLER steht (Komma-Liste, in Railway
// gesetzt, kein Geheimnis). Die Rolle bleibt 'admin', damit alle bestehenden Admin-Prüfungen unverändert gelten.
// Fehlt die Variable, ist niemand Entwickler und die neuen Bereiche bleiben für alle unsichtbar.
const { getMeta } = require('./schema');

// Ohne gültigen Eintrag gilt der Schattenbetrieb: lieber zu vorsichtig als versehentlich live.
const getModus = db => (getMeta(db, 'modus') === 'live' ? 'live' : 'schatten');

// Bei jedem Aufruf neu gelesen, damit Tests und ein geänderter Wert ohne Sonderweg gelten.
const developerNames = () => String(process.env.PORTAL_ENTWICKLER || '').split(',').map(s => s.trim()).filter(Boolean);

function isDeveloper(db, userId) {
  if (!userId) return false;
  const names = developerNames();
  if (!names.length) return false;
  const user = db.prepare('SELECT username, role FROM users WHERE id = ?').get(userId);
  return !!user && user.role === 'admin' && names.includes(user.username);
}

// Zugang zu den neuen Bereichen im Schattenbetrieb. Eine Zeile zu einem gelöschten Konto zählt nicht.
function hasAccess(db, userId) {
  if (!userId) return false;
  if (isDeveloper(db, userId)) return true;
  return !!db.prepare('SELECT 1 FROM bt_access a JOIN users u ON u.id = a.user_id WHERE a.user_id = ?').get(userId);
}

module.exports = { getModus, developerNames, isDeveloper, hasAccess };

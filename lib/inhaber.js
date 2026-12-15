// Inhaber = Admin, dessen Benutzername in PORTAL_ENTWICKLER steht (Komma-Liste, in Railway gesetzt, kein Geheimnis).
// Die Rolle bleibt 'admin'. Der Inhaber sieht immer alle Programme und verwaltet Admin-Konten (server.js).
// Fehlt die Variable, ist niemand Inhaber.

// Bei jedem Aufruf neu gelesen, damit Tests und ein geänderter Wert ohne Sonderweg gelten.
const developerNames = () => String(process.env.PORTAL_ENTWICKLER || '').split(',').map(s => s.trim()).filter(Boolean);

function isDeveloper(db, userId) {
  if (!userId) return false;
  const names = developerNames();
  if (!names.length) return false;
  const user = db.prepare('SELECT username, role FROM users WHERE id = ?').get(userId);
  return !!user && user.role === 'admin' && names.includes(user.username);
}

module.exports = { developerNames, isDeveloper };

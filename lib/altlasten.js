// Einmalige Bereinigung nach dem Entfernen von „Projekte (Test)“ (früher modules/betrieb): löscht alle Tabellen bt_*
// samt ihren Indizes und die Spalte users.is_test. Läuft bei jedem Start, tut aber nur etwas, solange davon noch etwas da ist.
function entferneBetriebAltlasten(db) {
  const tabellen = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'bt\\_%' ESCAPE '\\'").all()
    .map(r => r.name);
  const spalte = db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'is_test');
  if (!tabellen.length && !spalte) return { tabellen: 0, spalte: false };
  db.transaction(() => {
    for (const t of tabellen) db.exec(`DROP TABLE "${t}"`);
    if (spalte) db.exec('ALTER TABLE users DROP COLUMN is_test');
  })();
  return { tabellen: tabellen.length, spalte };
}

module.exports = { entferneBetriebAltlasten };

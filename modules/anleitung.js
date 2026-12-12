// Legt die Mitarbeiter-Anleitung aus dem Repository („Anleitung Mitarbeiter/…pdf“) beim Start im Portal unter
// Dokumente, „Anleitungen“ ab. Neue Fassung (anderer Inhalt): gleiche Datei im Portal ersetzen, Name, Beschreibung und Datum neu,
// ohne Push-Mitteilung (nur das erste Ablegen meldet sich). Hat ein Admin die Anleitung gelöscht, kommt sie erst mit der nächsten Fassung wieder.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DOC_NAME = 'Unique Flavor Anleitung.pdf';
const DESCRIPTION = 'So funktioniert Unique Flavor: Anmelden, App aufs Handy, Belege scannen und alles andere.';
const FOLDER = 'Anleitungen';

function setting(db, key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}
function setSetting(db, key, value) {
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, String(value));
}

async function syncAnleitung({ db, uploadsDir, src, send = async () => {} }) {
  if (!fs.existsSync(src)) return 'keine Datei';
  const data = fs.readFileSync(src);
  const sha = crypto.createHash('sha256').update(data).digest('hex');
  if (setting(db, 'anleitung_sha') === sha) return 'unverändert';

  const stored = `anleitung-${sha.slice(0, 12)}.pdf`;
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.writeFileSync(path.join(uploadsDir, stored), data);

  let folder = db.prepare('SELECT id FROM document_folders WHERE name = ? AND parent_id IS NULL ORDER BY id LIMIT 1').get(FOLDER);
  if (!folder) folder = { id: db.prepare('INSERT INTO document_folders (name, parent_id) VALUES (?, NULL)').run(FOLDER).lastInsertRowid };

  const docId = setting(db, 'anleitung_doc_id');
  const existing = docId ? db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(docId)) : null;
  let result;
  if (existing) {
    db.prepare("UPDATE documents SET stored_name = ?, original_name = ?, description = ?, uploaded_at = datetime('now') WHERE id = ?")
      .run(stored, DOC_NAME, DESCRIPTION, existing.id);
    if (existing.stored_name !== stored) fs.rmSync(path.join(uploadsDir, existing.stored_name), { force: true });
    result = 'aktualisiert';
  } else {
    const id = db.prepare('INSERT INTO documents (folder_id, original_name, stored_name, description) VALUES (?, ?, ?, ?)')
      .run(folder.id, DOC_NAME, stored, DESCRIPTION).lastInsertRowid;
    setSetting(db, 'anleitung_doc_id', id);
    result = 'neu';
  }
  setSetting(db, 'anleitung_sha', sha);
  // Nur beim ersten Ablegen eine Push-Mitteilung. Neue Fassungen kommen still (Markierung „Neu“ im Portal);
  // wichtige Änderungen kündigt der Inhaber selbst an.
  if (result === 'neu') {
    try {
      await send('Neue Anleitung', `„${DOC_NAME}“ liegt unter Dokumente, ${FOLDER}.`);
    } catch (err) {
      console.error('Push zur Anleitung fehlgeschlagen:', err.message);
    }
  }
  return result;
}

module.exports = { syncAnleitung, DOC_NAME };

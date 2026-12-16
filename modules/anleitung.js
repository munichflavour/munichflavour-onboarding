// Legt die Anleitungen aus dem Repository („Anleitung Mitarbeiter/…pdf“, „Anleitung Rentman/…pdf“) beim Start im Portal unter
// Dokumente, „Anleitungen“ ab. Jede Anleitung hat ihren eigenen Stand (Einstellungen <key>_sha und <key>_doc_id). Neue Fassung (anderer Inhalt): gleiche Datei im Portal ersetzen, Name, Beschreibung und Datum neu,
// ohne Push-Mitteilung (nur das erste Ablegen meldet sich). Hat ein Admin die Anleitung gelöscht, kommt sie erst mit der nächsten Fassung wieder.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const FOLDER = 'Anleitungen';
const MITARBEITER = {
  key: 'anleitung',
  name: 'Munich Flavour Anleitung.pdf',
  description: 'So funktioniert die App: Anmelden, App aufs Handy, Belege scannen und alles andere.',
};
// replaces: Beim ersten Ablegen tritt die Anleitung an die Stelle eines schon hochgeladenen Dokuments, dessen Name
// zu einem der Muster passt (SQL LIKE, ohne Groß/Klein). Es bleibt in seinem Ordner, die alte Datei bleibt auf der Platte.
const RENTMAN = {
  key: 'anleitung_rentman',
  name: 'Rentman App Anleitung.pdf',
  description: 'Rentman App: einrichten, Einladungen, Verfügbarkeit, Kalender, Projekte und Stunden.',
  replaces: ['%rentman%anleitung%', '%anleitung%rentman%', '%rentman%einrichtung%', '%einrichtung%rentman%'],
};
const DOC_NAME = MITARBEITER.name;

function setting(db, key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}
function setSetting(db, key, value) {
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, String(value));
}

function oldUpload(db, doc) {
  for (const pattern of doc.replaces || []) {
    const row = db.prepare('SELECT * FROM documents WHERE original_name LIKE ? ORDER BY id LIMIT 1').get(pattern);
    if (row) return row;
  }
  return null;
}

async function syncAnleitung({ db, uploadsDir, src, send = async () => {}, doc = MITARBEITER }) {
  const { key, name: DOC_NAME, description: DESCRIPTION } = doc;
  if (!fs.existsSync(src)) return 'keine Datei';
  const data = fs.readFileSync(src);
  const sha = crypto.createHash('sha256').update(data).digest('hex');
  if (setting(db, `${key}_sha`) === sha) return 'unverändert';

  const stored = `${key}-${sha.slice(0, 12)}.pdf`;
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.writeFileSync(path.join(uploadsDir, stored), data);

  let folder = db.prepare('SELECT id FROM document_folders WHERE name = ? AND parent_id IS NULL ORDER BY id LIMIT 1').get(FOLDER);
  if (!folder) folder = { id: db.prepare('INSERT INTO document_folders (name, parent_id) VALUES (?, NULL)').run(FOLDER).lastInsertRowid };

  const docId = setting(db, `${key}_doc_id`);
  const existing = docId ? db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(docId)) : null;
  const old = existing ? null : oldUpload(db, doc);
  let result;
  if (old) {
    db.prepare("UPDATE documents SET stored_name = ?, original_name = ?, description = ?, uploaded_at = datetime('now') WHERE id = ?")
      .run(stored, DOC_NAME, DESCRIPTION, old.id);
    setSetting(db, `${key}_doc_id`, old.id);
    result = 'ersetzt';
  } else if (existing) {
    db.prepare("UPDATE documents SET stored_name = ?, original_name = ?, description = ?, uploaded_at = datetime('now') WHERE id = ?")
      .run(stored, DOC_NAME, DESCRIPTION, existing.id);
    if (existing.stored_name !== stored) fs.rmSync(path.join(uploadsDir, existing.stored_name), { force: true });
    result = 'aktualisiert';
  } else {
    const id = db.prepare('INSERT INTO documents (folder_id, original_name, stored_name, description) VALUES (?, ?, ?, ?)')
      .run(folder.id, DOC_NAME, stored, DESCRIPTION).lastInsertRowid;
    setSetting(db, `${key}_doc_id`, id);
    result = 'neu';
  }
  setSetting(db, `${key}_sha`, sha);
  // Nur beim ersten Ablegen eine Push-Mitteilung. Neue Fassungen und ersetzte Dokumente kommen still (Markierung „Neu“
  // im Portal); wichtige Änderungen kündigt der Inhaber selbst an.
  if (result === 'neu') {
    try {
      await send('Neue Anleitung', `„${DOC_NAME}“ liegt unter Dokumente, ${FOLDER}.`);
    } catch (err) {
      console.error('Push zur Anleitung fehlgeschlagen:', err.message);
    }
  }
  return result;
}

module.exports = { syncAnleitung, DOC_NAME, MITARBEITER, RENTMAN };

// Die Mitarbeiter-Anleitung aus dem Repository liegt automatisch im Portal unter „Anleitungen“.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');
const { syncAnleitung, DOC_NAME } = require('../modules/anleitung');

function setup({ folders = ['Anleitungen'] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anl-'));
  const uploadsDir = path.join(dir, 'uploads'); fs.mkdirSync(uploadsDir);
  const src = path.join(dir, 'quelle.pdf');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE document_folders (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, parent_id INTEGER);
    CREATE TABLE documents (id INTEGER PRIMARY KEY AUTOINCREMENT, folder_id INTEGER, original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL, description TEXT, uploaded_at TEXT DEFAULT (datetime('now')));`);
  for (const f of folders) db.prepare('INSERT INTO document_folders (name) VALUES (?)').run(f);
  const sent = [];
  const run = () => syncAnleitung({ db, uploadsDir, src, send: async (t, b) => sent.push([t, b]) });
  const docs = () => db.prepare('SELECT * FROM documents').all();
  return { db, uploadsDir, src, sent, run, docs };
}

test('Erster Start legt die Anleitung unter Anleitungen ab und meldet sie', async () => {
  const s = setup({ folders: ['Rezepte', 'Anleitungen'] });
  fs.writeFileSync(s.src, '%PDF-1.4 eins');
  assert.equal(await s.run(), 'neu');
  const [d] = s.docs();
  assert.equal(d.original_name, DOC_NAME);
  assert.equal(d.folder_id, s.db.prepare("SELECT id FROM document_folders WHERE name = 'Anleitungen'").get().id);
  assert.equal(fs.readFileSync(path.join(s.uploadsDir, d.stored_name), 'utf8'), '%PDF-1.4 eins');
  assert.equal(s.sent.length, 1);
  assert.match(s.sent[0][0], /Anleitung/);
});

test('Gleiche Datei: nichts passiert. Geänderte Datei: ersetzt, alte Datei weg, keine Meldung', async () => {
  const s = setup();
  fs.writeFileSync(s.src, '%PDF-1.4 eins');
  await s.run();
  const first = s.docs()[0];
  assert.equal(await s.run(), 'unverändert');
  assert.equal(s.sent.length, 1);
  fs.writeFileSync(s.src, '%PDF-1.4 zwei');
  s.db.prepare("UPDATE documents SET uploaded_at = '2020-01-01 00:00:00'").run();
  assert.equal(await s.run(), 'aktualisiert');
  const docs = s.docs();
  assert.equal(docs.length, 1);
  assert.equal(docs[0].id, first.id);
  assert.notEqual(docs[0].stored_name, first.stored_name);
  assert.ok(!fs.existsSync(path.join(s.uploadsDir, first.stored_name)));
  assert.equal(fs.readFileSync(path.join(s.uploadsDir, docs[0].stored_name), 'utf8'), '%PDF-1.4 zwei');
  assert.notEqual(docs[0].uploaded_at, '2020-01-01 00:00:00');
  assert.equal(s.sent.length, 1, 'neue Fassung ohne Push-Mitteilung');
});

test('Ordner Anleitungen fehlt: wird angelegt. Vom Admin gelöscht: kommt erst mit einer neuen Fassung wieder', async () => {
  const s = setup({ folders: [] });
  fs.writeFileSync(s.src, '%PDF-1.4 eins');
  await s.run();
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM document_folders WHERE name = 'Anleitungen'").get().n, 1);
  s.db.prepare('DELETE FROM documents').run();
  assert.equal(await s.run(), 'unverändert');
  assert.equal(s.docs().length, 0);
  fs.writeFileSync(s.src, '%PDF-1.4 zwei');
  assert.equal(await s.run(), 'neu');
  assert.equal(s.docs().length, 1);
});

test('Ohne Quelldatei passiert nichts', async () => {
  const s = setup();
  assert.equal(await s.run(), 'keine Datei');
  assert.equal(s.docs().length, 0);
});

test('Neue Fassung übernimmt auch den aktuellen Namen und die Beschreibung (z. B. nach Umbenennen der App)', async () => {
  const s = setup();
  fs.writeFileSync(s.src, '%PDF-1.4 eins');
  await s.run();
  s.db.prepare("UPDATE documents SET original_name = 'Alter Name.pdf', description = 'alt'").run();
  fs.writeFileSync(s.src, '%PDF-1.4 zwei');
  assert.equal(await s.run(), 'aktualisiert');
  const [d] = s.docs();
  assert.equal(d.original_name, DOC_NAME);
  assert.match(d.description, /So funktioniert die App/);
  assert.equal(DOC_NAME, 'Munich Flavour Anleitung.pdf');
});

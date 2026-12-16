// Die Rentman-Anleitung aus dem Repository liegt automatisch im Portal und ersetzt beim ersten Mal die alte Rentman-Anleitung.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');
const { syncAnleitung, RENTMAN, MITARBEITER } = require('../modules/anleitung');

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anl-r-'));
  const uploadsDir = path.join(dir, 'uploads'); fs.mkdirSync(uploadsDir);
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE document_folders (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, parent_id INTEGER);
    CREATE TABLE documents (id INTEGER PRIMARY KEY AUTOINCREMENT, folder_id INTEGER, original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL, description TEXT, uploaded_at TEXT DEFAULT (datetime('now')));`);
  const sent = [];
  const file = (name, inhalt) => { const p = path.join(dir, name); fs.writeFileSync(p, inhalt); return p; };
  const run = (src, doc) => syncAnleitung({ db, uploadsDir, src, doc, send: async (t, b) => sent.push([t, b]) });
  const docs = () => db.prepare('SELECT * FROM documents ORDER BY id').all();
  return { db, uploadsDir, file, run, docs, sent };
}

test('Rentman-Anleitung und Mitarbeiter-Anleitung liegen nebeneinander, jede mit eigenem Stand', async () => {
  const s = setup();
  const m = s.file('m.pdf', '%PDF m1'); const r = s.file('r.pdf', '%PDF r1');
  assert.equal(await s.run(m), 'neu');
  assert.equal(await s.run(r, RENTMAN), 'neu');
  assert.deepEqual(s.docs().map((d) => d.original_name), [MITARBEITER.name, RENTMAN.name]);
  assert.equal(RENTMAN.name, 'Rentman App Anleitung.pdf');
  assert.equal(await s.run(m), 'unverändert');
  assert.equal(await s.run(r, RENTMAN), 'unverändert');
  fs.writeFileSync(r, '%PDF r2');
  assert.equal(await s.run(r, RENTMAN), 'aktualisiert');
  assert.equal(await s.run(m), 'unverändert');
  assert.equal(s.docs().length, 2);
  assert.equal(fs.readFileSync(path.join(s.uploadsDir, s.docs()[1].stored_name), 'utf8'), '%PDF r2');
});

test('Erstes Ablegen ersetzt die alte Rentman-Anleitung an ihrem Platz, ohne Push', async () => {
  const s = setup();
  const ordner = s.db.prepare("INSERT INTO document_folders (name) VALUES ('Rentman')").run().lastInsertRowid;
  s.db.prepare("INSERT INTO documents (folder_id, original_name, stored_name, uploaded_at) VALUES (?, 'Rezept Gin Basil Smash.pdf', 'x1.pdf', '2020-01-01')").run(ordner);
  s.db.prepare("INSERT INTO documents (folder_id, original_name, stored_name, uploaded_at) VALUES (?, 'Kurzanleitung RENTMAN APP.pdf', 'alt.pdf', '2020-01-01')").run(ordner);
  fs.writeFileSync(path.join(s.uploadsDir, 'alt.pdf'), 'alt');
  const r = s.file('r.pdf', '%PDF r1');
  assert.equal(await s.run(r, RENTMAN), 'ersetzt');
  const d = s.docs();
  assert.equal(d.length, 2, 'kein zweites Dokument');
  assert.equal(d[1].original_name, RENTMAN.name);
  assert.equal(d[1].folder_id, ordner, 'bleibt im bisherigen Ordner');
  assert.notEqual(d[1].uploaded_at, '2020-01-01', 'gilt als neu');
  assert.equal(fs.readFileSync(path.join(s.uploadsDir, d[1].stored_name), 'utf8'), '%PDF r1');
  assert.equal(d[0].original_name, 'Rezept Gin Basil Smash.pdf', 'andere Dokumente bleiben');
  assert.equal(s.sent.length, 0);
  fs.writeFileSync(r, '%PDF r2');
  assert.equal(await s.run(r, RENTMAN), 'aktualisiert');
  assert.equal(s.docs().length, 2);
});

test('Ohne alte Rentman-Anleitung: neu unter Anleitungen, mit einmaliger Push-Mitteilung', async () => {
  const s = setup();
  s.db.prepare("INSERT INTO documents (folder_id, original_name, stored_name) VALUES (NULL, 'Rentman Packliste.pdf', 'p.pdf')").run();
  const r = s.file('r.pdf', '%PDF r1');
  assert.equal(await s.run(r, RENTMAN), 'neu');
  const d = s.docs();
  assert.equal(d.length, 2, 'Packliste ist keine Anleitung und bleibt');
  assert.equal(d[1].folder_id, s.db.prepare("SELECT id FROM document_folders WHERE name = 'Anleitungen'").get().id);
  assert.equal(s.sent.length, 1);
  assert.match(s.sent[0][1], /Rentman App Anleitung/);
});

test('Die Mitarbeiter-Anleitung ersetzt nie ein Rentman-Dokument', async () => {
  const s = setup();
  s.db.prepare("INSERT INTO documents (folder_id, original_name, stored_name) VALUES (NULL, 'Einrichtung RENTMAN APP.pdf', 'e.pdf')").run();
  const m = s.file('m.pdf', '%PDF m1');
  assert.equal(await s.run(m), 'neu');
  assert.equal(s.docs().length, 2);
});

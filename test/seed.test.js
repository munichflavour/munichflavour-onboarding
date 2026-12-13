const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const Database = require('better-sqlite3');

const SEED = path.join(__dirname, '..', 'seed.js');

function runSeed(dir) {
  execFileSync(process.execPath, [SEED], { env: { ...process.env, PORTAL_DATA_DIR: dir }, stdio: 'pipe' });
}

test('seed.js legt Willkommen und Ordner nur einmal an, auch nach dem Löschen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-seed-'));
  try {
    runSeed(dir);
    const file = path.join(dir, 'onboarding.db');
    assert.ok(fs.existsSync(file), 'seed.js schreibt in PORTAL_DATA_DIR');
    let db = new Database(file);
    assert.strictEqual(db.prepare('SELECT COUNT(*) c FROM announcements').get().c, 1);
    assert.ok(db.prepare('SELECT COUNT(*) c FROM document_folders').get().c > 0);
    // Admin löscht die Ankündigung und alle Ordner
    db.prepare('DELETE FROM announcements').run();
    db.prepare('DELETE FROM document_folders').run();
    db.close();

    runSeed(dir);
    db = new Database(file);
    assert.strictEqual(db.prepare('SELECT COUNT(*) c FROM announcements').get().c, 0, 'gelöschte Ankündigung kommt nicht wieder');
    assert.strictEqual(db.prepare('SELECT COUNT(*) c FROM document_folders').get().c, 0, 'gelöschte Ordner kommen nicht wieder');
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('seed.js legt in einer bestehenden Datenbank ohne Merker nichts nach', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-seed-'));
  try {
    runSeed(dir);
    const file = path.join(dir, 'onboarding.db');
    let db = new Database(file);
    // Stand wie im Betrieb vor diesem Merker: Daten vorhanden, Ankündigung gelöscht
    db.prepare("DELETE FROM settings WHERE key = 'initial_content_seeded'").run();
    db.prepare('DELETE FROM announcements').run();
    db.close();

    runSeed(dir);
    db = new Database(file);
    assert.strictEqual(db.prepare('SELECT COUNT(*) c FROM announcements').get().c, 0);
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('seed.js legt admin nicht wieder an, wenn es schon ein anderes Admin-Konto gibt', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-seed-'));
  try {
    runSeed(dir);
    const file = path.join(dir, 'onboarding.db');
    let db = new Database(file);
    assert.strictEqual(db.prepare("SELECT role FROM users WHERE username = 'admin'").get().role, 'admin', 'leere Datenbank bekommt admin');
    // Umstellung: eigenes Admin-Konto angelegt, das gemeinsame admin gelöscht
    db.prepare("INSERT INTO users (username, password_hash, full_name, role) VALUES ('anna.buero', 'x', 'Anna Büro', 'admin')").run();
    db.prepare("DELETE FROM users WHERE username = 'admin'").run();
    db.close();

    runSeed(dir);
    db = new Database(file);
    assert.strictEqual(db.prepare("SELECT COUNT(*) c FROM users WHERE username = 'admin'").get().c, 0, 'admin mit bekanntem Passwort kommt nicht zurück');
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

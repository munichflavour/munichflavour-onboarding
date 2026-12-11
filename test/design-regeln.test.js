// Q17: Regeln aus CLAUDE.md, die sich am Quelltext prüfen lassen: keine festen Farbwerte in den Seiten
// (nur Variablen aus style.css), keine Emojis in Oberfläche und Push-Titeln, keine Halbgeviertstriche als Gedankenstrich.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{23E9}-\u{23FA}]/u;

test('Seiten nutzen Farbvariablen statt fester Farbwerte', () => {
  for (const f of ['public/admin.html', 'public/employee.html', 'public/view.html']) {
    const lines = read(f).split('\n').filter(l => !/name="theme-color"/.test(l));
    const hits = lines.map((l, i) => [i + 1, l]).filter(([, l]) => /#[0-9a-f]{3,8}\b|rgba?\(/i.test(l));
    assert.deepEqual(hits, [], f);
  }
});

test('keine Emojis in Seiten und Push-Titeln', () => {
  for (const f of ['public/admin.html', 'public/employee.html', 'public/view.html', 'server.js', 'modules/anleitung.js']) {
    const hits = read(f).split('\n').map((l, i) => [i + 1, l.trim()]).filter(([, l]) => EMOJI.test(l));
    assert.deepEqual(hits, [], f);
  }
});

test('Oberflächentexte ohne Halbgeviertstrich als Gedankenstrich', () => {
  assert.doesNotMatch(read('public/admin.html'), /Offline –/);
  assert.doesNotMatch(read('tools/cocktailkarte/ui/index.html'), /gefunden –/);
});

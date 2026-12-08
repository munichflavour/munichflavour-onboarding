// Am Handy dürfen lange Wörter oder Links in Ankündigungen nicht über den Bildschirmrand laufen.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const rule = (html, selector) => {
  const m = html.match(new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`));
  return m ? m[1] : '';
};

test('Ankündigungen umbrechen lange Wörter und Links statt über den Rand zu laufen', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'employee.html'), 'utf8');
  for (const sel of ['.ann-body', '.ann-title']) assert.match(rule(html, sel), /overflow-wrap:\s*anywhere/, sel);
});

test('Admin am Handy: lange Bezeichnungen in Codes und Ankündigungen brechen um statt unter die Knöpfe zu laufen', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'style.css'), 'utf8');
  assert.match(rule(css, '.announcement-admin-content'), /overflow-wrap:\s*anywhere/);
});

test('Admin-Leiste unten: Beschriftungen bekommen so viel Platz wie sie brauchen und kürzen sich notfalls', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'admin.html'), 'utf8');
  // Jede Beschriftung steckt in .tab-label, sonst greift das Kürzen nicht.
  const labels = [...html.matchAll(/<button class="tab-btn[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0]);
  assert.equal(labels.length, 5);
  for (const b of labels) assert.match(b, /<span class="tab-label">[^<]+<\/span><\/button>$/, b.slice(0, 80));
  // Spalten richten sich nach dem Text (Ankündigungen ist länger als Start), nicht fünf gleiche Fünftel.
  assert.doesNotMatch(rule(html, '.tabs'), /repeat\(5,/);
});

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

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Jeder Link aus einem Programm ins Portal (/zurueck) heißt eindeutig "Zum Portal", nicht nur "Zurück".
const SEITEN = [
  'modules/catering/web/index.html',
  'modules/catering/lock.html',
  'modules/buchhaltung/lock.html',
  'modules/anfragen/web/index.html',
  'tools/cocktailkarte/ui/index.html',
];

test('Links nach /zurueck heißen "Zum Portal"', () => {
  for (const datei of SEITEN) {
    const html = fs.readFileSync(path.join(__dirname, '..', datei), 'utf8');
    const links = html.match(/<a [^>]*href="\/zurueck"[^>]*>[\s\S]*?<\/a>/g) || [];
    assert.ok(links.length > 0, `${datei}: kein Link nach /zurueck`);
    for (const a of links) {
      const text = a.replace(/<[^>]+>/g, '').replace(/&larr;|←/g, '').trim();
      assert.equal(text, 'Zum Portal', `${datei}: ${a}`);
      assert.doesNotMatch(a, /Zurück|Zur&uuml;ck/, `${datei}: ${a}`);
    }
  }
});

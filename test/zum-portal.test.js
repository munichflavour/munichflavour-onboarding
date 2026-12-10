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

// Kopfzeile in allen Programmen: Schalter "Darstellung" und "Zum Portal" als gleicher Knopf ganz rechts.
test('Programme laden den Schalter "Darstellung" und haben den einheitlichen Knopf "Zum Portal"', () => {
  for (const datei of [...SEITEN, 'public/view.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', datei), 'utf8');
    assert.match(html, /\/js\/theme-menu\.js/, `${datei}: kein Schalter Darstellung`);
  }
  for (const datei of SEITEN) {
    const html = fs.readFileSync(path.join(__dirname, '..', datei), 'utf8');
    const kopf = html.match(/<header[^>]*>([\s\S]*?)<\/header>/)[1].trim();
    assert.match(kopf, /<a href="\/zurueck" class="[^"]*\bportal-back\b[^"]*"[\s\S]*<\/a>$/, `${datei}: Zum Portal nicht zuletzt in der Kopfzeile`);
  }
});

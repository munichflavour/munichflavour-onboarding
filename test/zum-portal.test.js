const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Rücksprung oben rechts heißt überall gleich: Pfeil und „Start“ (zur eigenen Startseite), nicht „Zum Portal“ oder „Zurück“.
const SEITEN = [
  'modules/catering/web/index.html',
  'modules/anfragen/web/index.html',
  'tools/cocktailkarte/ui/index.html',
  'public/personal.html',
];
const text = a => a.replace(/<[^>]+>/g, '').replace(/&larr;|←|‹/g, '').trim();

test('Links nach /zurueck heißen „Start“', () => {
  for (const datei of SEITEN) {
    const html = fs.readFileSync(path.join(__dirname, '..', datei), 'utf8');
    const links = html.match(/<a [^>]*href="\/zurueck"[^>]*>[\s\S]*?<\/a>/g) || [];
    assert.ok(links.length > 0, `${datei}: kein Link nach /zurueck`);
    for (const a of links) {
      assert.equal(text(a), 'Start', `${datei}: ${a}`);
      assert.match(a, /aria-label="Zur Startseite"/, `${datei}: ${a}`);
    }
  }
});

test('Kopfzeilen ohne „Zum Portal“ und ohne „Zurück“ oben rechts', () => {
  const dateien = [...SEITEN, 'public/eventabschluss.html', 'public/unterlagen.html', 'public/admin.html'];
  for (const datei of dateien) {
    const html = fs.readFileSync(path.join(__dirname, '..', datei), 'utf8');
    assert.doesNotMatch(html, /Zum Portal/, datei);
    const kopf = html.match(/<header[^>]*>([\s\S]*?)<\/header>/)[1];
    for (const a of kopf.match(/<a [^>]*portal-back[^>]*>[\s\S]*?<\/a>/g) || []) assert.equal(text(a), 'Start', `${datei}: ${a}`);
  }
  // Admin-Unterseiten: kein eigener „‹ Start“ mehr im Inhalt, der Knopf sitzt in der Kopfzeile.
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'public/admin.html'), 'utf8'), /class="back-home"/);
});

// Kopfzeile in allen Programmen: Schalter „Darstellung“ und „Start“ als gleicher Knopf ganz rechts.
test('Programme laden den Schalter „Darstellung“ und haben den einheitlichen Knopf „Start“ zuletzt', () => {
  for (const datei of [...SEITEN, 'public/view.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', datei), 'utf8');
    if (datei !== 'public/personal.html') assert.match(html, /\/js\/theme-menu\.js/, `${datei}: kein Schalter Darstellung`);
  }
  for (const datei of SEITEN) {
    const html = fs.readFileSync(path.join(__dirname, '..', datei), 'utf8');
    const kopf = html.match(/<header[^>]*>([\s\S]*?)<\/header>/)[1].trim();
    assert.match(kopf, /<a href="\/zurueck" class="[^"]*\bportal-back\b[^"]*"[\s\S]*<\/a>$/, `${datei}: Start nicht zuletzt in der Kopfzeile`);
  }
});

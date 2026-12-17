'use strict';
// Vorschaubild für den Einladungslink: WhatsApp und andere Messenger lesen og:image aus /passwort.html.
// Die Bildadresse muss absolut sein und zum aufgerufenen Host passen.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P;
before(async () => { P = await startPortal(); });
after(async () => { if (P) await P.close(); });

test('passwort.html trägt Vorschaubild, Titel und Beschreibung für Messenger', async () => {
  const res = await fetch(P.base + '/passwort.html');
  assert.equal(res.status, 200);
  const html = await res.text();
  const img = html.match(/<meta property="og:image" content="([^"]+)">/);
  assert.ok(img, 'og:image fehlt');
  assert.equal(img[1], P.base + '/assets/einladung-vorschau.jpg');
  assert.match(html, /<meta property="og:title" content="Dein Zugang zu Munich Flavour">/);
  assert.match(html, /<meta property="og:description" content="[^"]+">/);
  assert.match(html, /<meta property="og:image:width" content="1200">/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  assert.doesNotMatch(html, /__ORIGIN__/);
});

test('Vorschaubild ist abrufbar', async () => {
  const res = await fetch(P.base + '/assets/einladung-vorschau.jpg');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /image\/jpeg/);
});

test('Bildadresse ist auch mit Proxy-Kopfzeilen absolut', async () => {
  const res = await fetch(P.base + '/passwort.html', { headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'beispiel.test' } });
  const html = await res.text();
  const img = html.match(/<meta property="og:image" content="([^"]+)">/);
  assert.ok(img);
  assert.match(img[1], /^https?:\/\/[^/]+\/assets\/einladung-vorschau\.jpg$/);
});

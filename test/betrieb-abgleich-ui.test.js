'use strict';
// Rentman-Ablösung, Phase 1 im Browser: Import starten, Abgleich ansehen, Testprotokoll abhaken (Handy und Desktop).
process.env.PORTAL_ENTWICKLER = 'entwickler';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');
const { createFakeRentman, lagerDaten, kontakteDaten, projekteDaten } = require('./betrieb-fake-rentman');

let portal, browser, rentmanBefore;
const cookies = {};
before(async () => {
  portal = await startPortal();
  portal.addUser('entwickler', 'passwort-dev-1', 'admin', 'Entwickler Konto');
  portal.addUser('buero', 'passwort-buero-1', 'admin', 'Buero Konto');
  for (const [key, user, pw] of [['dev', 'entwickler', 'passwort-dev-1'], ['buero', 'buero', 'passwort-buero-1']]) {
    const c = portal.client();
    assert.equal((await c.login(user, pw)).status, 200);
    cookies[key] = c.cookie;
  }
  rentmanBefore = process.env.RENTMAN_API;
  process.env.RENTMAN_API = 'geheim-token-ui';
  portal.app.locals.betriebRentmanGet = createFakeRentman({ ...lagerDaten(), ...kontakteDaten(), ...projekteDaten() }).get;
  portal.app.locals.betriebImportPause = 0;
  browser = await chromium.launch();
});
after(async () => {
  if (rentmanBefore === undefined) delete process.env.RENTMAN_API; else process.env.RENTMAN_API = rentmanBefore;
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function open(who, url, width) {
  const [name, ...rest] = cookies[who].split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const res = await page.goto(portal.base + url);
  return { context, page, errors, res };
}

for (const [i, width] of [390, 1280].entries()) {
  test(`Import und Abgleich bei ${width} px`, async () => {
    const { context, page, errors } = await open('dev', '/betrieb/abgleich.html', width);
    try {
      await page.waitForSelector('#importBtn:not([disabled])');
      await page.click('#importBtn');
      const kontakteZeile = page.locator('#abgleichList [data-liste="kontakte"]');
      await kontakteZeile.waitFor();
      assert.match(await kontakteZeile.textContent(), /erklärt/);
      assert.equal(await page.locator('#abgleichList [data-liste]').count(), 9);
      assert.match(await page.locator('#abgleichList [data-liste="projekte"]').textContent(), /älter als 3 Jahre/);
      assert.match(await page.locator('#materialZeile').textContent(), /Materialpositionen: 7/);
      assert.match(await page.locator('#hinweiseZeile').textContent(), /Hinweise gefüllt: 1 von 5/);
      const vier = page.locator('#auffaelligList .bt-auffaellig', { hasText: 'Projekt 4' });
      assert.match(await vier.textContent(), /mehrere Unterprojekte/);
      assert.equal(await vier.locator('a[href*="projekt.html?id="]').count(), 1);
      assert.match(await page.locator('#auffaelligList .bt-auffaellig', { hasText: 'Projekt 5' }).textContent(), /Kunde fehlt/);
      assert.equal(await page.locator('#abgleichList .st-open').count(), 0);
      assert.match(await page.locator('#laeufe').textContent(), /Erfolgreich/);

      const key = i === 0 ? 'zweiter_lauf' : 'anzahlen';
      const box = page.locator(`#protokollList input[data-key="${key}"]`);
      await box.check();
      await page.locator(`#protokollList [data-punkt="${key}"] .bt-datum`).filter({ hasText: /\d{2}\.\d{2}\.\d{4}/ }).waitFor();
      await page.reload();
      await page.locator(`#protokollList input[data-key="${key}"]:checked`).waitFor();
      assert.match(await page.locator(`#protokollList [data-punkt="${key}"]`).innerText(), /\d{2}\.\d{2}\.\d{4}/);

      // Testprotokoll 2a ist ein eigenes Protokoll
      const box2 = page.locator('#protokoll2aList input[data-key="stichprobe"]');
      await box2.check();
      await page.locator('#protokoll2aList [data-punkt="stichprobe"] .bt-datum').filter({ hasText: /\d{2}\.\d{2}\.\d{4}/ }).waitFor();
      await page.reload();
      await page.locator('#protokoll2aList input[data-key="stichprobe"]:checked').waitFor();
      assert.equal(await page.locator('#protokollList input[data-key="stichprobe"]').count(), 0);

      await page.click('#stichBtn');
      await page.locator('#stichList', { hasText: 'ohne Unterschied' }).first().waitFor();
      assert.match(await page.locator('#stichList').textContent(), /Projekte/);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(overflow, false, 'Seite ist breiter als der Bildschirm');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}

test('Büro-Admin bekommt für die Abgleich-Seite 404', async () => {
  const { context, res } = await open('buero', '/betrieb/abgleich.html', 1280);
  try { assert.equal(res.status(), 404); } finally { await context.close(); }
});

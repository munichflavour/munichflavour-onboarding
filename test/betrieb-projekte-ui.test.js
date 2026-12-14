'use strict';
// Rentman-Ablösung, Phase 2a im Browser: Projektliste und Projekt mit Zeitplan und Material (Handy und Desktop),
// 404 für das Büro. Nur erfundene Daten.
process.env.PORTAL_ENTWICKLER = 'entwickler';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');
const { createFakeRentman, lagerDaten, kontakteDaten, projekteDaten } = require('./betrieb-fake-rentman');
const { runImport } = require('../modules/betrieb/import/run');
const { lager } = require('../modules/betrieb/import/lager');
const { kontakte } = require('../modules/betrieb/import/kontakte');
const { projekte } = require('../modules/betrieb/import/projekte');

const JETZT = new Date('2026-12-13T12:00:00Z');
let portal, browser;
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
  const fake = createFakeRentman({ ...lagerDaten(), ...kontakteDaten(), ...projekteDaten() });
  const lauf = await runImport({ db: portal.db, get: fake.get, teile: [lager, kontakte, projekte], pause: 0, jetzt: () => JETZT });
  assert.equal(lauf.ergebnis, 'ok');
  portal.app.locals.betriebJetzt = JETZT;
  browser = await chromium.launch();
});
after(async () => {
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

test('Projektliste und Detail am Handy und am Desktop', async () => {
  for (const width of [390, 1280]) {
    const { page, errors, context } = await open('dev', '/betrieb/projekte.html?filter=alle', width);
    try {
      await page.waitForSelector('#projektList .list-row');
      await page.click('#projektList a[href*="projekt.html"]:has-text("Sommerfest")');
      await page.waitForSelector('#zeitplan');
      assert.match(await page.textContent('#zeitplan'), /Aufbau/);
      await page.click('.bt-set-toggle');
      await page.waitForSelector('.bt-set-kinder:not(.hidden)');
      assert.equal(await page.locator('#editBtn').count(), 0); // importiert: keine Bearbeiten-Knöpfe
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(overflow, false, `Seite ist bei ${width} px breiter als der Bildschirm`);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('Filter und Suche in der Projektliste', async () => {
  const { page, errors, context } = await open('dev', '/betrieb/projekte.html', 1280);
  try {
    await page.waitForSelector('#projektList .list-row');
    assert.equal(await page.locator('#projektList .list-row').count(), 1); // kommend: nur 1006
    await page.click('[data-filter="vergangen"]');
    await page.waitForFunction(() => document.querySelectorAll('#projektList .list-row').length === 4);
    await page.fill('#q', 'seeblick');
    await page.waitForFunction(() => document.querySelectorAll('#projektList .list-row').length === 1);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('Büro bekommt 404 auf den Seiten', async () => {
  for (const url of ['/betrieb/projekte.html', '/betrieb/projekt.html?id=1']) {
    const { context, res } = await open('buero', url, 1280);
    try { assert.equal(res.status(), 404, url); } finally { await context.close(); }
  }
});

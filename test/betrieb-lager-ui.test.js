'use strict';
// Rentman-Ablösung, Phase 1 im Browser: Lagerseite für den Entwickler-Admin (Handy und Desktop), 404 für das Büro.
process.env.PORTAL_ENTWICKLER = 'entwickler';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');
const { createFakeRentman, lagerDaten } = require('./betrieb-fake-rentman');
const { runImport } = require('../modules/betrieb/import/run');
const { lager } = require('../modules/betrieb/import/lager');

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
  assert.equal((await runImport({ db: portal.db, get: createFakeRentman(lagerDaten()).get, teile: [lager], pause: 0 })).ergebnis, 'ok');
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

for (const width of [390, 1280]) {
  test(`Lager bei ${width} px: Gruppen, Artikel, Set, Testartikel`, async () => {
    const { context, page, errors } = await open('dev', '/betrieb/lager.html', width);
    try {
      await page.waitForSelector('[data-artikel]');
      assert.ok(await page.locator('#ordnerList').getByText('Mobile Bars').isVisible());
      // Fünf Artikel aus Rentman (Testartikel eines früheren Durchgangs kommen dazu)
      assert.equal(await page.locator('#artikelList [data-artikel]:not(:has(.bt-tag:text-is("Test")))').count(), 5);
      await page.locator('#artikelList').getByText('Cocktailbar 4 Stunden').click();
      await page.waitForSelector('#detail:not(.hidden)');
      assert.ok(await page.locator('#detailBody').getByText('Barkeeper').isVisible());
      await page.locator('#detail [data-close]').last().click();
      await page.fill('#q', 'glüh');
      await page.waitForFunction(() => document.querySelectorAll('#artikelList [data-artikel]').length === 1);
      await page.fill('#q', '');
      await page.click('#neuBtn');
      await page.fill('#fName', `Testartikel Probe ${width}`);
      await page.fill('#fPreis', '4,50');
      await page.click('#formEl button[type=submit]');
      await page.waitForSelector('#detail:not(.hidden)');
      assert.match(await page.locator('#detailBody').innerText(), /4,50/);
      await page.locator('#detail [data-close]').last().click();
      const row = page.locator('#artikelList [data-artikel]', { hasText: `Testartikel Probe ${width}` });
      await row.waitFor();
      assert.ok(await row.locator('.bt-tag', { hasText: 'Test' }).isVisible());
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(overflow, false, 'Seite ist breiter als der Bildschirm');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}

test('Gruppe auf Leistung stellen ändert die Art in der Liste', async () => {
  const { context, page, errors } = await open('dev', '/betrieb/lager.html', 1280);
  try {
    await page.waitForSelector('[data-artikel]');
    const item = page.locator('.bt-tree-item', { hasText: 'Personal' });
    await item.locator('select').selectOption('leistung');
    await page.locator('#artikelList [data-artikel]', { hasText: 'Barkeeper' }).filter({ hasText: 'Leistung' }).waitFor();
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('Büro-Admin bekommt für die Lagerseite 404', async () => {
  const { context, res } = await open('buero', '/betrieb/lager.html', 1280);
  try { assert.equal(res.status(), 404); } finally { await context.close(); }
});

test('Anzahl im Lager eintragen', async () => {
  const { context, page, errors } = await open('dev', '/betrieb/lager.html', 390);
  try {
    await page.waitForSelector('[data-artikel]');
    assert.equal(await page.locator('#ohneAnzahlList').count(), 1);
    await page.locator('#artikelList').getByText('Barmodul Eiche').click();
    await page.waitForSelector('#detail:not(.hidden) #anzahlFeld');
    assert.match(await page.textContent('#anzahlHerkunft'), /aus Rentman/);
    await page.fill('#anzahlFeld', '3');
    await page.click('#anzahlSpeichern');
    await page.waitForFunction(() => /in der App/.test(document.getElementById('anzahlHerkunft').textContent));
    assert.equal(await page.inputValue('#anzahlFeld'), '3');
    await page.click('#anzahlLeeren');
    await page.waitForFunction(() => /aus Rentman/.test(document.getElementById('anzahlHerkunft').textContent));
    // Verkaufsartikel haben kein Anzahlfeld
    await page.locator('#detail [data-close]').last().click();
    await page.locator('#artikelList').getByText('Glühwein').click();
    await page.waitForSelector('#detail:not(.hidden) #detailBody dl');
    assert.equal(await page.locator('#anzahlFeld').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

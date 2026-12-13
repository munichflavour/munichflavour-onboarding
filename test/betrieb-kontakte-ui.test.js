'use strict';
// Rentman-Ablösung, Phase 1 im Browser: Kunden und Orte für den Entwickler-Admin (Handy und Desktop), 404 für das Büro.
process.env.PORTAL_ENTWICKLER = 'entwickler';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');
const { createFakeRentman, lagerDaten, kontakteDaten } = require('./betrieb-fake-rentman');
const { runImport } = require('../modules/betrieb/import/run');
const { lager } = require('../modules/betrieb/import/lager');
const { kontakte } = require('../modules/betrieb/import/kontakte');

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
  const fake = createFakeRentman({ ...lagerDaten(), ...kontakteDaten() });
  const r = await runImport({ db: portal.db, get: fake.get, teile: [lager, kontakte], pause: 0, jetzt: () => new Date('2026-12-13T12:00:00Z') });
  assert.equal(r.ergebnis, 'ok', r.fehler);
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

const keinUeberlauf = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const width of [390, 1280]) {
  test(`Kunden bei ${width} px: Liste, Suche, Details, Testkunde, Doppelte`, async () => {
    const { context, page, errors } = await open('dev', '/betrieb/kontakte.html?liste=kunden', width);
    try {
      await page.waitForSelector('[data-kontakt]');
      assert.equal(await page.locator('.page-title').innerText().then(t => t.toLowerCase()), 'kunden');
      assert.equal(await page.locator('#kontaktList [data-kontakt]:not(:has(.bt-tag:text-is("Test")))').count(), 8);
      await page.fill('#q', 'MÜLLER');
      await page.waitForFunction(() => document.querySelectorAll('#kontaktList [data-kontakt]').length === 1);
      await page.fill('#q', '');
      await page.waitForFunction(() => document.querySelectorAll('#kontaktList [data-kontakt]').length >= 8);
      await page.locator('#kontaktList').getByText('Beispiel GmbH').click();
      await page.waitForSelector('#detail:not(.hidden)');
      const body = await page.locator('#detailBody').innerText();
      assert.match(body, /Anna Probe/);
      assert.match(body, /Postfach/);
      assert.match(body, /DE 123 456 789/);
      await page.locator('#detail [data-close]').last().click();

      assert.match(await page.locator('#doppelteList').innerText(), /Interessent AG/);
      assert.match(await page.locator('#doppelteSec').innerText(), /In Rentman zusammenführen, der nächste Import übernimmt das\./);

      await page.click('#neuBtn');
      await page.fill('#fName', `Testkunde Muster ${width}`);
      await page.fill('#fPlz', '80469');
      await page.fill('#fOrt', 'München');
      await page.click('#formEl button[type=submit]');
      await page.waitForSelector('#detail:not(.hidden)');
      assert.match(await page.locator('#detailBody').innerText(), /80469 München/);
      await page.locator('#detail [data-close]').last().click();
      const row = page.locator('#kontaktList [data-kontakt]', { hasText: `Testkunde Muster ${width}` });
      await row.waitFor();
      assert.ok(await row.locator('.bt-tag', { hasText: 'Test' }).isVisible());
      assert.equal(await keinUeberlauf(page), true, 'Seite ist breiter als der Bildschirm');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  test(`Orte bei ${width} px: Hotel ist Kunde und Ort, keine Zahlungsangaben`, async () => {
    const { context, page, errors } = await open('dev', '/betrieb/kontakte.html?liste=orte', width);
    try {
      await page.waitForSelector('[data-kontakt]');
      assert.equal(await page.locator('.page-title').innerText().then(t => t.toLowerCase()), 'orte');
      assert.equal(await page.locator('#doppelteSec').isVisible(), false);
      assert.equal(await page.locator('#neuBtn').textContent(), 'Testort anlegen');
      await page.locator('#kontaktList').getByText('Hotel Seeblick').click();
      await page.waitForSelector('#detail:not(.hidden)');
      const body = await page.locator('#detailBody').innerText();
      assert.match(body, /Kunde und Ort/);
      assert.match(body, /Ben Seeblick/);
      await page.locator('#detail [data-close]').last().click();
      await page.locator('#kontaktList').getByText('Gartenhalle').click();
      await page.waitForSelector('#detail:not(.hidden)');
      assert.doesNotMatch(await page.locator('#detailBody').innerText(), /USt-IdNr|Rechnungsanschrift/);
      assert.equal(await keinUeberlauf(page), true);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}

test('Büro-Admin bekommt für Kunden und Orte 404', async () => {
  for (const url of ['/betrieb/kontakte.html?liste=kunden', '/betrieb/kontakte.js']) {
    const { context, res } = await open('buero', url, 1280);
    try { assert.equal(res.status(), 404, url); } finally { await context.close(); }
  }
});

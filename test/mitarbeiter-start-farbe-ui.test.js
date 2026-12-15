'use strict';
// Mitarbeiter-Startseite mit mehr Leben: Fotokopf, Band in umgekehrter Fläche, goldene Karte „Als Nächstes“.
// Nur Testpersonen und erfundene Daten.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser;
before(async () => {
  portal = await startPortal();
  browser = await chromium.launch();
  portal.addUser('nora', 'pw-nora-123456', 'employee', 'Nora Probe');
  portal.db.prepare("INSERT INTO announcements (title, body) VALUES ('Teamessen Probe', 'Bitte zusagen.')").run();
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function pageFor(user, pw, theme, width = 390) {
  const c = portal.client();
  assert.equal((await c.login(user, pw)).status, 200);
  portal.db.prepare('UPDATE users SET theme = ? WHERE username = ?').run(theme, user);
  const [name, ...rest] = c.cookie.split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }, { name: 'mf_theme', value: theme, url: portal.base }]);
  return { context, page: await context.newPage() };
}

for (const [theme, band] of [['dark', 'rgb(242, 241, 238)'], ['light', 'rgb(13, 13, 13)']]) {
  test(`Fotokopf mit weißer Schrift und Band in umgekehrter Fläche (${theme})`, async () => {
    const { context, page } = await pageFor('nora', 'pw-nora-123456', theme);
    await page.goto(portal.base + '/employee.html');
    await page.locator('#announcementsSection:not(.hidden)').waitFor();
    const head = page.locator('#homeHead');
    assert.equal(await head.evaluate(el => el.classList.contains('home-hero')), true);
    assert.match(await head.evaluate(el => getComputedStyle(el).backgroundImage), /start-bar\.jpg/);
    assert.equal(await page.locator('#helloLine').evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)');
    assert.equal(await page.locator('#homeStatus').evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)');
    const b = page.locator('.home-band');
    assert.equal(await b.locator('#announcementsSection').count(), 1);
    assert.equal(await b.locator('#quickTiles').count(), 1);
    assert.equal(await b.evaluate(el => getComputedStyle(el).backgroundColor), band);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'kein Überlauf bei 390 px');
    await context.close();
  });
}

test('Foto wird ausgeliefert und ist offline vorgemerkt', async () => {
  const res = await fetch(portal.base + '/assets/start-bar.jpg');
  assert.equal(res.status, 200);
  const sw = await (await fetch(portal.base + '/sw.js')).text();
  assert.match(sw, /'\/assets\/start-bar\.jpg'/);
});

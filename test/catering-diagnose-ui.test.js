'use strict';
// S2: Die Rentman-Diagnose (Rohdaten beliebiger Projekte) sieht nur der Admin, nicht freigegebene Mitarbeiter.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser;
const cookies = {};
before(async () => {
  process.env.CATERING_OHNE_PASSWORT = '1';
  portal = await startPortal();
  portal.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  const id = portal.addUser('test.eins', 'pw-eins-12345', 'employee', 'Testperson Eins');
  portal.db.prepare("INSERT INTO user_programs (user_id, program) VALUES (?, 'catering')").run(id);
  for (const [u, pw] of [['chef', 'geheim-passwort-1'], ['test.eins', 'pw-eins-12345']]) {
    const c = portal.client();
    assert.equal((await c.login(u, pw)).status, 200);
    cookies[u] = c.cookie;
  }
  browser = await chromium.launch();
});
after(async () => {
  delete process.env.CATERING_OHNE_PASSWORT;
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function diagVisible(user) {
  const [name, ...rest] = cookies[user].split('=');
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  const status = page.waitForResponse(r => r.url().endsWith('/api/catering/status'));
  await page.goto(portal.base + '/catering/#/rentman');
  await page.waitForSelector('#diagCard', { state: 'attached' });
  await status;
  await page.waitForTimeout(100);
  const visible = await page.isVisible('#diagCard');
  await context.close();
  return visible;
}

test('Admin sieht die Rentman-Diagnose, Mitarbeiter mit Freigabe nicht', async () => {
  assert.equal(await diagVisible('chef'), true);
  assert.equal(await diagVisible('test.eins'), false);
});

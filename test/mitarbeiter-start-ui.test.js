'use strict';
// Mitarbeiter-Startseite: Der Gruß „Servus, <Vorname>.“ ist die Überschrift, darunter das heutige Datum.
// Keine „Schichtzentrale“ mehr (es gibt keinen Schichtplan im Portal). Nur Testpersonen.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser;
before(async () => {
  portal = await startPortal();
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

test('Startseite: Gruß als Überschrift mit Datum, keine Schichtzentrale', async () => {
  portal.addUser('test.zwei', 'pw-zwei-12345', 'employee', 'Testperson Zwei');
  const c = portal.client();
  assert.equal((await c.login('test.zwei', 'pw-zwei-12345')).status, 200);
  const [name, ...rest] = c.cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  await page.goto(portal.base + '/employee.html');
  const hello = page.getByRole('heading', { level: 2, name: 'Servus, Testperson.' });
  await hello.waitFor();
  assert.equal(await page.getByText('Schichtzentrale').count(), 0);
  const today = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  assert.equal((await page.locator('#todayLine').textContent()).trim(), today);
  await context.close();
});

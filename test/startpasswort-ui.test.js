'use strict';
// S1: Wer sich mit dem Startpasswort aus seed.js anmeldet (auch ein Admin), muss zuerst ein eigenes vergeben
// und landet danach wieder im Admin-Bereich.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser;
before(async () => {
  portal = await startPortal();
  portal.addUser('chef', 'admin123', 'admin', 'Chef');
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

test('Admin mit Startpasswort: erst neues Passwort, dann Admin-Bereich', async () => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto(portal.base + '/login.html');
  await page.fill('#username', 'chef');
  await page.fill('#password', 'admin123');
  await page.click('#submitBtn');
  await page.waitForURL('**/neues-passwort.html');
  // Direkt aufgerufen schickt auch der Admin-Bereich zurück zur Passwortseite
  await page.goto(portal.base + '/admin.html');
  await page.waitForURL('**/neues-passwort.html');
  await page.fill('#current', 'admin123');
  await page.fill('#password', 'EinNeuesPasswort7');
  await page.fill('#repeat', 'EinNeuesPasswort7');
  await page.click('#submitBtn');
  await page.waitForURL('**/admin.html');
  assert.match(page.url(), /admin\.html/);
  await context.close();
});

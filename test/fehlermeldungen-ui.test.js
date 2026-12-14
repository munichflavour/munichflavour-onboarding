'use strict';
// Q15: Löschen von Ordner, Dokument und Zugangscode meldet, wenn es nicht geklappt hat; die Mitarbeiterliste zeigt bei
// Fehlern eine Fehlerzeile statt Ladekreis; die Mitarbeiter-Startseite sagt, wenn Ankündigungen nicht geladen werden konnten.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser;
const cookies = {};
before(async () => {
  portal = await startPortal();
  portal.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  portal.addUser('test.eins', 'pw-eins-12345', 'employee', 'Testperson Eins');
  for (const [u, pw] of [['chef', 'geheim-passwort-1'], ['test.eins', 'pw-eins-12345']]) {
    const c = portal.client();
    assert.equal((await c.login(u, pw)).status, 200);
    cookies[u] = c.cookie;
  }
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function open(user, pagePath, ready, routes = {}) {
  const [name, ...rest] = cookies[user].split('=');
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  for (const [pattern, handler] of Object.entries(routes)) await page.route(pattern, handler);
  const alerts = [];
  page.on('dialog', d => { if (d.type() === 'alert') alerts.push(d.message()); d.accept(); });
  await page.goto(portal.base + pagePath);
  await page.waitForSelector(ready);
  return { context, page, alerts };
}
const fail500 = route => route.request().method() === 'DELETE'
  ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Testfehler beim Löschen' }) })
  : route.continue();

test('Admin: Ordner, Dokument und Code löschen scheitert, es kommt eine Meldung', async () => {
  const { context, page, alerts } = await open('chef', '/admin.html', '#view-home a.prog-card', {
    '**/api/admin/folders/*': fail500, '**/api/admin/documents/*': fail500, '**/api/admin/access-codes/*': fail500 });
  await page.evaluate(() => deleteFolder(1, 'Testordner'));
  await page.evaluate(() => deleteDocument(1, 'Testdokument'));
  await page.evaluate(() => deleteAccessCode(1));
  assert.deepEqual(alerts, ['Testfehler beim Löschen', 'Testfehler beim Löschen', 'Testfehler beim Löschen']);
  await context.close();
});

test('Admin: Mitarbeiterliste lädt nicht, Fehlerzeile statt Ladekreis', async () => {
  const { context, page } = await open('chef', '/admin.html', '#view-home a.prog-card', {
    '**/api/admin/employees': route => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' }) });
  await page.click('#nav-employees');
  await page.locator('#employeeList', { hasText: 'konnten nicht geladen werden' }).waitFor({ timeout: 3000 });
  assert.equal(await page.locator('#empLoading').isVisible(), false);
  await context.close();
});

test('Mitarbeiter: Ankündigungen laden nicht, es steht ein Hinweis da', async () => {
  const { context, page } = await open('test.eins', '/employee.html', '#headerSub', {
    '**/api/announcements': route => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' }) });
  await page.getByText('Ankündigungen konnten nicht geladen werden').waitFor({ timeout: 3000 });
  await context.close();
});

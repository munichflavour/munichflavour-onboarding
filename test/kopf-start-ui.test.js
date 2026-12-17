'use strict';
// Einheitlicher Rücksprung: Auf der Startseite steht oben rechts „Abmelden“, auf jeder anderen Seite an derselben Stelle
// „Start“. Nur wo eine Ebene dazwischen liegt, steht über dem Inhalt zusätzlich „‹ Eventabschlüsse“ bzw. „‹ Mitarbeiter“.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');
const { applySync } = require('../modules/eventabschluss/sync');
const { setMeta } = require('../modules/eventabschluss/schema');

const H = 3600 * 1000;
const iso = ms => new Date(ms).toISOString();
let P, browser;

before(async () => {
  P = await startPortal();
  browser = await chromium.launch();
  P.addUser('chef', 'passwort-chef-1', 'admin', 'Chef');
  P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  const now = Date.now();
  applySync(P.db, {
    crew: [{ id: '7', name: 'Max Beispiel', email: null }],
    projects: [{ id: '30', number: '3000', name: 'Kopffest Test', statusName: 'Bestätigt' }],
    assignments: [{ projectId: '30', crewId: '7', start: iso(now - 6 * H), end: iso(now - 1 * H) }],
  }, now);
  setMeta(P.db, 'ab', '2000-01-01');
});
after(async () => { if (browser) await browser.close(); if (P) P.close(); });

async function pageFor(user, pw, width = 390) {
  const c = P.client();
  assert.equal((await c.login(user, pw)).status, 200);
  const [name, ...rest] = c.cookie.split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: P.base }]);
  return { context, page: await context.newPage() };
}
const headBack = page => page.locator('header a.portal-back:visible');
const headLogout = page => page.locator('header button.logout-btn:visible', { hasText: 'Abmelden' });

test('Admin: Startseite mit Abmelden, Unterseite mit „Start“ an derselben Stelle', async () => {
  for (const width of [390, 1280]) {
    const { context, page } = await pageFor('chef', 'passwort-chef-1', width);
    try {
      await page.goto(P.base + '/admin.html');
      await page.locator('#view-home').waitFor();
      assert.equal(await headBack(page).count(), 0, `${width}: kein Start auf der Startseite`);
      assert.equal(await headLogout(page).count(), 1, `${width}: Abmelden auf der Startseite`);
      await page.click('#nav-codes');
      await headBack(page).waitFor();
      assert.equal((await headBack(page).textContent()).trim(), 'Start');
      assert.equal(await headLogout(page).count(), 0, `${width}: kein Abmelden auf der Unterseite`);
      await headBack(page).click();
      await page.waitForFunction(() => !document.getElementById('view-home').classList.contains('hidden'));
      assert.equal(await headLogout(page).count(), 1);
    } finally { await context.close(); }
  }
});

test('Abschlussliste: oben rechts „Start“, für Admins zusätzlich „‹ Eventabschlüsse“', async () => {
  const admin = await pageFor('chef', 'passwort-chef-1');
  try {
    await admin.page.goto(P.base + '/eventabschluss.html?id=30');
    await admin.page.getByRole('heading', { name: 'Kopffest Test' }).waitFor();
    assert.equal((await headBack(admin.page).textContent()).trim(), 'Start');
    assert.match(await headBack(admin.page).getAttribute('href'), /^\/admin\.html$/);
    const crumb = admin.page.locator('a.ea-crumb');
    assert.equal((await crumb.textContent()).trim(), '‹ Eventabschlüsse');
    assert.equal(await crumb.getAttribute('href'), '/admin.html#eventabschluss=30');
  } finally { await admin.context.close(); }
  const max = await pageFor('max', 'passwort-max-1');
  try {
    await max.page.goto(P.base + '/eventabschluss.html?id=30');
    await max.page.getByRole('heading', { name: 'Kopffest Test' }).waitFor();
    assert.equal((await headBack(max.page).textContent()).trim(), 'Start');
    assert.equal(await headBack(max.page).getAttribute('href'), '/employee.html');
    assert.equal(await max.page.locator('a.ea-crumb').count(), 0);
  } finally { await max.context.close(); }
});

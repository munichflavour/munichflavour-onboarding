'use strict';
// „Neu in der App“ auf der Mitarbeiter-Startseite: Karte mit ungesehenen Einträgen, × merkt im Konto,
// „Was ist neu“ zeigt alle. Nur erfundene Personen.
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

// Bisheriger Mitarbeiter ohne offene Punkte (Fragebogen da), damit „Alles erledigt“ dasteht.
async function login(username) {
  const id = portal.addUser(username, 'passwort-test-1', 'employee', 'Test Person');
  portal.db.prepare("UPDATE users SET created_at = '2026-01-01 08:00:00' WHERE id = ?").run(id);
  portal.db.prepare("INSERT INTO personal_docs (user_id, kind, stored_name) VALUES (?, 'fragebogen', 'fb.pdf')").run(id);
  const c = portal.client();
  assert.equal((await c.login(username, 'passwort-test-1')).status, 200);
  return c.cookie;
}
async function open(cookie, theme = 'dark', width = 390, setup) {
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }, { name: 'mf_theme', value: theme, url: portal.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (setup) await setup(page);
  await page.goto(portal.base + '/employee.html');
  await page.waitForFunction(() => document.getElementById('homeStatus').textContent.trim() !== '');
  return { context, page, errors };
}

test('Karte zeigt drei Einträge, Ansehen führt zu Meine Unterlagen, zählt nicht als offener Punkt', async () => {
  const { context, page, errors } = await open(await login('neu.karte'));
  await page.waitForSelector('#newsCard:not(.hidden) .news-item');
  assert.deepEqual(await page.locator('#newsCard .news-item-title').allTextContents(),
    ['Deine Events: zwei Wochen im Blick', 'Abschlussliste nach jedem Event', 'Meine Unterlagen']);
  assert.equal(await page.locator('#newsCard a[href="/unterlagen.html"]').count(), 1);
  assert.match(await page.locator('#homeStatus').innerText(), /Alles erledigt/i);
  assert.deepEqual(errors, []);
  await context.close();
});

test('× blendet aus, auch nach Neuladen und auf einem zweiten Gerät; Was ist neu zeigt alle', async () => {
  const cookie = await login('neu.weg');
  const { context, page, errors } = await open(cookie);
  await page.waitForSelector('#newsCard:not(.hidden) .news-item');
  // keepalive: das Merken überlebt auch ein sofortiges Neuladen oder Schließen der Seite.
  await page.evaluate(() => {
    const orig = window.fetch;
    window.__newsKeepalive = null;
    window.fetch = (url, opts = {}) => { if (String(url).includes('/gesehen')) window.__newsKeepalive = !!opts.keepalive; return orig(url, opts); };
  });
  const saved = page.waitForResponse(r => r.url().includes('/api/me/neuigkeiten/gesehen'));
  await page.click('#newsDismiss');
  assert.equal(await page.locator('#newsCard').isVisible(), false);
  await saved;
  assert.equal(await page.evaluate(() => window.__newsKeepalive), true);
  await page.reload();
  await page.waitForFunction(() => document.getElementById('homeStatus').textContent.trim() !== '');
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#newsCard').isVisible(), false);
  const second = await open(cookie, 'light');
  await second.page.waitForTimeout(300);
  assert.equal(await second.page.locator('#newsCard').isVisible(), false);
  await second.context.close();
  await page.focus('#newsAllBtn');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#newsModal:not(.hidden)');
  assert.equal(await page.evaluate(() => document.activeElement && document.getElementById('newsModal').contains(document.activeElement)), true, 'Fokus im Fenster');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#newsModal.hidden', { state: 'attached' });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'newsAllBtn', 'Fokus zurück auf dem Link');
  await page.click('#newsAllBtn');
  await page.waitForSelector('#newsModal:not(.hidden)');
  const titles = await page.locator('#newsModal .news-item-title').allTextContents();
  assert.ok(titles.includes('Abschlussliste nach jedem Event') && titles.includes('Als Nächstes'));
  assert.deepEqual(errors, []);
  await context.close();
});

test('Laden schlägt fehl: keine Karte, Startseite lädt trotzdem', async () => {
  const { context, page, errors } = await open(await login('neu.fehler'), 'dark', 390,
    p => p.route('**/api/me/neuigkeiten', r => r.abort()));
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#newsCard').isVisible(), false);
  assert.notEqual((await page.locator('#homeStatus').innerText()).trim(), '');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Karte gut lesbar in Hell und Dunkel', async () => {
  const cookie = await login('neu.farbe');
  for (const theme of ['dark', 'light']) {
    const { context, page } = await open(cookie, theme);
    await page.waitForSelector('#newsCard:not(.hidden) .news-item');
    const c = await page.evaluate(() => {
      const card = document.getElementById('newsCard');
      return { bg: getComputedStyle(card).backgroundColor, ink: getComputedStyle(card.querySelector('.news-item-title')).color };
    });
    assert.notEqual(c.bg, 'rgba(0, 0, 0, 0)', `${theme}: Karte hat eine Fläche`);
    assert.notEqual(c.bg, c.ink, `${theme}: Schrift hebt sich ab`);
    await context.close();
  }
});

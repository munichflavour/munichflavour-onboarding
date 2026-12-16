'use strict';
// Runterziehen zum Aktualisieren: nur in der installierten App (iOS bietet es dort nicht an, Safari hat sein eigenes).
// Ganz oben weit genug ziehen lädt die Seite neu; zu kurz, offenes Fenster oder Tippen in einem Feld nicht.
// Nicht gespeicherte Eingaben: erst nachfragen. Nur erfundene Personen.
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

async function login(username, role = 'employee') {
  const id = portal.addUser(username, 'passwort-test-1', role, 'Test Person');
  portal.db.prepare("UPDATE users SET created_at = '2026-01-01 08:00:00' WHERE id = ?").run(id);
  const c = portal.client();
  assert.equal((await c.login(username, 'passwort-test-1')).status, 200);
  return c.cookie;
}

// standalone: so tun, als liefe die Seite als App vom Home-Bildschirm (navigator.standalone wie auf dem iPhone).
async function open(cookie, path, { standalone = true, theme = 'dark' } = {}) {
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }, { name: 'mf_theme', value: theme, url: portal.base }]);
  if (standalone) await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(portal.base + path);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => { window.__marke = 1; });
  return { context, page, errors };
}

// Echter Fingerzug über Chromes Touch-Eingabe: von y=150 um dy nach unten, in kleinen Schritten.
async function pull(page, dy) {
  const cdp = await page.context().newCDPSession(page);
  const pt = y => [{ x: 195, y }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(150) });
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(150 + dy * i / 10) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
const reloaded = async page => {
  await page.waitForTimeout(600);
  await page.waitForLoadState('networkidle');
  return page.evaluate(() => window.__marke !== 1);
};

test('Installierte App: weit genug ziehen lädt die Mitarbeiter-Startseite neu, kurz ziehen nicht', async () => {
  const { context, page, errors } = await open(await login('ptr.ma'), '/employee.html');
  assert.equal(await page.locator('.ptr').count(), 1);
  await pull(page, 60);
  assert.equal(await reloaded(page), false, 'kurzer Zug lädt nicht neu');
  await pull(page, 300);
  assert.equal(await reloaded(page), true, 'weiter Zug lädt neu');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Im Browser (Safari) bleibt das eingebaute Ziehen: kein eigener Anzeiger', async () => {
  const { context, page } = await open(await login('ptr.browser'), '/employee.html', { standalone: false });
  assert.equal(await page.locator('.ptr').count(), 0);
  await context.close();
});

test('Offenes Fenster oder Tippen in einem Feld: kein Neuladen', async () => {
  const { context, page } = await open(await login('ptr.fenster'), '/employee.html');
  await page.evaluate(() => document.getElementById('passwordModal').classList.remove('hidden'));
  await pull(page, 300);
  assert.equal(await reloaded(page), false, 'offenes Fenster');
  await page.evaluate(() => { document.getElementById('passwordModal').classList.add('hidden'); document.getElementById('searchInput').focus(); });
  await pull(page, 300);
  assert.equal(await reloaded(page), false, 'Feld hat den Fokus');
  await context.close();
});

test('Nicht gespeicherte Eingabe: erst fragen, Abbrechen behält die Seite, OK lädt neu', async () => {
  const { context, page } = await open(await login('ptr.admin', 'admin'), '/admin.html');
  await page.evaluate(() => { document.getElementById('annTitle').value = 'Erfundener Titel'; });
  const answers = [false, true];
  const asked = [];
  page.on('dialog', d => { asked.push(d.message()); answers.shift() ? d.accept() : d.dismiss(); });
  await pull(page, 300);
  assert.equal(await reloaded(page), false, 'Abbrechen behält die Seite');
  assert.match(asked[0] || '', /nicht gespeichert/i);
  await pull(page, 300);
  assert.equal(await reloaded(page), true, 'OK lädt neu');
  await context.close();
});

test('Auf allen Portalseiten eingebunden und im Offline-Speicher', async () => {
  const fs = require('fs');
  const path = require('path');
  const pub = path.join(__dirname, '..', 'public');
  for (const f of ['employee.html', 'admin.html', 'unterlagen.html', 'personal.html', 'eventabschluss.html']) {
    assert.match(fs.readFileSync(path.join(pub, f), 'utf8'), /<script src="\/js\/pull-refresh\.js"><\/script>/, f);
  }
  assert.match(fs.readFileSync(path.join(pub, 'sw.js'), 'utf8'), /'\/js\/pull-refresh\.js'/);
});

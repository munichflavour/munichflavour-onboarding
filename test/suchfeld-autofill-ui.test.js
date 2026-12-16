'use strict';
// Der Passwort-Speicher des Browsers darf den Benutzernamen nicht in die Dokumentsuche schreiben:
// Die Passwortfelder stehen in einem eigenen Formular mit Benutzernamen-Feld, und was ohne Tippen
// ins Suchfeld kommt, wird verworfen. Nur erfundene Personen.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser;
const cookies = {};
before(async () => {
  portal = await startPortal();
  portal.addUser('nora.beispiel', 'nora-passwort-12', 'employee', 'Nora Beispiel');
  portal.addUser('chef', 'chef-passwort-12', 'admin', 'Chef Beispiel');
  for (const [u, pw] of [['nora.beispiel', 'nora-passwort-12'], ['chef', 'chef-passwort-12']]) {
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

async function open(who, path) {
  const [name, ...rest] = cookies[who].split('=');
  const context = await browser.newContext({ viewport: { width: 390, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(portal.base + path);
  return { context, page, errors };
}

const pwFormInfo = page => page.evaluate(() => {
  const pw = document.getElementById('pwCurrent');
  const form = pw && pw.closest('form');
  const user = form && form.querySelector('input[autocomplete="username"]');
  return { inForm: !!form, user: user ? user.value : null };
});

test('Mitarbeiter: Passwortfelder im eigenen Formular mit Benutzernamen', async () => {
  const { context, page, errors } = await open('nora.beispiel', '/employee.html');
  await page.waitForFunction(() => document.getElementById('headerSub').textContent.trim() !== '');
  await page.waitForFunction(() => { const u = document.querySelector('#pwCurrent')?.closest('form')?.querySelector('input[autocomplete="username"]'); return u && u.value; }).catch(() => {});
  assert.deepEqual(await pwFormInfo(page), { inForm: true, user: 'nora.beispiel' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('Mitarbeiter: Eintrag ohne Tippen im Suchfeld wird verworfen, Tippen sucht weiter', async () => {
  const { context, page, errors } = await open('nora.beispiel', '/employee.html');
  await page.waitForFunction(() => document.getElementById('headerSub').textContent.trim() !== '');
  // So füllt der Browser automatisch aus: Wert setzen und input auslösen, ohne dass das Feld den Fokus hat.
  await page.evaluate(() => {
    const el = document.getElementById('searchInput');
    el.blur();
    el.value = 'nora.beispiel';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(500);
  assert.equal(await page.inputValue('#searchInput'), '');
  assert.equal(await page.locator('#searchClear').isHidden(), true);
  assert.equal(await page.locator('#homeView').isVisible(), true, 'Startseite bleibt stehen');
  await page.fill('#searchInput', 'Mojito');
  await page.waitForFunction(() => /Mojito/.test(document.getElementById('searchLabel').textContent));
  assert.deepEqual(errors, []);
  await context.close();
});

test('Admin: Passwortfelder im eigenen Formular mit Benutzernamen', async () => {
  const { context, page, errors } = await open('chef', '/admin.html');
  await page.waitForSelector('#homeTitle:not(:empty)');
  await page.waitForFunction(() => { const u = document.querySelector('#pwCurrent')?.closest('form')?.querySelector('input[autocomplete="username"]'); return u && u.value; }).catch(() => {});
  assert.deepEqual(await pwFormInfo(page), { inForm: true, user: 'chef' });
  assert.deepEqual(errors, []);
  await context.close();
});

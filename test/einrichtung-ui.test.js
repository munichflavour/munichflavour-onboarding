'use strict';
// Einladungslink mit Einrichtung: Nach dem Passwort führt /einrichten.html Schritt für Schritt durch
// „App aufs Handy“ und „In der App anmelden“, passend zu iPhone, Android oder Computer.
// Die Seite braucht keinen Token und keine Anmeldung, damit sie auch nach „Link kopieren“ in Safari geht.
// Nur erfundene Personen.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  desktop: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

let P, admin, browser;
before(async () => {
  P = await startPortal();
  P.addUser('chef.einr', 'chefpass12', 'admin', 'Chef Test');
  admin = P.client();
  await admin.login('chef.einr', 'chefpass12');
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (P) await P.close();
});

async function newEmployee(full_name, username) {
  const r = await admin.call('POST', '/api/admin/employees', { full_name, username, is_new: true });
  assert.equal(r.status, 200);
  return r.json.invite.token;
}
async function context(device, { standalone = false, width = 390 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, userAgent: UA[device], serviceWorkers: 'block' });
  if (standalone) await ctx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  return ctx;
}
async function acceptInvite(page, token) {
  await page.goto(`${P.base}/passwort.html#${token}`);
  await page.waitForSelector('#pwForm:not(.hidden)');
  await page.fill('#password', 'ErfundenesPasswort1');
  await page.fill('#repeat', 'ErfundenesPasswort1');
  await page.click('#submitBtn');
}
const visible = (page, sel) => page.locator(sel).isVisible();

test('iPhone: nach dem Passwort kommt die Einrichtung mit Safari-Schritten und dem Benutzernamen', async () => {
  const token = await newEmployee('Anna Test', 'anna.test');
  const ctx = await context('iphone');
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await acceptInvite(page, token);
  await page.waitForURL(/\/einrichten\.html/);
  await page.waitForSelector('#setupIos:not(.hidden)');
  await page.waitForFunction(() => document.getElementById('loginText').textContent.includes('anna.test'));
  assert.match(await page.locator('#title').textContent(), /Anna/);
  assert.equal(await visible(page, '#pwDone'), true, 'Passwort gespeichert wird bestätigt');
  assert.equal(await visible(page, '#setupAndroid'), false);
  assert.equal(await visible(page, '#setupDesktop'), false);
  const ios = await page.locator('#setupIos').innerText();
  assert.match(ios, /Safari/);
  assert.match(ios, /Zum Home-Bildschirm/);
  const login = await page.locator('#stepLogin').innerText();
  assert.match(login, /anna\.test/);
  assert.match(login, /einmal/i, 'iPhone: in der App noch einmal anmelden');
  assert.equal(await page.locator('#skipLink').getAttribute('href'), '/employee.html');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('iPhone: Link kopieren kopiert die Einrichtungsseite ohne Token', async () => {
  const ctx = await context('iphone');
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: P.base });
  const page = await ctx.newPage();
  await page.goto(`${P.base}/einrichten.html`);
  await page.waitForSelector('#setupIos:not(.hidden)');
  assert.equal(await visible(page, '#pwDone'), false, 'ohne Einladung keine Bestätigung');
  assert.doesNotMatch(await page.locator('#stepLogin').innerText(), /undefined|null/);
  await page.click('#setupIos .copy-link');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `${P.base}/einrichten.html`);
  assert.equal(await page.locator('#skipLink').getAttribute('href'), '/login.html');
  await ctx.close();
});

test('Android: Knopf App installieren, sobald Chrome es anbietet; sonst die Schritte über die drei Punkte', async () => {
  const ctx = await context('android');
  const page = await ctx.newPage();
  await page.goto(`${P.base}/einrichten.html`);
  await page.waitForSelector('#setupAndroid:not(.hidden)');
  assert.equal(await visible(page, '#setupIos'), false);
  assert.equal(await visible(page, '#installBtn'), false);
  assert.match(await page.locator('#setupAndroid').innerText(), /drei Punkte/);
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt');
    e.prompt = () => { window.__prompted = true; return Promise.resolve(); };
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
  });
  await page.waitForSelector('#installBtn:not(.hidden)');
  await page.click('#installBtn');
  assert.equal(await page.evaluate(() => window.__prompted), true);
  await ctx.close();
});

test('Computer: Hinweis, die Seite am Handy zu öffnen', async () => {
  const ctx = await context('desktop', { width: 1280 });
  const page = await ctx.newPage();
  await page.goto(`${P.base}/einrichten.html`);
  await page.waitForSelector('#setupDesktop:not(.hidden)');
  assert.match(await page.locator('#setupDesktop').innerText(), /Handy/);
  assert.equal(await visible(page, '#setupIos'), false);
  await ctx.close();
});

test('In der installierten App geht die Einrichtungsseite direkt zur Anmeldung', async () => {
  const ctx = await context('iphone', { standalone: true });
  const page = await ctx.newPage();
  await page.goto(`${P.base}/einrichten.html`);
  await page.waitForURL(/\/login\.html/);
  await ctx.close();
});

test('Passwort zurückgesetzt: ohne Einrichtung direkt in die App', async () => {
  const token = await newEmployee('Ben Test', 'ben.test');
  const first = await context('iphone');
  const p1 = await first.newPage();
  await acceptInvite(p1, token);
  await p1.waitForURL(/\/einrichten\.html/);
  await first.close();
  const id = (await admin.call('GET', '/api/admin/employees')).json.find(e => e.username === 'ben.test').id;
  const reset = await admin.call('POST', `/api/admin/employees/${id}/reset`);
  assert.equal(reset.status, 200);
  const ctx = await context('iphone');
  const page = await ctx.newPage();
  await acceptInvite(page, reset.json.invite.token);
  await page.waitForURL(/\/employee\.html/);
  await ctx.close();
});

test('Einladungsnachricht des Admins kündigt die Einrichtung an, Zurücksetzen nicht', async () => {
  const [name, ...rest] = admin.cookie.split('=');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.addCookies([{ name, value: rest.join('='), url: P.base }]);
  const page = await ctx.newPage();
  await page.goto(`${P.base}/admin.html`);
  await page.waitForLoadState('networkidle');
  const msg = async reset => {
    await page.evaluate(r => openInviteModal('Clara Test', 'clara.test', { token: 'erfunden' }, r), reset);
    const href = await page.locator('#inviteWhatsapp').getAttribute('href');
    await page.evaluate(() => closeInviteModal());
    return decodeURIComponent(href.split('text=')[1]);
  };
  const neu = await msg(false);
  assert.match(neu, /clara\.test/);
  assert.match(neu, /durch die Einrichtung/);
  assert.match(neu, /\/passwort\.html#erfunden/);
  assert.doesNotMatch(await msg(true), /Einrichtung/);
  await ctx.close();
});

test('Einrichtungsseite: ohne Anmeldung erreichbar, theme.js im Kopf', async () => {
  const r = await P.client().call('GET', '/einrichten.html');
  assert.equal(r.status, 200);
  assert.match(r.text, /<script src="\/js\/theme\.js"><\/script>\s*<link rel="stylesheet" href="\/css\/style\.css">/);
});

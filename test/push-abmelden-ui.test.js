'use strict';
// S4: Beim Abmelden endet das Push-Abo dieses Geräts (beim Server gelöscht, im Browser gekündigt), vor dem Abmelden.
// Der Browser im Test hat keinen echten Push-Dienst, deshalb steht ein vorgetäuschtes Abo bereit.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/test-geraet';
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

async function logoutFlow(user, pagePath, ready) {
  const [name, ...rest] = cookies[user].split('=');
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  await context.addInitScript(endpoint => {
    const sub = { endpoint, unsubscribe: async () => { await window.__reportUnsubscribe(); return true; } };
    const reg = { pushManager: { getSubscription: async () => sub } };
    if (navigator.serviceWorker) {
      navigator.serviceWorker.register = async () => reg;
      navigator.serviceWorker.getRegistration = async () => reg;
    }
  }, ENDPOINT);
  const page = await context.newPage();
  let unsubscribed = false;
  await page.exposeFunction('__reportUnsubscribe', () => { unsubscribed = true; });
  const calls = [];
  page.on('request', r => {
    if (r.url().includes('/api/push/subscribe') || r.url().endsWith('/api/logout')) {
      calls.push({ method: r.method(), path: new URL(r.url()).pathname, body: r.postData() });
    }
  });
  await page.goto(portal.base + pagePath);
  await page.waitForSelector(ready);
  await page.click('.logout-btn');
  await page.waitForURL('**/login.html');
  await context.close();
  return { calls, unsubscribed };
}

for (const [user, pagePath, ready] of [['test.eins', '/employee.html', '#headerSub'], ['chef', '/admin.html', '#programList > *']]) {
  test(`Abmelden kündigt das Push-Abo dieses Geräts (${pagePath})`, async () => {
    const { calls, unsubscribed } = await logoutFlow(user, pagePath, ready);
    assert.equal(unsubscribed, true, 'Abo im Browser kündigen');
    const del = calls.findIndex(c => c.method === 'DELETE' && c.path === '/api/push/subscribe');
    const out = calls.findIndex(c => c.path === '/api/logout');
    assert.ok(del >= 0, 'DELETE /api/push/subscribe fehlt: ' + JSON.stringify(calls));
    assert.equal(JSON.parse(calls[del].body).endpoint, ENDPOINT);
    assert.ok(out > del, 'erst das Abo löschen, dann abmelden');
  });
}

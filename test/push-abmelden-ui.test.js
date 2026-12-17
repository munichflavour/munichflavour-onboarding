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

async function logoutFlow(user, pagePath, ready, { hang = false } = {}) {
  const [name, ...rest] = cookies[user].split('=');
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  await context.addInitScript(endpoint => {
    const hang = endpoint.hang;
    const sub = { endpoint: endpoint.url, unsubscribe: async () => { await window.__reportUnsubscribe(); if (hang) await new Promise(() => {}); return true; } };
    const reg = { pushManager: { getSubscription: async () => sub } };
    if (navigator.serviceWorker) {
      navigator.serviceWorker.register = async () => reg;
      navigator.serviceWorker.getRegistration = async () => reg;
    }
  }, { url: ENDPOINT, hang });
  const page = await context.newPage();
  // Hängendes Netz: die Anfrage zum Löschen des Abos bekommt nie eine Antwort.
  if (hang) await page.route('**/api/push/subscribe', route => { if (route.request().method() !== 'DELETE') return route.continue(); });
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
  await page.click('.logout-btn:not(.portal-back)');
  const t = Date.now();
  await page.waitForURL('**/login.html', { timeout: hang ? 8000 : 30000 });
  const ms = Date.now() - t;
  await context.close();
  return { calls, unsubscribed, ms };
}

for (const [user, pagePath, ready] of [['test.eins', '/employee.html', '#headerSub'], ['chef', '/admin.html', '#view-home a.prog-card']]) {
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

// M6: Hängt das Beenden des Abos (schlechtes Netz), meldet der Knopf nach höchstens 3 Sekunden trotzdem ab.
test('Abmelden klappt auch, wenn das Beenden des Push-Abos hängt', async () => {
  const c = portal.client();
  assert.equal((await c.login('test.eins', 'pw-eins-12345')).status, 200);
  cookies['test.eins'] = c.cookie;
  const { calls, ms } = await logoutFlow('test.eins', '/employee.html', '#headerSub', { hang: true });
  assert.ok(calls.some(x => x.path === '/api/logout'), 'POST /api/logout fehlt');
  assert.ok(ms < 6000, `Abmelden dauerte ${ms} ms`);
  const me = await c.call('GET', '/api/me');
  assert.equal(me.status, 401, 'Sitzung beendet');
});

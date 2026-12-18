'use strict';
// Glocke nach einem Update: Das iPhone liefert nach einem Update des Hintergrund-Skripts manchmal kein Abo mehr,
// obwohl die Erlaubnis besteht (WebKit-Fehler). Dann legt die App das Abo still neu an. Scheitert nur das Speichern
// beim Server (Neustart beim Update, kein Netz), bleibt die Glocke an. Wer sie selbst ausschaltet, bleibt aus.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser, currentKey;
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
  currentKey = (await (await fetch(portal.base + '/api/push/vapid-public-key')).json()).key;
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

// existing: ob das Gerät beim Laden ein Abo liefert. post: 'ok', 503 oder 'netz' (Verbindung bricht ab).
async function open(user, pagePath, ready, { existing = false, post = 'ok' } = {}) {
  const [name, ...rest] = cookies[user].split('=');
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  await context.addInitScript(([existing, key]) => {
    const toBytes = b64 => Uint8Array.from(atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const makeSub = endpoint => ({
      endpoint, options: { applicationServerKey: toBytes(key).buffer },
      toJSON: () => ({ endpoint, keys: { p256dh: 'k', auth: 'a' } }),
      unsubscribe: async () => { window.__log.push('unsubscribe'); current = null; sessionStorage.setItem('mockSub', ''); return true; },
    });
    window.__log = [];
    // Das Abo des Geräts überlebt das Neuladen (sessionStorage), wie auf einem echten Gerät.
    const kept = sessionStorage.getItem('mockSub');
    let current = kept !== null ? (kept ? makeSub(kept) : null) : (existing ? makeSub('https://fcm.googleapis.com/fcm/send/da') : null);
    const reg = { pushManager: {
      getSubscription: async () => current,
      subscribe: async () => { window.__log.push('subscribe'); current = makeSub('https://fcm.googleapis.com/fcm/send/neu'); sessionStorage.setItem('mockSub', current.endpoint); return current; },
    } };
    Object.defineProperty(navigator, 'serviceWorker', { value: { register: async () => reg, getRegistration: async () => reg, ready: Promise.resolve(reg), addEventListener() {} } });
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    Notification.requestPermission = async () => 'granted';
  }, [existing, currentKey]);
  const page = await context.newPage();
  const posts = [];
  let mode = post;
  await page.route('**/api/push/subscribe', route => {
    if (route.request().method() !== 'POST') return route.continue();
    posts.push(JSON.parse(route.request().postData()).endpoint);
    if (mode === 503) return route.fulfill({ status: 503, contentType: 'text/plain', body: 'Neustart' });
    if (mode === 'netz') return route.abort('connectionfailed');
    return route.continue();
  });
  page.on('dialog', d => d.dismiss());
  await page.goto(portal.base + pagePath);
  await page.waitForSelector(ready);
  return { context, page, posts, setPost: m => { mode = m; } };
}

const PAGES = [
  ['test.eins', '/employee.html', '#headerSub', '#pushInput'],
  ['chef', '/admin.html', '#view-home a.prog-card', '#ownPushInput'],
];

async function settled(page, input, want) {
  await page.waitForFunction(([sel, want]) => document.querySelector(sel).checked === want, [input, want], { timeout: 5000 });
}

for (const [user, pagePath, ready, input] of PAGES) {
  test(`Erlaubnis da, aber kein Abo mehr: App legt es still neu an (${pagePath})`, async () => {
    const { context, page, posts } = await open(user, pagePath, ready);
    await settled(page, input, true);
    assert.deepEqual(await page.evaluate(() => window.__log), ['subscribe']);
    assert.equal(posts.at(-1), 'https://fcm.googleapis.com/fcm/send/neu');
    await context.close();
  });

  test(`Server startet gerade neu: Glocke bleibt an (${pagePath})`, async () => {
    const { context, page, posts } = await open(user, pagePath, ready, { existing: true, post: 503 });
    await settled(page, input, true);
    assert.equal(posts.length, 1);
    await context.close();
  });

  test(`Kein Netz beim Abgleich: Glocke bleibt an (${pagePath})`, async () => {
    const { context, page } = await open(user, pagePath, ready, { existing: true, post: 'netz' });
    await settled(page, input, true);
    await context.close();
  });

  test(`Selbst ausgeschaltet bleibt aus, auch nach dem Neuladen (${pagePath})`, async () => {
    const { context, page } = await open(user, pagePath, ready, { existing: true });
    await settled(page, input, true);
    await page.evaluate(() => toggleOwnPush(false));
    await page.reload();
    await page.waitForSelector(ready);
    await page.waitForTimeout(500);
    assert.equal(await page.locator(input).isChecked(), false);
    assert.ok(!(await page.evaluate(() => window.__log)).includes('subscribe'));
    // Wieder einschalten gilt auch nach dem nächsten Laden.
    await page.evaluate(() => toggleOwnPush(true));
    await page.reload();
    await page.waitForSelector(ready);
    await settled(page, input, true);
    await context.close();
  });
}

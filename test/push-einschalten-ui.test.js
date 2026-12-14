'use strict';
// Q4: Die Glocke zeigt „An“ nur, wenn der Server das Abo gespeichert hat. Ein Browser-Abo mit altem Schlüssel
// wird beim Einschalten erneuert. Der Browser im Test hat keinen echten Push-Dienst, das Abo ist vorgetäuscht.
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

// existingKey: Schlüssel des schon vorhandenen Browser-Abos (null: kein Abo)
async function open(user, pagePath, ready, { existingKey = null, failPost = false } = {}) {
  const [name, ...rest] = cookies[user].split('=');
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  await context.addInitScript(existingKey => {
    const toBytes = b64 => Uint8Array.from(atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const makeSub = (endpoint, key) => ({
      endpoint, options: { applicationServerKey: toBytes(key).buffer },
      toJSON: () => ({ endpoint, keys: { p256dh: 'k', auth: 'a' } }),
      unsubscribe: async () => { window.__log.push('unsubscribe ' + endpoint); current = null; return true; },
    });
    window.__log = [];
    let current = existingKey ? makeSub('https://fcm.googleapis.com/fcm/send/alt', existingKey) : null;
    const reg = { pushManager: {
      getSubscription: async () => current,
      subscribe: async ({ applicationServerKey }) => {
        const key = btoa(String.fromCharCode(...new Uint8Array(applicationServerKey))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        window.__log.push('subscribe ' + key);
        current = makeSub('https://fcm.googleapis.com/fcm/send/neu', key);
        return current;
      },
    } };
    Object.defineProperty(navigator, 'serviceWorker', { value: { register: async () => reg, getRegistration: async () => reg, ready: Promise.resolve(reg), addEventListener() {} } });
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    Notification.requestPermission = async () => 'granted';
  }, existingKey);
  const page = await context.newPage();
  const posts = [];
  await page.route('**/api/push/subscribe', route => {
    if (route.request().method() === 'POST') {
      posts.push(JSON.parse(route.request().postData()).endpoint);
      if (failPost) return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' });
    }
    return route.continue();
  });
  const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
  await page.goto(portal.base + pagePath);
  await page.waitForSelector(ready);
  return { context, page, posts, dialogs };
}

test('Mitarbeiter: Server speichert nicht, Glocke bleibt aus und es kommt eine Meldung', async () => {
  const { context, page, dialogs } = await open('test.eins', '/employee.html', '#headerSub', { failPost: true });
  await page.evaluate(() => toggleOwnPush(true));
  assert.equal(await page.locator('#pushInput').isChecked(), false);
  assert.equal(dialogs.length, 1);
  await context.close();
});

test('Admin: Server speichert nicht, Status zeigt einen Fehler statt „An“', async () => {
  const { context, page } = await open('chef', '/admin.html', '#view-home a.prog-card', { failPost: true });
  await page.evaluate(() => toggleOwnPush(true));
  assert.equal(await page.locator('#ownPushInput').isChecked(), false);
  assert.doesNotMatch(await page.locator('#ownPushStatus').innerText(), /Du bekommst hier Benachrichtigungen/);
  await context.close();
});

for (const [user, pagePath, ready, input] of [['test.eins', '/employee.html', '#headerSub', '#pushInput'], ['chef', '/admin.html', '#view-home a.prog-card', '#ownPushInput']]) {
  test(`Abo mit altem Schlüssel wird beim Einschalten erneuert (${pagePath})`, async () => {
    const oldKey = 'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const { context, page, posts } = await open(user, pagePath, ready, { existingKey: oldKey });
    await page.evaluate(() => toggleOwnPush(true));
    const log = await page.evaluate(() => window.__log);
    assert.deepEqual(log, ['unsubscribe https://fcm.googleapis.com/fcm/send/alt', 'subscribe ' + currentKey]);
    assert.equal(posts.at(-1), 'https://fcm.googleapis.com/fcm/send/neu');
    assert.equal(await page.locator(input).isChecked(), true);
    await context.close();
  });
  test(`Abo mit aktuellem Schlüssel bleibt (${pagePath})`, async () => {
    const { context, page } = await open(user, pagePath, ready, { existingKey: currentKey });
    await page.evaluate(() => toggleOwnPush(true));
    assert.deepEqual(await page.evaluate(() => window.__log), []);
    await context.close();
  });
}

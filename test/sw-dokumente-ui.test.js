'use strict';
// S3 und Q7: Dokumente und Anhänge kommen online immer frisch vom Server (gelöschte Dokumente, neue Fassungen).
// Nur ohne Netz liefert der Service Worker die zuletzt geöffnete Fassung aus dem Zwischenspeicher.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser, admin, empCookie;
const docIds = [];
before(async () => {
  portal = await startPortal();
  portal.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  portal.addUser('test.eins', 'pw-eins-12345', 'employee', 'Testperson Eins');
  admin = portal.client();
  assert.equal((await admin.login('chef', 'geheim-passwort-1')).status, 200);
  const dir = path.join(portal.dir, 'uploads', 'documents');
  for (const [name, text] of [['a.txt', 'Fassung eins'], ['b.txt', 'Offline lesbar']]) {
    fs.writeFileSync(path.join(dir, 'sw-' + name), text);
    docIds.push(Number(portal.db.prepare('INSERT INTO documents (original_name, stored_name) VALUES (?, ?)').run(name, 'sw-' + name).lastInsertRowid));
  }
  const emp = portal.client();
  assert.equal((await emp.login('test.eins', 'pw-eins-12345')).status, 200);
  empCookie = emp.cookie;
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function openControlled() {
  const [name, ...rest] = empCookie.split('=');
  const context = await browser.newContext();
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  await page.goto(portal.base + '/employee.html');
  await page.evaluate(() => navigator.serviceWorker.ready);
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) {
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  }
  return { context, page };
}
const get = (page, url) => page.evaluate(async u => {
  try {
    const r = await fetch(u);
    return { status: r.status, text: await r.text(), cached: r.headers.get('X-MF-Cached') };
  } catch (e) { return { error: e.message }; }
}, url);

test('online: neue Fassung und gelöschtes Dokument kommen vom Server; offline aus dem Speicher', async () => {
  const { context, page } = await openControlled();
  const [a, b] = docIds.map(id => `/api/documents/${id}/view`);
  assert.equal((await get(page, a)).text, 'Fassung eins');
  assert.equal((await get(page, b)).text, 'Offline lesbar');

  // Neue Fassung unter derselben Nummer (wie die Mitarbeiter-Anleitung, Q7)
  fs.writeFileSync(path.join(portal.dir, 'uploads', 'documents', 'sw-a.txt'), 'Fassung zwei');
  assert.equal((await get(page, a)).text, 'Fassung zwei');

  // Gelöscht: online nicht mehr lesbar, und der Speicher gibt es auch offline nicht mehr her
  assert.equal((await admin.call('DELETE', `/api/admin/documents/${docIds[0]}`)).status, 200);
  assert.equal((await get(page, a)).status, 404);

  await context.setOffline(true);
  const off = await get(page, b);
  assert.equal(off.status, 200);
  assert.equal(off.text, 'Offline lesbar');
  assert.equal(off.cached, '1');
  const gone = await get(page, a);
  assert.ok(gone.error || gone.status !== 200, 'gelöschtes Dokument darf offline nicht mehr kommen');
  await context.setOffline(false);
  await context.close();
});

test('abgelaufene Anmeldung: Startseite leert den Speicher der Dokumente', async () => {
  const { context, page } = await openControlled();
  await get(page, `/api/documents/${docIds[1]}/view`);
  assert.ok(await page.evaluate(async () => (await (await caches.open('mf-portal-runtime-v1')).keys()).length > 0));
  await context.clearCookies();
  await page.goto(portal.base + '/employee.html');
  await page.waitForURL('**/login.html');
  assert.equal(await page.evaluate(async () => (await caches.keys()).includes('mf-portal-runtime-v1')), false);
  await context.close();
});

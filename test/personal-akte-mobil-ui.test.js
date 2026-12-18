'use strict';
// Personalakte am Handy (390 px): nichts ragt seitlich heraus, Dokumentnamen bleiben lesbar, Telefon und E-Mail stehen
// in voller Breite, eine Sprungleiste führt zu den Bereichen, Anrufen und E-Mail gehen direkt aus der Akte.
// Nur erfundene Personen und Angaben.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser, cookie, maxId, leerId;
const pdf = () => new Blob(['%PDF-1.4 test'], { type: 'application/pdf' });
function form(fields) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  f.append('file', pdf(), 'vertrag.pdf');
  return f;
}

before(async () => {
  portal = await startPortal();
  portal.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  maxId = portal.addUser('max', 'max-passwort-12', 'employee', 'Maximilian Mustermann-Beispiel');
  leerId = portal.addUser('erika', 'erika-passwort-1', 'employee', 'Erika Beispiel');
  const c = portal.client();
  assert.equal((await c.login('inhaber', 'inhaber-passwort-1')).status, 200);
  cookie = c.cookie;
  assert.equal((await c.call('PUT', `/api/admin/personal/${maxId}/profile`, {
    street: 'Beispielstraße 12a', zip: '80331', city: 'Beispielstadt', phone: '0151 2345 6789', email: 'max.beispiel@example.com',
  })).status, 200);
  assert.equal((await c.call('POST', `/api/admin/personal/${maxId}/docs`, form({ kind: 'sonstiges', title: 'Arbeitsvertrag mit Zusatzvereinbarung', doc_date: '2025-03-01' }))).status, 200);
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function open(id, width = 390) {
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width, height: 844 } });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${portal.base}/personal.html#${id}`);
  await page.waitForSelector('#akte');
  return { context, page, errors };
}

test('am Handy ragt nichts seitlich heraus', async () => {
  const { context, page, errors } = await open(maxId);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Dokumentname nutzt die ganze Breite, die Knöpfe stehen darunter', async () => {
  const { context, page } = await open(maxId);
  const row = page.locator('#docList .pa-line').first();
  const title = await row.locator('.pa-line-title').boundingBox();
  const rowBox = await row.boundingBox();
  const actions = await row.locator('.pa-line-actions').boundingBox();
  assert.ok(title.width > rowBox.width * 0.8, `Titel nur ${title.width} von ${rowBox.width} px breit`);
  assert.ok(actions.y >= title.y + title.height, 'Knöpfe unter dem Titel');
  assert.equal(await row.locator('.pa-line-title').evaluate(e => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight))) <= 2, true);
  await context.close();
});

test('Telefon und E-Mail stehen am Handy in voller Breite', async () => {
  const { context, page } = await open(maxId);
  const street = await page.locator('#f_street').boundingBox();
  for (const sel of ['#f_phone', '#f_email']) {
    const box = await page.locator(sel).boundingBox();
    assert.ok(Math.abs(box.width - street.width) < 2, `${sel} ist ${box.width} statt ${street.width} px breit`);
  }
  await context.close();
});

test('Sprungleiste führt zu den Bereichen und bleibt unter der Kopfzeile sichtbar', async () => {
  const { context, page } = await open(maxId);
  const links = await page.locator('#paJump a').evaluateAll(as => as.map(a => [a.textContent.trim(), a.getAttribute('href')]));
  assert.deepEqual(links, [['Angaben', '#secData'], ['Programme', '#secPrograms'], ['Lohn', '#secWage'], ['Überstunden', '#secOvertime'],
    ['Führerschein', '#secLicense'], ['Dokumente', '#secDocs']]);
  await page.locator('#paJump a', { hasText: 'Dokumente' }).click();
  await page.waitForFunction(() => document.querySelector('#paJump a[data-jump="secDocs"]').getAttribute('aria-current') === 'true');
  await page.waitForTimeout(800); // weiches Scrollen zu Ende
  const gap = await page.evaluate(() => document.getElementById('secDocs').getBoundingClientRect().top
    - document.getElementById('paJump').getBoundingClientRect().bottom);
  assert.ok(gap >= 0 && gap < 40, `Dokumente beginnen ${gap} px unter der Leiste`);
  const header = await page.locator('header').boundingBox();
  const jump = await page.locator('#paJump').boundingBox();
  assert.ok(jump.y >= header.y + header.height - 1, 'Leiste unter der Kopfzeile');
  assert.equal(await page.locator('#paJump a', { hasText: 'Dokumente' }).getAttribute('aria-current'), 'true');
  assert.equal(await page.evaluate(() => location.hash), `#${maxId}`, 'Sprung ändert nicht die Adresse der Akte');
  await context.close();
});

test('Anrufen und E-Mail direkt aus der Akte, ohne Angaben keine Knöpfe', async () => {
  const { context, page } = await open(maxId);
  assert.equal(await page.locator('#paContact a[href="tel:015123456789"]').count(), 1);
  assert.equal(await page.locator('#paContact a[href="mailto:max.beispiel@example.com"]').count(), 1);
  await context.close();
  const leer = await open(leerId);
  assert.equal(await leer.page.locator('#paContact a').count(), 0);
  await leer.context.close();
});

test('am Desktop keine Sprungleiste, zwei Spalten bleiben', async () => {
  const { context, page } = await open(maxId, 1280);
  assert.equal(await page.locator('#paJump').isVisible(), false);
  const data = await page.locator('#secData').boundingBox();
  const wage = await page.locator('#secWage').boundingBox();
  assert.ok(wage.x > data.x + data.width / 2, 'Lohn steht rechts neben den Angaben');
  await context.close();
});

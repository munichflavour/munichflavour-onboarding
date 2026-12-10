'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser, cookie;

const addAnfrage = (db, n) => db.prepare(
  "INSERT INTO anfragen (netlify_id, quelle, eingang_at, felder, status) VALUES (?, 'netlify', ?, '[]', 'neu')"
).run(`nid-${n}-${Math.random()}`, new Date().toISOString());

async function openAdmin() {
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  await page.goto(`${portal.base}/admin.html`);
  await page.waitForSelector('#attentionList .att-item, #attentionList .att-done');
  return { context, page };
}

before(async () => {
  portal = await startPortal();
  portal.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  const c = portal.client();
  const r = await c.login('chef', 'geheim-passwort-1');
  assert.equal(r.status, 200);
  cookie = c.cookie;
  browser = await chromium.launch();
});

after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

test('Programmliste enthält Anfragen an erster Stelle', async () => {
  const { context, page } = await openAdmin();
  const first = page.locator('#programList .prog-card').first();
  assert.equal(await first.locator('.prog-title').innerText(), 'Anfragen');
  assert.equal(await first.locator('.prog-text').innerText(), 'Anfragen von der Website prüfen und als Rentman-Projekt anlegen');
  assert.equal(await first.getAttribute('href'), '/anfragen/');
  await context.close();
});

test('Programmliste zeigt auch den Catering-Kalkulator', async () => {
  const { context, page } = await openAdmin();
  const titles = await page.locator('#programList .prog-title').allInnerTexts();
  assert.deepEqual(titles.map(t => t.trim()), ['Anfragen', 'Catering-Kalkulator', 'Kartengenerator', 'Buchhaltung', 'Finanzen']);
  await context.close();
});

test('ohne neue Anfragen kein Eintrag', async () => {
  const { context, page } = await openAdmin();
  assert.equal(await page.locator('#attentionList .att-title', { hasText: 'Anfrage' }).count(), 0);
  await context.close();
});

test('1 offene Anfrage im Singular', async () => {
  addAnfrage(portal.db, 1);
  const { context, page } = await openAdmin();
  assert.equal(await page.locator('#attentionList .att-title', { hasText: 'offene Anfrage' }).innerText(), '1 offene Anfrage');
  await context.close();
});

test('2 offene Anfragen zeigen Eintrag, Klick führt nach /anfragen/', async () => {
  addAnfrage(portal.db, 2);
  const { context, page } = await openAdmin();
  const item = page.locator('#attentionList .att-item', { hasText: 'offene Anfragen' });
  assert.equal(await item.locator('.att-title').innerText(), '2 offene Anfragen');
  assert.equal(await item.locator('.att-sub').innerText(), 'Prüfen und in Rentman anlegen.');
  await Promise.all([page.waitForURL('**/anfragen/**'), item.click()]);
  assert.match(new URL(page.url()).pathname, /^\/anfragen\//);
  await context.close();
});

test('Programmkacheln: Schloss hinter allen passwortgeschützten Programmen', async () => {
  const { context, page } = await openAdmin();
  const kachel = t => page.locator('#programList .prog-card', { has: page.locator('.prog-title', { hasText: new RegExp(`^${t}\\s*$`) }) });
  for (const t of ['Anfragen', 'Catering-Kalkulator', 'Buchhaltung', 'Finanzen']) {
    assert.equal(await kachel(t).locator('.prog-lock').count(), 1, t);
    assert.equal(await kachel(t).locator('.prog-lock').getAttribute('aria-label'), 'passwortgeschützt');
  }
  assert.equal(await kachel('Kartengenerator').locator('.prog-lock').count(), 0);
  await context.close();
});

test('Mitarbeiter-Kacheln: Schloss beim Catering-Kalkulator, nicht beim Kartengenerator', async () => {
  const id = portal.addUser('mia', 'geheim-passwort-2', 'employee', 'Mia');
  portal.db.prepare('INSERT INTO user_programs (user_id, program) VALUES (?, ?), (?, ?)').run(id, 'karten', id, 'catering');
  const c = portal.client();
  assert.equal((await c.login('mia', 'geheim-passwort-2')).status, 200);
  const [name, ...rest] = c.cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  await page.goto(`${portal.base}/employee.html`);
  await page.waitForSelector('#programTiles .program-tile');
  const tile = href => page.locator(`#programTiles a[href="${href}"]`);
  assert.equal(await tile('/catering/').locator('.prog-lock').count(), 1);
  assert.equal(await tile('/catering/').locator('.prog-lock').getAttribute('aria-label'), 'passwortgeschützt');
  assert.equal(await tile('/karten/').locator('.prog-lock').count(), 0);
  await context.close();
});

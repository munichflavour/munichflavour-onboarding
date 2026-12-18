'use strict';
// Mitarbeiterliste am Handy: erst die Mitarbeiter, darunter die Admin-Konten, je Gruppe mit Überschrift und Anzahl;
// Schilder der Personalakte bekommen die ganze Breite (keine zweizeiligen Schilder), das Suchfeld ist ganz breit.
// Nur erfundene Personen.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser;
const cookies = {};
before(async () => {
  portal = await startPortal();
  portal.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  portal.addUser('chef', 'chef-passwort-1', 'admin', 'Chef Beispiel');
  const ids = [];
  for (const [u, n] of [['max', 'Maximilian Mustermann-Beispiel'], ['erika', 'Erika Beispiel'], ['lena', 'Lena Test']]) ids.push(portal.addUser(u, `pw-${u}-12345`, 'employee', n));
  for (const [u, pw] of [['inhaber', 'inhaber-passwort-1'], ['chef', 'chef-passwort-1']]) {
    const c = portal.client();
    assert.equal((await c.login(u, pw)).status, 200);
    cookies[u] = c.cookie;
  }
  const c = portal.client();
  await c.login('inhaber', 'inhaber-passwort-1');
  // Max hat eine vollständige Akte bis auf den Fragebogen, die anderen haben mehrere offene Punkte.
  assert.equal((await c.call('PUT', `/api/admin/personal/${ids[0]}/profile`, { employment: 'minijob', license_has: true, license_classes: ['B'] })).status, 200);
  assert.equal((await c.call('POST', `/api/admin/personal/${ids[0]}/wages`, { valid_from: '2025-03-01', euro: '15,00' })).status, 200);
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function open(who, width = 390) {
  const [name, ...rest] = cookies[who].split('=');
  const context = await browser.newContext({ viewport: { width, height: 844 } });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${portal.base}/admin.html#mitarbeiter`);
  await page.waitForSelector('#employeeList .employee-row');
  return { context, page, errors };
}

const groups = page => page.locator('#employeeList .emp-group-title').allInnerTexts();
// Namen in der Reihenfolge der Liste, Überschriften als „# …“
const order = page => page.evaluate(() => [...document.querySelectorAll('#employeeList .emp-group-title, #employeeList .employee-name')]
  .map(e => (e.classList.contains('emp-group-title') ? `# ${e.textContent.trim()}` : e.textContent.trim())));

for (const who of ['inhaber', 'chef']) {
  test(`erst Mitarbeiter, dann Admins, je mit Anzahl (${who})`, async () => {
    const { context, page, errors } = await open(who);
    assert.deepEqual((await groups(page)).map(t => t.trim().toLowerCase()), ['mitarbeiter (3)', 'admins (2)']);
    const o = await order(page);
    assert.equal(o[0].toLowerCase(), '# mitarbeiter (3)');
    assert.deepEqual(o.slice(1, 4).sort(), ['Erika Beispiel', 'Lena Test', 'Maximilian Mustermann-Beispiel']);
    assert.equal(o[4].toLowerCase(), '# admins (2)');
    assert.deepEqual(o.slice(5).sort(), ['Chef Beispiel', 'Inhaber Beispiel']);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Suche und „Nur mit Hinweisen“: Gruppen ohne Treffer fallen weg', async () => {
  const { context, page } = await open('inhaber');
  await page.fill('#empSearch', 'chef');
  assert.deepEqual((await groups(page)).map(t => t.trim().toLowerCase()), ['admins (1)']);
  await page.fill('#empSearch', '');
  await page.check('#empOnlyHints');
  assert.deepEqual((await groups(page)).map(t => t.trim().toLowerCase()), ['mitarbeiter (3)']);
  await context.close();
});

test('Schilder der Personalakte stehen am Handy in voller Breite und einzeilig', async () => {
  const { context, page } = await open('inhaber');
  const m = await page.evaluate(() => {
    const cell = [...document.querySelectorAll('#employeeList [data-col="akte"]')].find(c => /Personalfragebogen/.test(c.textContent));
    const label = cell.querySelector('.emp-label').getBoundingClientRect();
    const chips = [...cell.querySelectorAll('.st-chip')].map(c => {
      const r = c.getBoundingClientRect();
      return { top: r.top, height: r.height, line: parseFloat(getComputedStyle(c).lineHeight) || 16, text: c.textContent.trim() };
    });
    return { labelBottom: label.bottom, chips, overflow: document.documentElement.scrollWidth > innerWidth };
  });
  assert.equal(m.overflow, false);
  for (const c of m.chips) {
    assert.ok(c.top >= m.labelBottom - 1, `Schild „${c.text}“ steht unter der Beschriftung`);
    assert.ok(c.height < c.line * 2, `Schild „${c.text}“ ist zweizeilig (${c.height} px)`);
  }
  await context.close();
});

test('Suchfeld ist am Handy so breit wie die Liste', async () => {
  for (const who of ['inhaber', 'chef']) {
    const { context, page } = await open(who);
    const search = await page.locator('#empSearch').boundingBox();
    const list = await page.locator('#employeeList').boundingBox();
    assert.ok(Math.abs(search.width - list.width) < 2, `${who}: Suchfeld ${search.width} statt ${list.width} px`);
    await context.close();
  }
});

test('PC: Tabelle bleibt, Gruppenüberschriften gehen über die ganze Breite', async () => {
  const { context, page } = await open('inhaber', 1440);
  assert.equal(await page.locator('#employeeList .emp-head').isVisible(), true);
  const title = await page.locator('#employeeList .emp-group-title').first().boundingBox();
  const list = await page.locator('#employeeList').boundingBox();
  assert.ok(title.width > list.width * 0.9);
  await context.close();
});

'use strict';
// Kopfzeile und große Bildschirme im Browser: Darstellung steht in jedem Programm direkt links neben
// "Zum Portal", das immer ganz rechts sitzt; das Portal nutzt auf großen Bildschirmen die Breite.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

process.env.CATERING_PASSWORT = 'kopf-test-catering';
process.env.BUCHHALTUNG_PASSWORT = 'kopf-test-buchhaltung';
process.env.BUCHHALTUNG_URL = 'http://127.0.0.1:9';   // nie erreicht: ohne Entsperren kommt die Passwortseite
process.env.BUCHHALTUNG_TOKEN = 'x'.repeat(40);
const { startPortal } = require('./portal-helpers');

let portal, browser, cookie;
before(async () => {
  portal = await startPortal();
  portal.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  const c = portal.client();
  assert.equal((await c.login('chef', 'geheim-passwort-1')).status, 200);
  cookie = c.cookie;
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function open(width, url) {
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(portal.base + url);
  return { context, page, errors };
}

test('Darstellung direkt links neben "Zum Portal", das ganz rechts in der Kopfzeile steht', async () => {
  for (const url of ['/anfragen/', '/catering/', '/buchhaltung/']) {
    const rights = [];
    for (const width of [390, 1440]) {
      const { context, page, errors } = await open(width, url);
      await page.waitForSelector('header .theme-menu-btn', { timeout: 5000 }).catch(async e => { throw new Error(url + ' ' + width + ' ' + page.url() + ' ' + (await page.content()).slice(0, 300) + errors.join(',')); });
      const m = await page.evaluate(() => {
        const h = document.querySelector('header').getBoundingClientRect();
        const back = document.querySelector('header .portal-back').getBoundingClientRect();
        const theme = document.querySelector('header .theme-menu-btn').getBoundingClientRect();
        return { headerRight: h.right, backRight: back.right, gap: back.left - theme.right, sameRow: Math.abs(back.top - theme.top) < 4,
          next: document.querySelector('header .theme-menu').nextElementSibling.className };
      });
      assert.match(m.next, /portal-back/, `${url} ${width}`);
      assert.ok(m.sameRow, `${url} ${width}: nicht in einer Zeile`);
      assert.ok(m.gap >= 4 && m.gap <= 20, `${url} ${width}: Abstand ${m.gap}`);
      assert.ok(m.headerRight - m.backRight <= 20, `${url} ${width}: Zum Portal nicht ganz rechts`);
      rights.push(m.headerRight - m.backRight);
      // Wahl im Schalter gilt sofort
      await page.click('header .theme-menu-btn');
      await page.click('.theme-option[data-theme-value="light"]');
      assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'light');
      assert.deepEqual(errors, [], url);
      await context.close();
    }
  }
});

test('Große Bildschirme: Portal nutzt die Breite, Start und Ankündigungen zweispaltig', async () => {
  const { context, page } = await open(1920, '/admin.html');
  await page.waitForSelector('#programList .prog-card, #programList > *');
  const home = await page.evaluate(() => {
    const main = document.querySelector('main').getBoundingClientRect();
    const att = document.getElementById('attTitle').getBoundingClientRect();
    const quick = document.getElementById('quickTitle').getBoundingClientRect();
    return { width: main.width, sideBySide: Math.abs(att.top - quick.top) < 4 && quick.left > att.right };
  });
  assert.ok(home.width >= 1400, `Breite ${home.width}`);
  assert.ok(home.sideBySide, 'Aufmerksamkeit und Schnellaktionen nicht nebeneinander');
  await page.evaluate(() => showTab('announcements'));
  const ann = await page.evaluate(() => {
    const form = document.querySelector('#view-announcements > .card').getBoundingClientRect();
    const list = document.getElementById('announcementAdminList').getBoundingClientRect();
    return list.left > form.right;
  });
  assert.ok(ann, 'Ankündigungen: Liste nicht rechts neben dem Formular');
  await context.close();

  const small = await open(390, '/admin.html');
  await small.page.waitForSelector('#attTitle');
  const stacked = await small.page.evaluate(() =>
    document.getElementById('quickTitle').getBoundingClientRect().top > document.getElementById('attTitle').getBoundingClientRect().bottom);
  assert.ok(stacked, 'Handy: Bereiche untereinander');
  await small.context.close();
});

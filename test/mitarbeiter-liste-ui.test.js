'use strict';
// Mitarbeiterliste im Admin-Bereich: am PC eine Tabelle mit festen Spalten (Überstunden, Programme,
// Anmeldung), am Handy kompakt mit Beschriftung. Keine echten Namen: nur Testpersonen.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser, cookie;
before(async () => {
  portal = await startPortal();
  portal.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  const a = portal.addUser('test.eins', 'pw-eins-12345', 'employee', 'Testperson Eins');
  portal.addUser('test.zwei', 'pw-zwei-12345', 'employee', 'Testperson Zwei mit sehr langem Doppelnamen');
  portal.db.prepare("INSERT INTO user_programs (user_id, program) VALUES (?, 'karten'), (?, 'catering')").run(a, a);
  const c = portal.client();
  assert.equal((await c.login('chef', 'geheim-passwort-1')).status, 200);
  assert.equal((await c.call('PUT', `/api/admin/employees/${a}/overtime`, { hours: 4.75, note: '' })).status, 200);
  cookie = c.cookie;
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function open(width) {
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(portal.base + '/admin.html');
  await page.waitForSelector('#view-home a.prog-card');   // Startseite fertig geladen
  await page.click('#nav-employees');
  await page.waitForSelector('#employeeList .employee-row');
  return { context, page, errors };
}

test('PC: Mitarbeiter als Tabelle mit Spaltenköpfen, Werte stehen untereinander', async () => {
  const { context, page, errors } = await open(1440);
  const heads = await page.locator('#employeeList .emp-head > *').allTextContents();
  // Ohne Inhaber-Konto hat jeder Admin die Freigabe Personal: dann gibt es die Spalte Personalakte
  assert.deepEqual(heads.map(h => h.trim()).filter(Boolean), ['Name', 'Personalakte', 'Überstunden', 'Programme', 'Anmeldung']);
  const rows = await page.evaluate(() => [...document.querySelectorAll('#employeeList .employee-row')].map(r => {
    const x = sel => Math.round(r.querySelector(sel).getBoundingClientRect().left);
    return { name: r.querySelector('.employee-name').textContent, overtime: r.querySelector('[data-col="overtime"] .emp-value').textContent.trim(),
      programs: [...r.querySelectorAll('[data-col="programs"] .emp-chip')].map(c => c.textContent),
      login: r.querySelector('[data-col="login"] .emp-value').textContent.trim(),
      akte: r.querySelector('[data-col="akte"] .st-chip')?.textContent.trim() || '',
      xs: [x('[data-col="akte"]'), x('[data-col="overtime"]'), x('[data-col="programs"]'), x('[data-col="login"]'), x('.emp-actions')],
      labelShown: getComputedStyle(r.querySelector('.emp-label')).display !== 'none', height: r.getBoundingClientRect().height };
  }));
  const eins = rows.find(r => r.name === 'Testperson Eins');
  const zwei = rows.find(r => r.name.startsWith('Testperson Zwei'));
  assert.equal(eins.overtime, '+4,75 Std.');
  assert.deepEqual(eins.programs, ['Catering-Kalkulator', 'Kartengenerator']);
  assert.equal(zwei.overtime, 'Nicht erfasst');
  assert.deepEqual(zwei.programs, []);
  assert.match(zwei.login, /Noch nie angemeldet/);
  assert.deepEqual(eins.xs, zwei.xs, 'Spalten stehen nicht untereinander');
  assert.equal(eins.labelShown, false, 'Am PC stehen die Beschriftungen im Tabellenkopf');
  assert.ok(eins.height <= 80, `Zeile zu hoch: ${eins.height}`);
  assert.match(eins.akte, /Personalfragebogen fehlt/i, 'Stand der Akte steht in der eigenen Spalte');
  // Knöpfe sagen, was sie tun und für wen
  const labels = await page.locator('#employeeList .employee-row').first().locator('.emp-actions button').evaluateAll(bs => bs.map(b => b.getAttribute('aria-label')));
  for (const l of labels) assert.match(l || '', /^(Überstunden|Bearbeiten|Löschen): /);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Handy: kompakt mit Beschriftung je Wert, nichts läuft über den Rand', async () => {
  const { context, page, errors } = await open(390);
  assert.equal(await page.locator('#employeeList .emp-head').isVisible(), false);
  const m = await page.evaluate(() => {
    const r = document.querySelector('#employeeList .employee-row');
    const label = r.querySelector('[data-col="overtime"] .emp-label');
    return { label: getComputedStyle(label).display !== 'none' ? label.textContent : '', overflow: document.documentElement.scrollWidth > innerWidth };
  });
  assert.equal(m.label, 'Überstunden');
  assert.equal(m.overflow, false);
  assert.deepEqual(errors, []);
  await context.close();
});

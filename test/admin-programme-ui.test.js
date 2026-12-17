'use strict';
// Programm-Freigaben für Admins in der Oberfläche: Der Inhaber schaltet sie beim Anlegen und unter Bearbeiten,
// ein eingeschränkter Admin sieht nur seine Programme und verwaltet keine Admin-Konten. Nur erfundene Personen.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser, cookies = {}, chefId;
before(async () => {
  portal = await startPortal();
  portal.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  chefId = portal.addUser('chef', 'chef-passwort-1', 'admin', 'Chef Beispiel');
  portal.addUser('test.eins', 'pw-eins-12345', 'employee', 'Testperson Eins');
  for (const [u, pw] of [['inhaber', 'inhaber-passwort-1'], ['chef', 'chef-passwort-1']]) {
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

async function open(who, tab, width = 1280) {
  const [name, ...rest] = cookies[who].split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(portal.base + '/admin.html');
  await page.waitForSelector('#homeTitle:not(:empty)');
  await page.waitForFunction(() => !document.querySelector('#attentionList .spinner'));
  if (tab === 'employees') {
    await page.click('#nav-employees');
    await page.waitForSelector('#employeeList .employee-row');
  }
  return { context, page, errors };
}
const row = (page, name) => page.locator('#employeeList .employee-row', { has: page.locator('.employee-name', { hasText: name }) });
const adminPrograms = id => JSON.parse(portal.db.prepare('SELECT admin_programs FROM users WHERE id = ?').get(id).admin_programs || 'null');

test('Inhaber schränkt einen Admin unter Bearbeiten ein; das eigene Konto hat keine Schalter', async () => {
  const { context, page, errors } = await open('inhaber', 'employees');
  await row(page, 'Chef Beispiel').locator('button[aria-label^="Bearbeiten"]').click();
  assert.equal(await page.locator('#editAdminProgramsGroup').isVisible(), true);
  const keys = await page.locator('#editAdminPrograms input[data-program]').evaluateAll(xs => xs.map(x => [x.dataset.program, x.checked]));
  assert.deepEqual(keys, [['anfragen', true], ['catering', true], ['karten', true], ['buchhaltung', true], ['finanzen', true], ['personal', false]]);
  for (const k of ['anfragen', 'catering', 'buchhaltung', 'finanzen']) {
    await page.locator(`#editAdminPrograms input[data-program="${k}"]`).evaluate(i => { i.checked = false; });
  }
  await page.click('#editEmpModal .btn-primary:has-text("Speichern")');
  await page.waitForSelector('#editEmpModal.hidden', { state: 'attached' });
  assert.deepEqual(adminPrograms(chefId), ['karten']);
  await page.waitForFunction(() => /Kartengenerator/.test(document.querySelector('#employeeList').textContent));
  assert.match(await row(page, 'Chef Beispiel').locator('[data-col="programs"]').textContent(), /Kartengenerator/);
  await row(page, 'Inhaber Beispiel').locator('button[aria-label^="Bearbeiten"]').click();
  assert.equal(await page.locator('#editAdminProgramsGroup').isVisible(), false, 'Inhaber sieht immer alles');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Inhaber legt einen Admin mit Freigaben an', async () => {
  const { context, page, errors } = await open('inhaber', 'employees', 390);
  await page.click('button:has-text("+ Neu")');
  assert.equal(await page.locator('#newAdminPrograms').isVisible(), false, 'erst bei Art Admin');
  await page.fill('#newName', 'Bea Büro');
  await page.fill('#newUsername', 'bea.buero');
  await page.locator('input[name="newRole"][value="admin"]').check();
  assert.equal(await page.locator('#newAdminPrograms').isVisible(), true);
  assert.equal(await page.locator('#newAdminPrograms input[data-program]:checked').count(), 5, 'standardmäßig alle');
  await page.locator('#newAdminPrograms input[data-program="finanzen"]').evaluate(i => { i.checked = false; });
  await page.click('#newEmpModal .btn-primary');
  await page.waitForSelector('#inviteModal:not(.hidden)');
  const id = portal.db.prepare("SELECT id FROM users WHERE username = 'bea.buero'").get().id;
  assert.deepEqual(adminPrograms(id), ['anfragen', 'catering', 'karten', 'buchhaltung']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('eingeschränkter Admin: nur seine Programme, keine Hinweise aus gesperrten, keine Admin-Verwaltung', async () => {
  portal.db.prepare('UPDATE users SET admin_programs = ? WHERE id = ?').run(JSON.stringify(['karten']), chefId);
  const { context, page, errors } = await open('chef', 'home');
  const tiles = await page.locator('#view-home a.prog-card:visible .prog-title').allTextContents();
  assert.deepEqual(tiles.map(t => t.trim()), ['Kartengenerator']);
  assert.equal(await page.locator('#controllingBlock').isVisible(), false, 'ohne Buchhaltung und Finanzen kein Bereich Controlling');
  const attention = await page.locator('#attentionList').textContent();
  assert.doesNotMatch(attention, /Buchhaltung|Anfragen/, 'keine Fehler oder Zähler aus gesperrten Programmen');
  await page.click('#nav-employees');
  await page.waitForSelector('#employeeList .employee-row');
  assert.equal(await row(page, 'Inhaber Beispiel').locator('button').count(), 0, 'andere Admin-Konten ohne Knöpfe');
  assert.equal(await row(page, 'Chef Beispiel').locator('button[aria-label^="Bearbeiten"]').count(), 1, 'eigener Name änderbar');
  await page.click('button:has-text("+ Neu")');
  assert.equal(await page.locator('#newRoleGroup').isVisible(), false, 'keine Auswahl Admin');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Admin ohne Buchhaltung: keine Hinweise aus der Buchhaltung, auch wenn sie antwortet; „Belege scannen“ bleibt für alle Admins', async () => {
  portal.db.prepare('UPDATE users SET admin_programs = ? WHERE id = ?').run(JSON.stringify(['karten', 'finanzen']), chefId);
  const [name, ...rest] = cookies.chef.split('=');
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  const json = body => r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/buchhaltung/api/auslagen/count', json({ offen: 2, totalCents: 1000 }));
  await page.route('**/buchhaltung/api/zu-bezahlen/count', json({ offen: 1, totalCents: 500, ueberfaellig: 1, baldFaellig: 1 }));
  await page.route('**/buchhaltung/api/pruefen/count', json({ offen: 3 }));
  try {
    await page.goto(portal.base + '/admin.html');
    await page.waitForSelector('#homeTitle:not(:empty)');
    await page.waitForFunction(() => !document.querySelector('#attentionList .spinner'));
    const attention = await page.locator('#attentionList').textContent();
    assert.doesNotMatch(attention, /Beleg|Auslage|Rechnung|Buchhaltung/);
    const quick = await page.locator('#quickActions').textContent();
    assert.match(quick, /Belege scannen/);
    assert.match(quick, /Ankündigung schreiben/);
  } finally {
    await context.close();
    portal.db.prepare('UPDATE users SET admin_programs = NULL WHERE id = ?').run(chefId);
  }
});

test('Admin mit Buchhaltung sieht „Belege scannen“', async () => {
  const { context, page } = await open('chef', 'home');
  try { assert.match(await page.locator('#quickActions').textContent(), /Belege scannen/); } finally { await context.close(); }
});

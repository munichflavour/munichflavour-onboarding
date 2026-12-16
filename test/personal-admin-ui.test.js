'use strict';
// Personalakte in der Admin-Oberfläche: Kachel nur mit Freigabe, Hinweis auf der Startseite, Pflichtauswahl beim Anlegen,
// Ausgeschieden statt Löschen, Seite „Personal“ mit Liste und Akte. Nur erfundene Personen.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser, cookies = {}, maxId;
before(async () => {
  portal = await startPortal();
  portal.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  portal.addUser('chef', 'chef-passwort-1', 'admin', 'Chef Beispiel');
  maxId = portal.addUser('max', 'max-passwort-12', 'employee', 'Max Muster');
  portal.addUser('erika', 'erika-passwort-1', 'employee', 'Erika Beispiel');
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

async function open(who, path = '/admin.html', width = 1280, theme = 'dark') {
  const [name, ...rest] = cookies[who].split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }, { name: 'mf_theme', value: theme, url: portal.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.goto(portal.base + path);
  if (path === '/admin.html') {
    await page.waitForSelector('#homeTitle:not(:empty)');
    await page.waitForFunction(() => !document.querySelector('#attentionList .spinner'));
  }
  return { context, page, errors };
}

test('Kachel Personal und Hinweis nur mit Freigabe', async () => {
  const chef = await open('chef');
  assert.equal(await chef.page.locator('#teamList a[href="/personal.html"]').count(), 0);
  assert.doesNotMatch(await chef.page.locator('#attentionList').textContent(), /Personalakte/);
  await chef.context.close();
  const inh = await open('inhaber');
  assert.equal(await inh.page.locator('#teamList a[href="/personal.html"]').count(), 1);
  assert.match(await inh.page.locator('#attentionList').textContent(), /2 Personalakten offen/);
  assert.deepEqual(inh.errors, []);
  await inh.context.close();
});

test('Mitarbeiter anlegen: ohne Auswahl Neu im Team gibt es einen Hinweis, mit Auswahl klappt es', async () => {
  const { context, page, errors } = await open('inhaber');
  await page.click('#nav-employees');
  await page.waitForSelector('#employeeList .employee-row');
  await page.click('button:has-text("+ Neu")');
  await page.fill('#newName', 'Lena Beispiel');
  await page.fill('#newUsername', 'lena');
  await page.click('#newEmpModal .btn-primary:has-text("Anlegen")');
  assert.match(await page.locator('#newEmpError').textContent(), /Neu im Team/);
  await page.check('input[name="newIsNew"][value="yes"]');
  await page.click('#newEmpModal .btn-primary:has-text("Anlegen")');
  await page.waitForSelector('#inviteModal:not(.hidden)');
  assert.equal(portal.db.prepare("SELECT is_new FROM users WHERE username = 'lena'").get().is_new, 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Ausgeschieden statt Löschen: Person rückt zu den Ehemaligen, Inhaber kann wieder aktivieren', async () => {
  const { context, page, errors } = await open('inhaber');
  await page.click('#nav-employees');
  await page.waitForSelector('#employeeList .employee-row');
  const row = page.locator('#employeeList .employee-row', { has: page.locator('.employee-name', { hasText: 'Erika Beispiel' }) });
  assert.equal(await row.locator('button[aria-label^="Löschen"]').count(), 0, 'kein Papierkorb bei Mitarbeitern');
  await row.locator('button[aria-label^="Ausgeschieden"]').click();
  await page.waitForSelector('#leaveModal:not(.hidden)');
  await page.click('#leaveModal .btn-primary');
  await page.waitForSelector('#formerList .former-row', { state: 'attached' });
  assert.match(await page.locator('#formerList').textContent(), /Erika Beispiel/);
  assert.ok(portal.db.prepare("SELECT left_at FROM users WHERE username = 'erika'").get().left_at);
  await page.locator('#formerList summary').click();
  await page.locator('#formerList button:has-text("Wieder aktivieren")').click();
  await page.waitForFunction(() => !document.querySelector('#formerList .former-row'));
  assert.equal(portal.db.prepare("SELECT left_at FROM users WHERE username = 'erika'").get().left_at, null);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Seite Personal: Liste, Akte öffnen, Lohn eintragen, Fragebogen hochladen', async () => {
  const { context, page, errors } = await open('inhaber', '/personal.html', 390);
  await page.waitForSelector('#personList .person-row');
  assert.match(await page.locator('#personList').textContent(), /Max Muster/);
  await page.locator('#personList .person-row', { hasText: 'Max Muster' }).click();
  await page.waitForSelector('#akte h2');
  assert.match(await page.locator('#akteHints').textContent(), /Personalfragebogen fehlt/);
  await page.fill('#wageFrom', '2026-01-01');
  await page.fill('#wageEuro', '15,50');
  await page.click('#wageAdd');
  await page.waitForFunction(() => /15,50/.test(document.querySelector('#wageList').textContent));
  await page.selectOption('#docKind', 'fragebogen');
  await page.setInputFiles('#docFile', { name: 'bogen.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
  await page.click('#docUpload');
  await page.waitForFunction(() => /Personalfragebogen/.test(document.querySelector('#docList').textContent));
  await page.waitForFunction(() => !/Personalfragebogen fehlt/.test(document.querySelector('#akteHints').textContent));
  assert.equal(portal.db.prepare('SELECT COUNT(*) n FROM personal_docs WHERE user_id = ?').get(maxId).n, 1);
  assert.equal(portal.db.prepare('SELECT cents FROM personal_wages WHERE user_id = ?').get(maxId).cents, 1550);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Seite Personal ohne Freigabe: Hinweis statt Daten', async () => {
  const { context, page } = await open('chef', '/personal.html');
  await page.waitForSelector('#personalRoot .personal-denied');
  assert.equal(await page.locator('#personList .person-row').count(), 0);
  await context.close();
});

test('Verlauf der Akte zeigt deutsche Uhrzeit (gespeichert ist UTC)', async () => {
  const erikaId = portal.db.prepare("SELECT id FROM users WHERE username = 'erika'").get().id;
  portal.db.prepare("INSERT INTO personal_log (user_id, at, by_name, text) VALUES (?, '2026-12-01 23:30:00', 'Inhaber Beispiel', 'Testeintrag')").run(erikaId);
  const [name, ...rest] = cookies.inhaber.split('=');
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Europe/Berlin' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  await page.goto(`${portal.base}/personal.html#${erikaId}`);
  await page.waitForSelector('#akte .pa-log', { state: 'attached' });
  const text = await page.locator('#akte .pa-log').textContent();
  assert.match(text, /02\.12\.2026 00:30, Inhaber Beispiel/);
  await context.close();
});

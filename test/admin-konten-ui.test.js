'use strict';
// Admin-Konten in der Mitarbeiterliste: anlegen mit Auswahl Mitarbeiter/Admin, Admin-Zeilen ohne Überstunden und
// Programme, das eigene Konto ohne Löschen und Zurücksetzen. Dazu: Bearbeiten speichert und schließt das Fenster.
// Nur erfundene Personen.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser, cookie, einsId;
before(async () => {
  portal = await startPortal();
  portal.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef Beispiel');
  portal.addUser('buero', 'geheim-passwort-2', 'admin', 'Büro Beispiel');
  einsId = portal.addUser('test.eins', 'pw-eins-12345', 'employee', 'Testperson Eins');
  const c = portal.client();
  assert.equal((await c.login('chef', 'geheim-passwort-1')).status, 200);
  cookie = c.cookie;
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function open(width = 1280) {
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.goto(portal.base + '/admin.html');
  await page.waitForSelector('#view-home a.prog-card');
  await page.click('#nav-employees');
  await page.waitForSelector('#employeeList .employee-row');
  return { context, page, errors };
}
const row = (page, name) => page.locator('#employeeList .employee-row', { has: page.locator('.employee-name', { hasText: name }) });

test('Admin-Zeilen stehen unter den Mitarbeitern, tragen das Schild Admin und haben keine Überstunden', async () => {
  const { context, page, errors } = await open();
  const names = await page.locator('#employeeList .employee-name').allTextContents();
  assert.deepEqual(names, ['Testperson Eins', 'Büro Beispiel', 'Chef Beispiel']);
  const buero = row(page, 'Büro Beispiel');
  assert.match(await buero.locator('[data-col="programs"]').textContent(), /Admin/);
  assert.equal(await buero.locator('button[aria-label^="Überstunden"]').count(), 0);
  assert.equal(await buero.locator('button[aria-label^="Löschen"]').count(), 1, 'anderer Admin lässt sich löschen');
  const chef = row(page, 'Chef Beispiel');
  assert.match(await chef.locator('.employee-username').textContent(), /\(du\)/);
  assert.equal(await chef.locator('button[aria-label^="Löschen"]').count(), 0, 'eigenes Konto ohne Löschen');
  // Ohne Inhaber-Konto hat jeder Admin die Freigabe Personal: Überstunden pflegt man dann in der Akte.
  assert.equal(await row(page, 'Testperson Eins').locator('button[aria-label^="Überstunden"]').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Bearbeiten: Admin ohne Programme, eigenes Konto ohne Zurücksetzen', async () => {
  const { context, page, errors } = await open();
  await row(page, 'Büro Beispiel').locator('button[aria-label^="Bearbeiten"]').click();
  assert.equal(await page.locator('#editProgramsGroup').isVisible(), false, 'Admins dürfen ohnehin alles');
  assert.equal(await page.locator('#resetPwBtn').isVisible(), true);
  await page.click('#editEmpModal .btn-secondary:has-text("Abbrechen")');
  await row(page, 'Chef Beispiel').locator('button[aria-label^="Bearbeiten"]').click();
  assert.equal(await page.locator('#resetPwGroup').isVisible(), false, 'eigenes Passwort unter Mein Passwort');
  await page.click('#editEmpModal .btn-secondary:has-text("Abbrechen")');
  await row(page, 'Testperson Eins').locator('button[aria-label^="Bearbeiten"]').click();
  assert.equal(await page.locator('#editProgramsGroup').isVisible(), false, 'Programme stehen in der Personalakte');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Bearbeiten speichert, schließt das Fenster und zeigt den neuen Namen', async () => {
  const { context, page, errors } = await open();
  await row(page, 'Testperson Eins').locator('button[aria-label^="Bearbeiten"]').click();
  await page.fill('#editName', 'Testperson Eins Neu');
  portal.db.prepare("INSERT INTO user_programs (user_id, program) VALUES (?, 'karten')").run(einsId);
  await page.click('#editEmpModal .btn-primary:has-text("Speichern")');
  await page.waitForSelector('#editEmpModal.hidden', { state: 'attached' });
  await page.waitForSelector('#employeeList .employee-name:has-text("Testperson Eins Neu")');
  assert.equal(portal.db.prepare('SELECT full_name FROM users WHERE id = ?').get(einsId).full_name, 'Testperson Eins Neu');
  assert.deepEqual(portal.db.prepare('SELECT program FROM user_programs WHERE user_id = ?').all(einsId).map(r => r.program), ['karten']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Neu: Admin-Konto anlegen ergibt Einladungslink und Rolle admin', async () => {
  const { context, page, errors } = await open(390);
  await page.click('button:has-text("+ Neu")');
  assert.equal(await page.locator('input[name="newRole"][value="employee"]').isChecked(), true, 'Standard ist Mitarbeiter');
  await page.fill('#newName', 'Neue Admin Person');
  await page.fill('#newUsername', 'neue.admin');
  await page.locator('input[name="newRole"][value="admin"]').check();
  await page.click('#newEmpModal .btn-primary');
  await page.waitForSelector('#inviteModal:not(.hidden)');
  assert.match(await page.locator('#inviteLink').inputValue(), /\/passwort\.html#.+/);
  assert.equal(portal.db.prepare("SELECT role FROM users WHERE username = 'neue.admin'").get().role, 'admin');
  // Beim nächsten Öffnen steht die Auswahl wieder auf Mitarbeiter
  await page.click('#inviteModal .btn-secondary:has-text("Fertig")');
  await page.click('button:has-text("+ Neu")');
  assert.equal(await page.locator('input[name="newRole"][value="employee"]').isChecked(), true);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Zurücksetzen: Nachricht mit dem Link nennt den Benutzernamen', async () => {
  const { context, page, errors } = await open(390);
  await row(page, 'Büro Beispiel').locator('button[aria-label^="Bearbeiten"]').click();
  await page.click('#resetPwBtn');
  await page.waitForSelector('#inviteModal:not(.hidden)');
  const text = decodeURIComponent((await page.locator('#inviteWhatsapp').getAttribute('href')).split('text=')[1]);
  assert.match(text, /zurückgesetzt/);
  assert.match(text, /Dein Benutzername ist buero\./);
  assert.match(text, /\/passwort\.html#.+/);
  assert.deepEqual(errors, []);
  await context.close();
});

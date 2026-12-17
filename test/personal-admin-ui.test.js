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

test('keine eigene Kachel Personal: Mitarbeiter zeigt die Akten nur mit Freigabe, der Hinweis führt in die Liste', async () => {
  const chef = await open('chef');
  assert.equal(await chef.page.locator('a[href="/personal.html"]').count(), 0);
  assert.doesNotMatch(await chef.page.locator('#nav-employees').textContent(), /Personalakten/);
  assert.doesNotMatch(await chef.page.locator('#attentionList').textContent(), /Personalakte/);
  await chef.page.click('#nav-employees');
  await chef.page.waitForSelector('#employeeList .employee-row');
  assert.equal(await chef.page.locator('#employeeList a[href^="/personal.html"]').count(), 0, 'ohne Freigabe keine Akte');
  assert.equal(await chef.page.locator('#employeeList .st-chip').count(), 0);
  assert.equal(await chef.page.locator('#empOnlyHints').count(), 0);
  await chef.context.close();
  const inh = await open('inhaber');
  assert.equal(await inh.page.locator('a[href="/personal.html"]').count(), 0, 'keine Kachel Personal mehr');
  // Der Inhaber sieht die Kachel Stunden schon vor dem Einschalten der Stundenerfassung.
  await inh.page.locator('#nav-stunden').waitFor({ state: 'visible' });
  assert.deepEqual((await inh.page.locator('#teamList .prog-card:visible .prog-title').allInnerTexts()).map(t => t.trim()), ['Mitarbeiter', 'Stunden', 'Codes', 'Ankündigungen', 'Dokumente']);
  assert.match(await inh.page.locator('#nav-employees').textContent(), /Personalakten/);
  assert.match(await inh.page.locator('#attentionList').textContent(), /2 Personalakten offen/);
  await inh.page.locator('#attentionList .att-item', { hasText: 'Personalakten offen' }).click();
  await inh.page.waitForSelector('#view-employees:not(.hidden) #employeeList .employee-row');
  assert.equal(await inh.page.locator('#empOnlyHints').isChecked(), true, 'gleich gefiltert auf Hinweise');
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

test('Mitarbeiterliste mit Freigabe: Stand der Akte, Suche, Akte öffnen und zurück', async () => {
  const { context, page, errors } = await open('inhaber', '/admin.html', 390);
  await page.click('#nav-employees');
  await page.waitForSelector('#employeeList .employee-row .st-chip');
  const max = page.locator('#employeeList .employee-row', { has: page.locator('.employee-name', { hasText: 'Max Muster' }) });
  // Auf einen Blick: Stundenlohn, Führerschein, was in der Akte fehlt, Anmeldung. Überstunden und Programme stehen in der Akte.
  const akteText = await max.locator('[data-col="akte"]').textContent();
  assert.match(akteText, /Personalfragebogen fehlt/);
  assert.match(akteText, /Stundenlohn fehlt/);
  assert.match(akteText, /Beschäftigungsart fehlt/);
  assert.match(await max.locator('[data-col="wage"]').textContent(), /Kein Lohn/);
  assert.match(await max.locator('[data-col="license"]').textContent(), /Keine Angabe/);
  assert.match(await max.locator('[data-col="login"]').textContent(), /Zuletzt angemeldet|Noch nie angemeldet/);
  assert.equal(await max.locator('[data-col="overtime"], [data-col="programs"], button[aria-label^="Überstunden"]').count(), 0);
  await page.fill('#empSearch', 'eri');
  assert.equal(await page.locator('#employeeList .employee-row', { hasText: 'Max Muster' }).count(), 0);
  assert.equal(await page.locator('#employeeList .employee-row', { hasText: 'Erika Beispiel' }).count(), 1);
  await page.fill('#empSearch', '');
  await max.locator(`a[href="/personal.html#${maxId}"]`).click();
  await page.waitForSelector('#akte h2');
  assert.match(await page.locator('#akte h2').textContent(), /Max Muster/);
  await page.click('.pa-back');
  await page.waitForSelector('#view-employees:not(.hidden) #employeeList .employee-row');
  assert.equal(new URL(page.url()).pathname, '/admin.html');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Ganze Zeile öffnet die Akte, Knöpfe in der Zeile tun weiter nur ihre Sache', async () => {
  for (const width of [390, 1280]) {
    const { context, page, errors } = await open('inhaber', '/admin.html', width);
    await page.click('#nav-employees');
    await page.waitForSelector('#employeeList .employee-row .st-chip');
    const max = page.locator('#employeeList .employee-row', { has: page.locator('.employee-name', { hasText: 'Max Muster' }) });
    assert.equal(await max.evaluate(r => getComputedStyle(r).cursor), 'pointer', 'Zeile zeigt, dass sie klickbar ist');
    // Knopf Bearbeiten öffnet nur das Fenster (ohne Programme, die stehen in der Akte), nicht die Akte
    await max.locator('button[aria-label^="Bearbeiten"]').click();
    await page.waitForTimeout(300);
    assert.equal(new URL(page.url()).pathname, '/admin.html');
    assert.equal(await page.locator('#editProgramsGroup').isVisible(), false);
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.querySelectorAll('.modal-overlay').forEach(m => m.classList.add('hidden')));
    // Klick auf eine Stelle der Zeile ohne Link (Spalte Stundenlohn) öffnet die Akte
    await max.locator('[data-col="wage"]').click();
    await page.waitForSelector('#akte h2');
    assert.match(await page.locator('#akte h2').textContent(), /Max Muster/);
    assert.deepEqual(errors, []);
    await context.close();
  }
  // Admin-Zeilen haben keine Akte: nicht klickbar
  const { context, page } = await open('inhaber', '/admin.html', 1280);
  await page.click('#nav-employees');
  await page.waitForSelector('#employeeList .employee-row .st-chip');
  const self = page.locator('#employeeList .employee-row', { hasText: 'Inhaber Beispiel' });
  assert.notEqual(await self.evaluate(r => getComputedStyle(r).cursor), 'pointer');
  await context.close();
});

test('Seite Personal ohne Person führt zur Mitarbeiterliste', async () => {
  const { context, page } = await open('inhaber', '/personal.html');
  await page.waitForSelector('#view-employees:not(.hidden) #employeeList .employee-row');
  assert.equal(new URL(page.url()).pathname, '/admin.html');
  await context.close();
});

test('Akte: Lohn eintragen, Fragebogen hochladen', async () => {
  const { context, page, errors } = await open('inhaber', `/personal.html#${maxId}`, 390);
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

test('Akte: Führerschein nur Ja/Nein und Klassen, ohne Prüfung und Ablauf', async () => {
  const { context, page, errors } = await open('inhaber', `/personal.html#${maxId}`, 390);
  await page.waitForSelector('#secLicense');
  const sec = page.locator('#secLicense');
  assert.doesNotMatch(await sec.innerText(), /Zuletzt geprüft|Heute geprüft|Gültig bis|6 Monate/i);
  assert.equal(await page.locator('#docKind option[value="fuehrerschein"]').count(), 0, 'keine Kopie mehr hochladen');
  assert.equal(await page.locator('#licenseDetails').isVisible(), false, 'ohne Angabe keine Klassen');
  await page.check('#licenseYes');
  assert.equal(await page.locator('#licenseDetails').isVisible(), true);
  await page.check('#secLicense .pa-classes input[value="B"]');
  await page.click('#licenseSave');
  await page.waitForFunction(() => /Gespeichert/.test(document.getElementById('licenseOk').textContent));
  let row = portal.db.prepare('SELECT license_has, license_classes FROM personal_profiles WHERE user_id = ?').get(maxId);
  assert.deepEqual({ ...row }, { license_has: 1, license_classes: '["B"]' });
  await page.check('#licenseNo');
  assert.equal(await page.locator('#licenseDetails').isVisible(), false);
  await page.click('#licenseSave');
  await page.waitForFunction(() => /Gespeichert/.test(document.getElementById('licenseOk').textContent));
  row = portal.db.prepare('SELECT license_has, license_classes FROM personal_profiles WHERE user_id = ?').get(maxId);
  assert.deepEqual({ ...row }, { license_has: 0, license_classes: '[]' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('Liste zeigt Lohn und Führerschein, nachdem sie in der Akte stehen', async () => {
  const P = portal.db;
  P.prepare("INSERT INTO personal_wages (user_id, valid_from, cents, by_name) VALUES (?, '2026-01-01', 1450, 'Test')").run(maxId);
  P.prepare(`INSERT INTO personal_profiles (user_id, license_has, license_classes) VALUES (?, 1, '["B","BE"]')
    ON CONFLICT(user_id) DO UPDATE SET license_has = 1, license_classes = '["B","BE"]'`).run(maxId);
  for (const width of [390, 1280]) {
    const { context, page, errors } = await open('inhaber', '/admin.html', width);
    await page.click('#nav-employees');
    await page.waitForSelector('#employeeList .employee-row .st-chip');
    const max = page.locator('#employeeList .employee-row', { has: page.locator('.employee-name', { hasText: 'Max Muster' }) });
    assert.match(await max.locator('[data-col="wage"]').textContent(), /14,50 €/);
    assert.match(await max.locator('[data-col="license"]').textContent(), /Ja.*B, BE/);
    assert.doesNotMatch(await max.locator('[data-col="akte"]').textContent(), /Stundenlohn fehlt/);
    assert.deepEqual(errors, []);
    await context.close();
  }
  P.prepare('DELETE FROM personal_wages WHERE user_id = ?').run(maxId);
});

test('Akte: kein Notfallkontakt; Programme freischalten und Überstunden pflegen', async () => {
  const { context, page, errors } = await open('inhaber', `/personal.html#${maxId}`, 390);
  await page.waitForSelector('#secPrograms');
  assert.doesNotMatch(await page.locator('#secData').innerText(), /Notfall/i);
  await page.click('#secPrograms label:has(input[data-program="karten"])');
  assert.equal(await page.locator('#secPrograms input[data-program="karten"]').isChecked(), true);
  await page.click('#programsSave');
  await page.waitForFunction(() => /Gespeichert/.test(document.getElementById('programsOk').textContent));
  assert.deepEqual(portal.db.prepare('SELECT program FROM user_programs WHERE user_id = ?').all(maxId).map(r => r.program), ['karten']);
  assert.match(await page.locator('#secOvertime').innerText(), /Noch nicht erfasst/);
  await page.fill('#overtimeHoursAkte', '7,5');
  await page.fill('#overtimeNoteAkte', 'Stand Dezember');
  await page.click('#overtimeSaveAkte');
  await page.waitForFunction(() => /7,5 Std\./.test(document.getElementById('secOvertime').textContent));
  assert.equal(portal.db.prepare('SELECT hours FROM overtime_balances WHERE user_id = ?').get(maxId).hours, 7.5);
  assert.match(await page.locator('#secOvertime').textContent(), /Stand Dezember/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Liste ohne Freigabe Personal: wie bisher mit Überstunden und Programmen, Programme im Fenster Bearbeiten', async () => {
  const { context, page, errors } = await open('chef', '/admin.html', 1280);
  await page.click('#nav-employees');
  await page.waitForSelector('#employeeList .employee-row');
  const heads = (await page.locator('#employeeList .emp-head > *').allTextContents()).map(h => h.trim()).filter(Boolean);
  assert.deepEqual(heads, ['Name', 'Überstunden', 'Programme', 'Anmeldung']);
  const max = page.locator('#employeeList .employee-row', { has: page.locator('.employee-name', { hasText: 'Max Muster' }) });
  assert.equal(await max.locator('[data-col="wage"], [data-col="akte"]').count(), 0, 'kein Lohn ohne Freigabe');
  assert.equal(await max.locator('button[aria-label^="Überstunden"]').count(), 1);
  await max.locator('button[aria-label^="Bearbeiten"]').click();
  assert.equal(await page.locator('#editProgramsGroup').isVisible(), true);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Seite Personal ohne Freigabe: Hinweis statt Daten', async () => {
  const { context, page } = await open('chef', `/personal.html#${maxId}`);
  await page.waitForSelector('#personalRoot .personal-denied');
  assert.equal(await page.locator('#akte').count(), 0);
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

test('Selbst geänderte Angaben: Schild in Liste und Akte, „Gesehen“ nimmt es weg', async () => {
  const id = portal.addUser('geaendert', 'geaendert-pass-1', 'employee', 'Gerd Geändert');
  portal.db.prepare(`INSERT INTO personal_profiles (user_id, street, phone, self_changed, self_changed_at) VALUES (?, 'Neue Straße 5', '0170 1', '["Anschrift","Telefon"]', '2026-12-16 09:30:00')`).run(id);
  const { context, page, errors } = await open('inhaber', '/admin.html', 390, 'light');
  await page.click('#nav-employees');
  await page.waitForSelector('#employeeList .employee-row .st-chip');
  const row = page.locator('#employeeList .employee-row', { has: page.locator('.employee-name', { hasText: 'Gerd Geändert' }) });
  assert.match(await row.locator('[data-col="akte"]').textContent(), /Angaben geändert/);
  await row.locator(`a[href="/personal.html#${id}"]`).click();
  await page.waitForSelector('#selfChange');
  const banner = await page.locator('#selfChange').innerText();
  assert.match(banner, /Anschrift, Telefon/);
  assert.match(banner, /16\.12\.2026/);
  await page.click('#selfChangeSeen');
  await page.waitForSelector('#akte h2');
  await page.waitForFunction(() => !document.getElementById('selfChange'));
  assert.match(await page.locator('.pa-log').textContent(), /Geänderte Angaben gesehen/);
  assert.equal(portal.db.prepare('SELECT self_changed_at FROM personal_profiles WHERE user_id = ?').get(id).self_changed_at, null);
  await page.click('.pa-back');
  await page.waitForSelector('#view-employees:not(.hidden) #employeeList .employee-row');
  const again = page.locator('#employeeList .employee-row', { has: page.locator('.employee-name', { hasText: 'Gerd Geändert' }) });
  assert.doesNotMatch(await again.locator('[data-col="akte"]').textContent(), /Angaben geändert/);
  assert.deepEqual(errors, []);
  await context.close();
});

'use strict';
// „Meine Unterlagen“ für Mitarbeiter: Kachel, Punkte unter „Zu erledigen“, eigene Seite mit Angaben, Lohn und Hochladen.
// Neue Mitarbeiter sehen die Hygienebelehrung, Bestandskräfte nicht. Nur erfundene Personen.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser;
before(async () => {
  portal = await startPortal();
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function open(username, pw, path = '/employee.html', theme = 'dark') {
  const c = portal.client();
  assert.equal((await c.login(username, pw)).status, 200);
  const [name, ...rest] = c.cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }, { name: 'mf_theme', value: theme, url: portal.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(portal.base + path);
  return { context, page, errors };
}
const waitStatus = page => page.waitForFunction(() => document.getElementById('homeStatus').textContent.trim() !== '');

test('Neuer Mitarbeiter: Hygienebelehrung unter Zu erledigen, hochladen, Punkt verschwindet', async () => {
  const id = portal.addUser('neu.eins', 'neu-passwort-12', 'employee', 'Nora Neu');
  portal.db.prepare('UPDATE users SET is_new = 1 WHERE id = ?').run(id);
  const { context, page, errors } = await open('neu.eins', 'neu-passwort-12');
  await waitStatus(page);
  const todo = page.locator('#todoSection');
  assert.match(await todo.innerText(), /Hygienebelehrung machen und hochladen/);
  assert.doesNotMatch(await todo.innerText(), /Personalfragebogen/, 'Fragebogen ist Sache der Admins');
  assert.match(await page.locator('#homeStatus').innerText(), /1 Sache wartet auf dich/i);
  assert.equal(await page.locator('#quickTiles a[href="/unterlagen.html"]').count(), 1);

  await page.locator('#quickTiles a[href="/unterlagen.html"]').click();
  await page.waitForSelector('#meHints');
  assert.match(await page.locator('#meHints').innerText(), /Hygienebelehrung machen und hochladen/);
  assert.match(await page.locator('body').innerText(), /Anschrift, Telefon und E-Mail änderst du selbst/);
  await page.selectOption('#docKind', 'hygiene');
  await page.setInputFiles('#docFile', { name: 'belehrung.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
  await page.click('#docUpload');
  assert.match(await page.locator('#docError').innerText(), /Datum/);
  await page.fill('#docDate', '2026-12-01');
  await page.click('#docUpload');
  await page.waitForFunction(() => /Hygienebelehrung/.test(document.querySelector('#docList').textContent));
  assert.doesNotMatch(await page.locator('#meHints').innerText(), /Hygienebelehrung/);
  assert.equal(portal.db.prepare("SELECT COUNT(*) n FROM personal_docs WHERE user_id = ? AND kind = 'hygiene' AND by_self = 1").get(id).n, 1);

  await page.goto(portal.base + '/employee.html');
  await waitStatus(page);
  assert.doesNotMatch(await page.locator('#todoSection').innerText(), /Hygienebelehrung/);
  assert.match(await page.locator('#homeStatus').innerText(), /Alles erledigt/i);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Bestandskraft: kein Hygiene-Punkt; Seite zeigt Angaben und Lohn, aber keine Notizen', async () => {
  const id = portal.addUser('alt.eins', 'alt-passwort-12', 'employee', 'Albert Alt');
  portal.db.prepare(`INSERT INTO personal_profiles (user_id, city, notes, employment, license_classes) VALUES (?, 'Musterstadt', 'Interne Notiz Beispiel', 'minijob', '["B"]')`).run(id);
  portal.db.prepare("INSERT INTO personal_docs (user_id, kind, stored_name) VALUES (?, 'fragebogen', 'fb.pdf')").run(id);
  portal.db.prepare("INSERT INTO personal_wages (user_id, valid_from, cents, by_name) VALUES (?, '2026-01-01', 1550, 'Admin')").run(id);
  const { context, page, errors } = await open('alt.eins', 'alt-passwort-12', '/employee.html', 'light');
  await waitStatus(page);
  assert.doesNotMatch(await page.locator('#todoSection').innerText(), /Hygienebelehrung/);
  assert.doesNotMatch(await page.locator('#todoSection').innerText(), /Personalfragebogen/);
  await page.goto(portal.base + '/unterlagen.html');
  await page.waitForSelector('#meHints');
  const text = await page.locator('main').innerText();
  assert.doesNotMatch(text, /Personalfragebogen ausfüllen/);
  assert.match(text, /Klassen\s*B/i, 'Führerscheinklassen stehen weiter da');
  assert.match(text, /Vorhanden\s*Ja/i);
  assert.doesNotMatch(text, /Gültig bis/i, 'kein Ablaufdatum mehr');
  assert.doesNotMatch(text, /alle 6 Monate|Führerschein noch nie geprüft|Führerscheinprüfung/, 'keine Meldung zur Führerscheinprüfung');
  assert.match(text, /Musterstadt/);
  assert.match(text, /15,50/);
  assert.match(text, /Minijob/);
  assert.doesNotMatch(text, /Interne Notiz/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Anschrift, Telefon und E-Mail selbst ändern; andere Angaben bleiben fest, kein Notfallkontakt mehr', async () => {
  const id = portal.addUser('selbst.eins', 'selbst-passwort-1', 'employee', 'Sina Selbst');
  portal.db.prepare(`INSERT INTO personal_profiles (user_id, street, zip, city, employment, clothing_size) VALUES (?, 'Alte Gasse 1', '80331', 'Musterstadt', 'minijob', 'M')`).run(id);
  const { context, page, errors } = await open('selbst.eins', 'selbst-passwort-1', '/unterlagen.html');
  await page.waitForSelector('#secContact');
  const main = await page.locator('main').innerText();
  assert.doesNotMatch(main, /Notfallkontakt/);
  assert.match(await page.locator('#secContact').innerText(), /Alte Gasse 1, 80331 Musterstadt/);
  assert.equal(await page.locator('#secContact input').count(), 0, 'erst nach „Ändern“ Felder');
  assert.equal(await page.locator('#secFacts input, #secFacts button').count(), 0, 'Beschäftigung usw. nur lesen');

  await page.click('#contactEdit');
  assert.equal(await page.inputValue('#c_street'), 'Alte Gasse 1');
  await page.click('#contactCancel');
  assert.equal(await page.locator('#secContact input').count(), 0);

  await page.click('#contactEdit');
  await page.fill('#c_street', 'Neue Straße 5');
  await page.fill('#c_phone', '0170 1234567');
  await page.fill('#c_email', 'keine-adresse');
  await page.click('#contactSave');
  await page.waitForSelector('#contactError .alert');
  assert.match(await page.locator('#contactError').innerText(), /E-Mail/);
  await page.fill('#c_email', 'sina@example.org');
  await page.click('#contactSave');
  await page.waitForFunction(() => /Bescheid/.test(document.getElementById('contactOk').textContent));
  const box = await page.locator('#secContact').innerText();
  assert.match(box, /Neue Straße 5, 80331 Musterstadt/);
  assert.match(box, /0170 1234567/);
  assert.match(box, /sina@example\.org/);
  const p = portal.db.prepare('SELECT * FROM personal_profiles WHERE user_id = ?').get(id);
  assert.equal(p.street, 'Neue Straße 5');
  assert.equal(p.employment, 'minijob');
  assert.ok(p.self_changed_at, 'Schild für die Admins');
  assert.deepEqual(errors, []);
  await context.close();
});

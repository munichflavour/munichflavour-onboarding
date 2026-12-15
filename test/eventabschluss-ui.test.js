'use strict';
// Eventabschluss aus Sicht der Mitarbeiter: Startseite, Formular, Entwurf, Abschicken, zweite Abgabe. Nur Testpersonen.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');
const { applySync } = require('../modules/eventabschluss/sync');
const { setMeta } = require('../modules/eventabschluss/schema');

const H = 3600 * 1000;
const iso = ms => new Date(ms).toISOString();
let portal, browser;

before(async () => {
  portal = await startPortal();
  browser = await chromium.launch();
  portal.addUser('max', 'pw-max-123456', 'employee', 'Max Beispiel');
  portal.addUser('lisa', 'pw-lisa-123456', 'employee', 'Lisa Muster');
  portal.addUser('tom', 'pw-tom-123456', 'employee', 'Tom Ohne');
  const now = Date.now();
  applySync(portal.db, {
    crew: [{ id: '7', name: 'Max Beispiel', email: null }, { id: '8', name: 'Lisa Muster', email: null }, { id: '9', name: 'Aushilfe', email: null }],
    projects: [
      { id: '12', number: '1234', name: 'Firmenfeier Test', statusName: 'Bestätigt' },
      { id: '13', number: '1235', name: 'Sommerfest Test', statusName: 'Bestätigt' },
    ],
    assignments: [
      { projectId: '12', crewId: '7', start: iso(now - 8 * H), end: iso(now - 1 * H) },
      { projectId: '12', crewId: '8', start: iso(now - 8 * H), end: iso(now - 2 * H) },
      { projectId: '12', crewId: '9', start: iso(now - 8 * H), end: iso(now - 2 * H) },
      { projectId: '13', crewId: '7', start: iso(now - 1 * H), end: iso(now + 3 * H) },
    ],
  }, now);
  setMeta(portal.db, 'ab', '2000-01-01');
  portal.db.prepare("UPDATE ea_crew SET ignored = 1 WHERE id = '9'").run();
  portal.db.prepare("UPDATE ea_events SET material = ? WHERE project_id = '12'").run(JSON.stringify({ groups: [
    { name: 'Cocktails und Longdrinks', kind: 'gesamt', items: [] }, { name: 'Getränke', kind: 'flaschen', items: ['Bier', 'Spezi'] },
    { name: 'Kaffee', kind: 'pauschal', items: [] }] }));
  portal.app.locals.eventabschlussPush = () => {};
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function pageFor(user, pw, width = 390) {
  const c = portal.client();
  assert.equal((await c.login(user, pw)).status, 200);
  const [name, ...rest] = c.cookie.split('=');
  const context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  return { context, page: await context.newPage() };
}
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('Ohne Rentman-Zuordnung kein Bereich „Deine Events“', async () => {
  const { context, page } = await pageFor('tom', 'pw-tom-123456');
  await page.goto(portal.base + '/employee.html');
  await page.getByRole('heading', { level: 2, name: 'Servus, Tom.' }).waitFor();
  await page.waitForLoadState('networkidle');
  assert.equal(await page.locator('#eaWeekSection').isHidden(), true);
  assert.equal(await page.locator('#eaOpenSection').isHidden(), true);
  await context.close();
});

test('Startseite, Formular mit Entwurf, Abschicken; zweite Person sieht „Schon ausgefüllt“', async () => {
  // Lisa hat die Liste schon offen, bevor Max abschickt.
  const lisa = await pageFor('lisa', 'pw-lisa-123456');
  await lisa.page.goto(portal.base + '/eventabschluss.html?id=12');
  await lisa.page.getByRole('heading', { name: 'Firmenfeier Test' }).waitFor();

  const { context, page } = await pageFor('max', 'pw-max-123456');
  await page.goto(portal.base + '/employee.html');
  const open = page.locator('#eaOpenSection');
  await open.getByText('Firmenfeier Test').waitFor();
  assert.equal(await open.locator('.ea-open').first().evaluate(el => getComputedStyle(el).borderLeftWidth), '4px');
  await open.locator('.ea-open', { hasText: 'Sommerfest Test' }).getByText(/geplantes Ende \d\d:\d\d/).waitFor();
  const week = page.locator('#eaWeekSection');
  await week.getByText('Sommerfest Test').waitFor();
  assert.equal(await week.getByRole('link', { name: 'Abschlussliste ausfüllen' }).count(), 0, 'beide stehen schon oben unter Zu erledigen');
  assert.ok(await noOverflow(page));

  await open.locator('.ea-open', { hasText: 'Firmenfeier Test' }).getByRole('link', { name: 'Jetzt ausfüllen' }).click();
  await page.getByRole('heading', { name: 'Firmenfeier Test' }).waitFor();
  const C = '#n-g-cocktails-und-longdrinks';
  assert.equal(await page.locator(C).getAttribute('inputmode'), 'numeric');
  assert.equal(await page.getByLabel('Cocktails und Longdrinks').count(), 1, 'eine Gesamtzahl je Gruppe');
  assert.equal(await page.locator('#n-f-bier').count(), 1);
  assert.equal(await page.locator('#n-f-wasser').count(), 0, 'nicht gebucht, nicht da');
  await page.getByText('Kaffee: wird pauschal abgerechnet, hier nichts zählen.').waitFor();
  assert.deepEqual(await page.locator('#timeList input[data-field="name"]').evaluateAll(els => els.map(e => e.value)), ['Lisa Muster', 'Max Beispiel'], 'nach Beginn, dann Name, ohne ausgeblendete Person');
  assert.deepEqual(await page.locator('#timeList input[type="time"]').evaluateAll(els => els.map(e => e.value)), ['', '', '', ''], 'Zeiten nicht vorausgefüllt');
  assert.equal(await page.locator('#n-diverse').count(), 0, 'kein Feld Diverse Getränke');
  await page.getByText('Sonstige Getränke', { exact: true }).waitFor();
  // Sonstige Getränke: eine Zeile, weitere über den Knopf; die letzte Zeile bleibt beim Entfernen stehen.
  assert.equal(await page.locator('#otherList .ea-other').count(), 1);
  await page.getByRole('button', { name: 'Weiteres Getränk hinzufügen' }).click();
  assert.equal(await page.locator('#otherList .ea-other').count(), 2);
  await page.getByRole('button', { name: 'Zeile 2 entfernen' }).click();
  await page.getByRole('button', { name: 'Zeile 1 entfernen' }).click();
  assert.equal(await page.locator('#otherList .ea-other').count(), 1);
  await page.locator(C).fill('16a0');
  assert.equal(await page.locator(C).inputValue(), '160', 'nur Ziffern');
  await page.locator('#n-f-bier').fill('24');
  await page.locator('#ol-0').fill('Club Mate');
  await page.locator('#oq-0').fill('3 Flaschen');
  await page.reload();
  await page.getByRole('heading', { name: 'Firmenfeier Test' }).waitFor();
  assert.equal(await page.locator(C).inputValue(), '160', 'Entwurf nach Neuladen');
  assert.equal(await page.locator('#ol-0').inputValue(), 'Club Mate');

  await page.getByRole('button', { name: 'Person hinzufügen' }).click();
  await page.locator('#tn-2').fill('Aushilfe Anna');
  await page.getByLabel('Nein').check();
  await page.getByRole('button', { name: 'Abschlussliste abschicken' }).click();
  await page.getByText('Verbrauch: Bitte bei „Spezi“ eine Zahl eintragen, auch 0.').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'n-f-spezi', 'leeres Pflichtfeld hat den Fokus');
  await page.locator('#n-f-spezi').fill('0');
  await page.getByRole('button', { name: 'Abschlussliste abschicken' }).click();
  await page.getByText('Auftragszeit: Bitte bei jeder Person Ankunft und Abfahrt eintragen.').waitFor();
  for (const [i, a, l] of [[0, '16:00', '22:00'], [1, '16:00', '23:00'], [2, '18:00', '23:00']]) {
    await page.locator(`#ta-${i}`).fill(a); await page.locator(`#tl-${i}`).fill(l);
  }
  assert.match(await page.locator('#th-0').textContent(), /^6:00 h$/);
  assert.equal(await page.locator('#issueBox').isHidden(), true);
  await page.getByLabel('Ja').check();
  assert.equal(await page.locator('#issueBox').isVisible(), true);
  await page.getByLabel('Verlängerte Barzeit').check();
  await page.getByRole('button', { name: 'Abschlussliste abschicken' }).click();
  await page.getByText('Bitte kurz beschreiben, was los war.').waitFor();
  await page.getByLabel('Was war los?').fill('Barzeit um 1 Stunde verlängert');
  assert.ok(await noOverflow(page), 'kein Überlauf bei 390 px');
  await page.getByRole('button', { name: 'Abschlussliste abschicken' }).click();
  await page.getByText('Danach kann nur noch der Admin etwas ändern.').waitFor();
  await page.getByRole('button', { name: 'Abschicken', exact: true }).click();
  await page.waitForURL(/employee\.html$/);
  await page.getByRole('heading', { level: 2, name: 'Servus, Max.' }).waitFor();
  await page.waitForLoadState('networkidle');
  await page.locator('#eaOpenSection').getByText('Sommerfest Test').waitFor();
  assert.equal(await page.locator('#eaOpenSection').getByText('Firmenfeier Test').count(), 0, 'abgeschickte Liste ist weg');
  assert.equal(await page.evaluate(() => localStorage.getItem('ea-entwurf-12')), null);
  const saved = JSON.parse(portal.db.prepare("SELECT data FROM ea_reports WHERE project_id = '12'").get().data);
  assert.deepEqual(saved.counts.map(c => [c.label, c.n]), [['Cocktails und Longdrinks', 160], ['Bier', 24]]);
  assert.equal(saved.diverse, null);
  assert.deepEqual(saved.other, [{ label: 'Club Mate', qty: '3 Flaschen' }]);
  assert.deepEqual(saved.times.map(t => t.arrive), ['16:00', '16:00', '18:00']);
  assert.deepEqual(saved.pauschal, ['Kaffee']);
  assert.deepEqual(saved.times.map(t => t.name), ['Lisa Muster', 'Max Beispiel', 'Aushilfe Anna']);
  assert.deepEqual(saved.issues.list, ['barzeit']);
  await context.close();

  // Lisa schickt jetzt ab und bekommt den Hinweis, ihre Eingaben werden nicht gespeichert.
  await lisa.page.getByLabel('Nein').check();
  for (const k of ['#n-g-cocktails-und-longdrinks', '#n-f-bier', '#n-f-spezi']) await lisa.page.locator(k).fill('0');
  for (const i of [0, 1]) { await lisa.page.locator(`#ta-${i}`).fill('16:00'); await lisa.page.locator(`#tl-${i}`).fill('22:00'); }
  await lisa.page.getByRole('button', { name: 'Abschlussliste abschicken' }).click();
  await lisa.page.getByRole('button', { name: 'Abschicken', exact: true }).click();
  await lisa.page.getByText(/^Schon ausgefüllt von Max Beispiel um \d\d:\d\d\. Deine Eingaben wurden nicht gespeichert\.$/).waitFor();
  await lisa.page.locator('.ea-summary').getByText(/Cocktails und Longdrinks 160 Stück/).waitFor();
  await lisa.context.close();
});

test('Formular am Desktop ohne Überlauf', async () => {
  const { context, page } = await pageFor('max', 'pw-max-123456', 1280);
  await page.goto(portal.base + '/eventabschluss.html?id=13');
  await page.getByRole('heading', { name: 'Sommerfest Test' }).waitFor();
  assert.ok(await noOverflow(page));
  await context.close();
});

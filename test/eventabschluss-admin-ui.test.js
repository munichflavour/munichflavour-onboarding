'use strict';
// Eventabschluss aus Sicht des Admins: Hinweise auf der Startseite, Unterseite, Zusammenfassung, Kopieren, Drucken,
// Wieder öffnen, Ohne Liste schließen, Rentman-Person beim Mitarbeiter. Nur Testpersonen.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');
const { applySync } = require('../modules/eventabschluss/sync');
const { setMeta } = require('../modules/eventabschluss/schema');
const L = require('../modules/eventabschluss/logic');

const H = 3600 * 1000;
const iso = ms => new Date(ms).toISOString();
let portal, browser, maxId, tomId;

before(async () => {
  portal = await startPortal();
  browser = await chromium.launch();
  portal.addUser('chef', 'pw-chef-123456', 'admin', 'Chef Test');
  maxId = portal.addUser('max', 'pw-max-123456', 'employee', 'Max Beispiel');
  portal.addUser('lisa', 'pw-lisa-123456', 'employee', 'Lisa Muster');
  tomId = portal.addUser('tom', 'pw-tom-123456', 'employee', 'Tom Ohne');
  const now = Date.now();
  applySync(portal.db, {
    crew: [{ id: '7', name: 'Max Beispiel', email: null }, { id: '8', name: 'Lisa Muster', email: null }, { id: '9', name: 'Thomas Rentman', email: null }],
    projects: [
      { id: '12', number: '1234', name: 'Firmenfeier Test', statusName: 'Bestätigt' },
      { id: '14', number: '1236', name: 'Altes Fest Test', statusName: 'Bestätigt' },
    ],
    assignments: [
      { projectId: '12', crewId: '7', start: iso(now - 8 * H), end: iso(now - 1 * H) },
      { projectId: '14', crewId: '8', start: iso(now - 80 * H), end: iso(now - 72 * H) },
      { projectId: '14', crewId: '9', start: iso(now - 80 * H), end: iso(now - 72 * H) },
    ],
  }, now);
  setMeta(portal.db, 'ab', '2000-01-01');
  const data = L.validateReport({ counts: { 'g:cocktails': '160' }, other: [],
    times: [{ name: 'Max Beispiel', day: '2026-12-12', arrive: '16:30', leave: '01:15' }], issues: { any: false } }).data;
  L.submitReport(portal.db, '12', data, { id: maxId, name: 'Max Beispiel' }, now);
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function adminPage(width = 1280) {
  const c = portal.client();
  assert.equal((await c.login('chef', 'pw-chef-123456')).status, 200);
  const [name, ...rest] = c.cookie.split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: portal.base });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  page.on('dialog', d => d.accept());
  return { context, page };
}

test('Startseite nennt offene Listen und Personen ohne Konto; Unterseite mit Zusammenfassung, Kopieren, Drucken', async () => {
  const { context, page } = await adminPage();
  await page.goto(portal.base + '/admin.html');
  await page.getByText('1 Abschlussliste offen').waitFor();
  await page.getByText('1 Person aus Rentman ohne App-Konto').waitFor();
  await page.getByText('1 Abschlussliste offen').click();
  const view = page.locator('#view-eventabschluss');
  await view.waitFor();
  await view.getByRole('button', { name: /Altes Fest Test/ }).waitFor();
  await view.getByText('Thomas Rentman', { exact: true }).waitFor();
  await view.getByRole('button', { name: 'Thomas Rentman ausblenden' }).click();
  await view.getByRole('button', { name: 'Thomas Rentman wieder zeigen' }).waitFor();
  await view.getByText('Alle eingeplanten Personen sind zugeordnet.').waitFor();
  assert.equal(portal.db.prepare("SELECT ignored FROM ea_crew WHERE id = '9'").get().ignored, 1);
  await view.getByRole('button', { name: 'Thomas Rentman wieder zeigen' }).click();
  await view.getByRole('button', { name: 'Thomas Rentman ausblenden' }).waitFor();

  await view.getByRole('button', { name: /Firmenfeier Test/ }).click();
  const summary = page.locator('#eaPrint');
  await summary.waitFor();
  const text = await summary.textContent();
  assert.match(text, /^Firmenfeier Test, .*Rentman-Projekt 1234\nAusgefüllt von Max Beispiel/);
  assert.match(text, /Verbrauch: Cocktails 160 Stück/);
  await page.getByRole('button', { name: 'Zusammenfassung kopieren' }).click();
  await page.getByRole('button', { name: 'Kopiert' }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), text);
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await page.getByRole('button', { name: 'Drucken oder als PDF' }).click();
  assert.equal(await page.evaluate(() => window.__printed), 1);

  // Suche bei den eingegangenen
  await page.getByLabel('Eingegangene Listen nach Eventname suchen').fill('xyz');
  await view.getByText('Keine Liste passt zur Suche.').waitFor();
  await page.getByLabel('Eingegangene Listen nach Eventname suchen').fill('firmen');
  await view.locator('[data-ea="12"]').waitFor();

  // Wieder öffnen
  await page.getByRole('button', { name: 'Wieder öffnen' }).click();
  await page.getByText(/Noch nicht ausgefüllt/).waitFor();
  assert.equal(portal.db.prepare("SELECT status FROM ea_reports WHERE project_id = '12'").get().status, 'offen');

  // Ohne Liste schließen (Altes Fest)
  await view.getByRole('button', { name: /Altes Fest Test/ }).click();
  await page.getByRole('button', { name: 'Ohne Liste schließen' }).click();
  await page.getByText('Bitte einen Grund angeben.').waitFor();
  await page.getByLabel('Ohne Liste schließen, Grund').fill('Kunde hat abgesagt');
  await page.getByRole('button', { name: 'Ohne Liste schließen' }).click();
  await page.getByText(/Ohne Liste geschlossen von Chef Test: Kunde hat abgesagt/).waitFor();
  await page.getByLabel('Eingegangene Listen nach Eventname suchen').fill('');
  await view.getByText(/ohne Liste geschlossen: Kunde hat abgesagt/).waitFor();
  await context.close();
});

test('Sprung #eventabschluss=12 öffnet die Liste; Rentman-Person beim Mitarbeiter setzen', async () => {
  const { context, page } = await adminPage(390);
  await page.goto(portal.base + '/admin.html#eventabschluss=12');
  await page.locator('#eaDetail').getByText('Firmenfeier Test').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'kein Überlauf bei 390 px');

  await page.goto(portal.base + '/admin.html');
  await page.locator('#nav-employees').click();
  await page.getByRole('button', { name: 'Bearbeiten: Tom Ohne' }).click();
  const sel = page.locator('#editRentman');
  await sel.locator('option', { hasText: 'Thomas Rentman' }).waitFor({ state: 'attached' });
  assert.equal(await sel.locator('option[value="__test__"]').textContent(), 'Testkonto: alle Events, nichts wird gespeichert');
  assert.equal(await sel.locator('option', { hasText: 'Max Beispiel' }).isDisabled(), true, 'schon vergeben');
  await sel.selectOption({ label: 'Thomas Rentman' });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.locator('#editEmpModal').waitFor({ state: 'hidden' });
  assert.equal(portal.db.prepare('SELECT rentman_crew_id c FROM users WHERE id = ?').get(tomId).c, '9');
  await context.close();
});

test('Rentman-Daten prüfen zeigt die erkannten Getränkegruppen je Event, auch ohne Rentman-Zugang', async () => {
  portal.db.prepare("UPDATE ea_events SET material = ?, material_at = ? WHERE project_id = '12'").run(JSON.stringify({ groups: [], all: [
    { name: 'Cocktails und Longdrinks', kind: 'gesamt', booked: true }, { name: 'Getränke', kind: 'flaschen', booked: true },
    { name: 'Kaffee', kind: 'pauschal', booked: true }, { name: 'Technik', kind: null, booked: true }, { name: 'Smoothies', kind: 'gesamt', booked: false }] }),
  new Date().toISOString());
  const { page, context } = await adminPage(390);
  await page.goto(`${portal.base}/admin.html#eventabschluss`);
  await page.getByRole('button', { name: 'Rentman-Daten prüfen' }).click();
  const diag = page.locator('#eaDiag');
  await diag.getByText('Firmenfeier Test').waitFor();
  const text = await diag.textContent();
  assert.match(text, /Cocktails und Longdrinks: eine Zahl insgesamt/);
  assert.match(text, /Getränke: jede Flasche einzeln/);
  assert.match(text, /Kaffee: pauschal, nicht zählen/);
  assert.match(text, /Technik: kommt nicht in die Liste/);
  assert.match(text, /Smoothies: nicht gebucht/);
  await context.close();
});

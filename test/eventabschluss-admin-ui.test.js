'use strict';
// Eventabschluss aus Sicht des Admins: Hinweise auf der Startseite, Unterseite, Zusammenfassung, Kopieren,
// Wieder öffnen, Ohne Liste schließen. Nur Testpersonen.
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
  const data = L.validateReport({ counts: { ...Object.fromEntries(L.fieldsFor(null).counts.map(c => [c.key, '0'])), 'g:cocktails': '160' }, other: [],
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

test('Startseite nennt offene Listen und Personen ohne Konto; Unterseite mit Zusammenfassung und Kopieren', async () => {
  const { context, page } = await adminPage();
  await page.goto(portal.base + '/admin.html');
  await page.getByText('1 Abschlussliste überfällig').waitFor();
  await page.getByText('1 Person aus Rentman ohne App-Konto').waitFor();
  await page.getByText('1 Rechnung stellen').waitFor();
  // Statusfarben: überfällig rot, zu tun gold
  await page.locator('.att-item.att-urgent', { hasText: '1 Abschlussliste überfällig' }).locator('.st-chip.st-open', { hasText: 'Überfällig' }).waitFor();
  await page.locator('.att-item.att-todo', { hasText: '1 Rechnung stellen' }).locator('.st-chip.st-todo', { hasText: 'Offen' }).waitFor();
  await page.getByText('1 Abschlussliste überfällig').click();
  const view = page.locator('#view-eventabschluss');
  await view.waitFor();
  await view.getByRole('button', { name: /Altes Fest Test/ }).waitFor();
  await view.getByText('Thomas Rentman', { exact: true }).waitFor();
  await view.getByRole('button', { name: 'Thomas Rentman ausblenden' }).click();
  await view.locator('#eaHiddenFold > summary').click();
  await view.getByRole('button', { name: 'Thomas Rentman wieder zeigen' }).waitFor();
  await view.getByText('Alle eingeplanten Personen sind zugeordnet.').waitFor();
  assert.equal(portal.db.prepare("SELECT ignored FROM ea_crew WHERE id = '9'").get().ignored, 1);
  await view.getByRole('button', { name: 'Thomas Rentman wieder zeigen' }).click();
  await view.getByRole('button', { name: 'Thomas Rentman ausblenden' }).waitFor();

  await view.locator('#eaDoneFold > summary').click();
  await view.getByRole('button', { name: /Firmenfeier Test/ }).click();
  const summary = page.locator('#eaSummary');
  await summary.waitFor();
  await summary.getByRole('heading', { name: 'Verbrauch in Stück' }).waitFor();
  const row = summary.locator('.ea-sum-row', { hasText: 'Cocktails' });
  assert.equal(await row.locator('.ea-sum-val').textContent(), '160 Stück');
  await summary.getByText('Ausgefüllt von Max Beispiel', { exact: false }).waitFor();
  await summary.locator('.ea-sum-row', { hasText: 'Max Beispiel' }).getByText('16:30 bis 01:15, 8:45 h').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Drucken oder als PDF' }).count(), 0, 'kein Drucken mehr');
  await page.getByRole('button', { name: 'Zusammenfassung kopieren' }).click();
  await page.getByRole('button', { name: 'Kopiert' }).waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /Verbrauch: Cocktails 160 Stück/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'kein Überlauf');

  // Hinweis Rechnung: in der Liste, auf der Startseite, und als erledigt markieren
  await view.locator('[data-ea="12"].st-row-todo .st-chip.st-todo', { hasText: 'Rechnung offen' }).waitFor();
  await view.locator('#eaOpenHead .st-count', { hasText: '1' }).waitFor();
  await page.getByText('Liste vollständig. Du kannst die Rechnung in Rentman stellen.').waitFor();
  await page.locator('#eaInvoice').click();
  await page.locator('.ea-invoice').getByText(/^Rechnung gestellt von Chef Test am /).waitFor();
  await view.locator('[data-ea="12"]').getByText(/Rechnung gestellt/).waitFor();
  await view.locator('[data-ea="12"].st-row-done .st-chip.st-done', { hasText: 'Erledigt' }).waitFor();
  assert.ok(portal.db.prepare("SELECT invoiced_at FROM ea_reports WHERE project_id = '12'").get().invoiced_at);
  await page.getByRole('button', { name: 'Zurücknehmen' }).click();
  await page.locator('#eaInvoice[data-done="1"]').waitFor();

  // Suche bei den abgeschlossenen
  await page.getByLabel('Abgeschlossene Listen nach Eventname suchen').fill('xyz');
  await view.getByText('Keine Liste passt zur Suche.').waitFor();
  await page.getByLabel('Abgeschlossene Listen nach Eventname suchen').fill('firmen');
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
  await page.getByLabel('Abgeschlossene Listen nach Eventname suchen').fill('');
  await view.getByText(/ohne Liste geschlossen: Kunde hat abgesagt/).waitFor();
  await view.locator('.st-row-none .st-chip.st-none', { hasText: 'Ohne Liste' }).waitFor();
  await context.close();
});

test('Sprung #eventabschluss=12 öffnet die Liste; kein Feld Rentman-Person beim Mitarbeiter', async () => {
  const { context, page } = await adminPage(390);
  await page.goto(portal.base + '/admin.html#eventabschluss=12');
  await page.locator('#eaDetail').getByText('Firmenfeier Test').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'kein Überlauf bei 390 px');

  await page.goto(portal.base + '/admin.html');
  await page.locator('#nav-employees').click();
  await page.getByRole('button', { name: 'Bearbeiten: Tom Ohne' }).click();
  await page.locator('#editEmpModal').waitFor();
  assert.equal(await page.locator('#editRentman').count(), 0, 'kein Feld Rentman-Person');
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

test('Abgeschlossen und Ausgeblendet sind eingeklappt und lassen sich aufklappen', async () => {
  portal.db.prepare("UPDATE ea_crew SET ignored = 1 WHERE id = '9'").run();
  const { context, page } = await adminPage(390);
  await page.goto(`${portal.base}/admin.html#eventabschluss`);
  const view = page.locator('#view-eventabschluss');
  const done = view.locator('details#eaDoneFold');
  await done.waitFor();
  assert.equal(await view.getByText('Eingegangen', { exact: true }).count(), 0, 'alter Name weg');
  await done.locator('summary', { hasText: 'Abgeschlossen' }).waitFor();
  assert.equal(await done.evaluate(d => d.open), false, 'Abgeschlossen eingeklappt');
  assert.equal(await done.locator('.row-list').isVisible(), false, 'Liste verborgen');
  const hidden = view.locator('details#eaHiddenFold');
  assert.equal(await hidden.evaluate(d => d.open), false, 'Ausgeblendet eingeklappt');
  await hidden.locator('summary', { hasText: 'Ausgeblendet (1)' }).waitFor();
  assert.equal(await view.getByRole('button', { name: 'Thomas Rentman wieder zeigen' }).isVisible(), false);

  await done.locator('summary').click();
  await done.locator('.row-list .ea-row').first().waitFor();
  // bleibt beim Suchen und Leeren der Suche offen
  await page.getByLabel('Abgeschlossene Listen nach Eventname suchen').fill('xyz');
  await done.getByText('Keine Liste passt zur Suche.').waitFor();
  await page.getByLabel('Abgeschlossene Listen nach Eventname suchen').fill('');
  await done.locator('.row-list .ea-row').first().waitFor();
  await hidden.locator('summary').click();
  await view.getByRole('button', { name: 'Thomas Rentman wieder zeigen' }).waitFor();
  portal.db.prepare("UPDATE ea_crew SET ignored = 0 WHERE id = '9'").run();
  await context.close();
});

'use strict';
// Mitarbeiter-Startseite aufgeräumt: Status unter dem Gruß („N Dinge warten auf dich“ / „Alles erledigt“), Bereich
// „Zu erledigen“ (Pflicht-Ankündigungen und offene Abschlusslisten, überfällig rot), „Deine Events“ zum Aufklappen
// mit Infos wie beim Admin, aber ohne Interna. Nur Testpersonen und erfundene Daten.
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
  portal.addUser('anna', 'pw-anna-123456', 'employee', 'Anna Probe');
  portal.addUser('bea', 'pw-bea-1234567', 'employee', 'Bea Leer');
  portal.addUser('cara', 'pw-cara-123456', 'employee', 'Cara Probe');
  const now = Date.now();
  applySync(portal.db, {
    crew: [{ id: '21', name: 'Anna Probe', email: null }, { id: '22', name: 'Ben Probe', email: null }, { id: '23', name: 'Cara Probe', email: null }],
    projects: [
      { id: '31', number: '4711', name: 'Gartenfest Probe', statusName: 'Bestätigt' },
      { id: '32', number: '4712', name: 'Hochzeit Probe', statusName: 'Bestätigt' },
      { id: '33', number: '4713', name: 'Sommerfest Probe', statusName: 'Bestätigt' },
    ],
    assignments: [
      { projectId: '31', crewId: '21', start: iso(now - 36 * H), end: iso(now - 30 * H) },
      { projectId: '32', crewId: '21', start: iso(now + 26 * H), end: iso(now + 32 * H) },
      { projectId: '32', crewId: '22', start: iso(now + 25 * H), end: iso(now + 33 * H) },
      { projectId: '33', crewId: '23', start: iso(now - 1 * H), end: iso(now + 4 * H) },
    ],
  }, now);
  setMeta(portal.db, 'ab', '2000-01-01');
  portal.db.prepare(`UPDATE ea_events SET customer_name = 'Erika Beispiel', location_name = 'Schloss Beispiel',
    location_address = 'Am Park 3, 82000 Musterdorf', material = ? WHERE project_id = '32'`)
    .run(JSON.stringify({ groups: [{ name: 'Cocktails', kind: 'gesamt', items: [] }, { name: 'Auftragspauschale', kind: 'pauschal', items: [] }] }));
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
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  return { context, page: await context.newPage() };
}

test('Nichts offen: „Alles erledigt“, kein Bereich „Zu erledigen“', async () => {
  const { context, page } = await pageFor('bea', 'pw-bea-1234567');
  await page.goto(portal.base + '/employee.html');
  await page.locator('#homeStatus', { hasText: 'Alles erledigt' }).waitFor();
  assert.equal(await page.locator('#todoSection').isHidden(), true);
  await context.close();
});

test('Zu erledigen mit Pflicht-Ankündigung und überfälliger Liste, Events mit Infos zum Aufklappen', async () => {
  portal.db.prepare("INSERT INTO announcements (title, body, created_at, requires_confirmation) VALUES ('Neue Kassenregel', 'Bitte lesen.', datetime('now'), 1)").run();
  const { context, page } = await pageFor('anna', 'pw-anna-123456');
  await page.goto(portal.base + '/employee.html');
  await page.locator('#homeStatus', { hasText: '2 Dinge warten auf dich' }).waitFor();
  const todo = page.locator('#todoSection');
  await todo.getByRole('heading', { name: 'Zu erledigen' }).waitFor();
  await todo.getByText('Neue Kassenregel').waitFor();
  const open = todo.locator('.ea-open', { hasText: 'Gartenfest Probe' });
  await open.waitFor();
  assert.match(await open.textContent(), /überfällig/);
  assert.equal(await open.evaluate(el => el.classList.contains('ea-open-urgent')), true, 'überfällig ist rot');
  assert.doesNotMatch(await open.textContent(), /Rentman|4711/, 'keine Projektnummer');

  // Deine Events: Zeile zum Aufklappen, Infos ohne Interna
  const row = page.locator('#eaWeekList details.week-row', { hasText: 'Hochzeit Probe' });
  await row.waitFor();
  assert.equal(await row.evaluate(el => el.open), false);
  await row.locator('summary').click();
  const detail = row.locator('.week-detail');
  await detail.getByText('Erika Beispiel').waitFor();
  await detail.getByText('Schloss Beispiel').waitFor();
  const maps = detail.getByRole('link', { name: 'Am Park 3, 82000 Musterdorf' });
  assert.match(await maps.getAttribute('href'), /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/);
  await detail.getByText('Ben Probe').waitFor();
  await detail.getByText('Cocktails').waitFor();
  const text = await detail.textContent();
  assert.doesNotMatch(text, /Auftragspauschale|ohne App-Konto|4712|Bestätigt/);
  for (const label of ['Deine Zeit', 'Event', 'Kunde', 'Ort', 'Team', 'Getränke']) {
    assert.equal(await detail.locator('dt', { hasText: new RegExp(`^${label}$`) }).count(), 1, label);
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'kein Überlauf bei 390 px');

  // Bestätigen zählt sofort herunter
  await todo.getByRole('button', { name: 'Gelesen und verstanden' }).click();
  await page.locator('#homeStatus', { hasText: '1 Sache wartet auf dich' }).waitFor();
  await context.close();
});

test('Laufendes Event: Abschlussliste schon vor dem geplanten Ende unter Zu erledigen', async () => {
  const { context, page } = await pageFor('cara', 'pw-cara-123456');
  await page.goto(portal.base + '/employee.html');
  const open = page.locator('#todoSection .ea-open', { hasText: 'Sommerfest Probe' });
  await open.waitFor();
  assert.match(await open.textContent(), /geplantes Ende/);
  assert.equal(await open.evaluate(el => el.classList.contains('ea-open-urgent')), false, 'noch nicht überfällig');
  await open.getByRole('link', { name: 'Jetzt ausfüllen' }).click();
  await page.waitForURL(/eventabschluss\.html/);
  await page.getByText('Verbrauch', { exact: false }).first().waitFor();
  assert.equal(await page.getByText('erst am letzten Event-Tag').count(), 0, 'Formular statt Hinweis');
  await context.close();
});

test('Ab 1100 px: Zu erledigen und Events links, Dokumente rechts', async () => {
  const { context, page } = await pageFor('anna', 'pw-anna-123456', 1280);
  await page.goto(portal.base + '/employee.html');
  await page.locator('#eaWeekList details.week-row').first().waitFor();
  await page.locator('#todoSection .ea-open').first().waitFor();
  const box = sel => page.locator(sel).boundingBox();
  const todo = await box('#todoSection'), week = await box('#eaWeekSection'), docs = await box('#browserView'), tiles = await box('#homeView');
  assert.ok(todo.x + todo.width <= docs.x, 'Zu erledigen links der Dokumente');
  assert.ok(Math.abs(week.x - todo.x) < 2, 'Events unter Zu erledigen');
  assert.ok(Math.abs(tiles.x - docs.x) < 2, 'Kacheln rechts über den Dokumenten');
  assert.ok(todo.y < docs.y + 400, 'rechte Spalte beginnt oben');
  await context.close();
});

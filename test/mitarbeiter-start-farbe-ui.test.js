'use strict';
// Mitarbeiter-Startseite mit mehr Leben: Fotokopf, Band in umgekehrter Fläche, goldene Karte „Als Nächstes“.
// Nur Testpersonen und erfundene Daten.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');
const { applySync } = require('../modules/eventabschluss/sync');
const { setMeta } = require('../modules/eventabschluss/schema');

// Zeitpunkt in deutscher Zeit: in `days` Tagen um `hh`:00 Uhr.
function berlin(days, hh) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date(Date.now() + days * 86400000));
  for (let off = -3; off <= 3; off++) {
    const ms = Date.parse(`${day}T${String(hh).padStart(2, '0')}:00:00Z`) + off * 3600000;
    const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    if (`${p.year}-${p.month}-${p.day}` === day && Number(p.hour) === hh) return new Date(ms).toISOString();
  }
  throw new Error('keine Berliner Zeit gefunden');
}

let portal, browser;
before(async () => {
  portal = await startPortal();
  browser = await chromium.launch();
  portal.addUser('nora', 'pw-nora-123456', 'employee', 'Nora Probe');
  portal.addUser('olli', 'pw-olli-123456', 'employee', 'Olli Probe');
  portal.addUser('lea', 'pw-lea-1234567', 'employee', 'lea  probe');   // Schreibweise anders als in Rentman
  portal.db.prepare("INSERT INTO announcements (title, body) VALUES ('Teamessen Probe', 'Bitte zusagen.')").run();
  applySync(portal.db, {
    crew: [{ id: '61', name: 'Nora Probe', email: null }, { id: '62', name: 'Paul Probe', email: null }, { id: '63', name: 'Olli Probe', email: null },
      { id: '64', name: 'Lea Probe', email: null }],
    projects: [
      { id: '71', number: '5001', name: 'Gartenparty Probe', statusName: 'Bestätigt' },
      { id: '72', number: '5002', name: 'Jubiläum Probe', statusName: 'Bestätigt' },
      { id: '73', number: '5003', name: 'Vereinsfeier Probe', statusName: 'Bestätigt' },
      { id: '74', number: '5004', name: 'Nachtparty Probe', statusName: 'Bestätigt' },
      { id: '75', number: '5005', name: 'Abendbar Probe', statusName: 'Bestätigt' },
    ],
    assignments: [
      { projectId: '71', crewId: '61', start: berlin(1, 16), end: berlin(1, 23) },
      { projectId: '71', crewId: '62', start: berlin(1, 15), end: berlin(1, 23) },
      { projectId: '72', crewId: '61', start: berlin(3, 18), end: berlin(3, 22) },
      { projectId: '73', crewId: '63', start: berlin(1, 10), end: berlin(1, 14) },
      // Lea: ein Event ist eben vorbei (über Mitternacht möglich), das nächste beginnt in 3 Stunden
      { projectId: '74', crewId: '64', start: new Date(Date.now() - 5 * 3600000).toISOString(), end: new Date(Date.now() - 3600000).toISOString() },
      { projectId: '75', crewId: '64', start: new Date(Date.now() + 3 * 3600000).toISOString(), end: new Date(Date.now() + 8 * 3600000).toISOString() },
      { projectId: '75', crewId: '62', start: new Date(Date.now() + 3 * 3600000).toISOString(), end: new Date(Date.now() + 8 * 3600000).toISOString() },
    ],
  }, Date.now());
  setMeta(portal.db, 'ab', '2000-01-01');
  portal.db.prepare(`UPDATE ea_events SET customer_name = 'Erika Beispiel', location_name = 'Gasthof Beispiel',
    location_address = 'Dorfstraße 1, 82000 Musterdorf', material = ? WHERE project_id = '71'`)
    .run(JSON.stringify({ groups: [{ name: 'Cocktails', kind: 'gesamt', items: [] }, { name: 'Smoothies', kind: 'gesamt', items: [] }, { name: 'Auftragspauschale', kind: 'pauschal', items: [] }] }));
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function pageFor(user, pw, theme, width = 390) {
  const c = portal.client();
  assert.equal((await c.login(user, pw)).status, 200);
  portal.db.prepare('UPDATE users SET theme = ? WHERE username = ?').run(theme, user);
  const [name, ...rest] = c.cookie.split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }, { name: 'mf_theme', value: theme, url: portal.base }]);
  return { context, page: await context.newPage() };
}

for (const [theme, band] of [['dark', 'rgb(242, 241, 238)'], ['light', 'rgb(13, 13, 13)']]) {
  test(`Fotokopf mit weißer Schrift und Band in umgekehrter Fläche (${theme})`, async () => {
    const { context, page } = await pageFor('nora', 'pw-nora-123456', theme);
    await page.goto(portal.base + '/employee.html');
    await page.locator('#announcementsSection:not(.hidden)').waitFor();
    const head = page.locator('#homeHead');
    assert.equal(await head.evaluate(el => el.classList.contains('home-hero')), true);
    assert.match(await head.evaluate(el => getComputedStyle(el).backgroundImage), /start-bar\.jpg/);
    assert.equal(await page.locator('#helloLine').evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)');
    assert.equal(await page.locator('#homeStatus').evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)');
    const b = page.locator('.home-band');
    assert.equal(await b.locator('#announcementsSection').count(), 1);
    assert.equal(await b.locator('#quickTiles').count(), 1);
    assert.equal(await b.evaluate(el => getComputedStyle(el).backgroundColor), band);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'kein Überlauf bei 390 px');
    await context.close();
  });
}

test('Foto wird ausgeliefert und ist offline vorgemerkt', async () => {
  const res = await fetch(portal.base + '/assets/start-bar.jpg');
  assert.equal(res.status, 200);
  const sw = await (await fetch(portal.base + '/sw.js')).text();
  assert.match(sw, /'\/assets\/start-bar\.jpg'/);
});

for (const theme of ['dark', 'light']) {
  test(`Goldene Karte „Als Nächstes“ mit dem nächsten Event (${theme})`, async () => {
    const { context, page } = await pageFor('nora', 'pw-nora-123456', theme);
    await page.goto(portal.base + '/employee.html');
    const card = page.locator('#eaWeekSection .ea-next');
    await card.waitFor();
    const text = await card.innerText();
    for (const t of ['Als Nächstes', 'Morgen', '16:00', 'Gartenparty Probe', 'Gasthof Beispiel', 'Dorfstraße 1, 82000 Musterdorf',
      'Mit Paul Probe', 'Erika Beispiel', 'Cocktails, Smoothies', '23:00 Uhr']) assert.ok(text.includes(t) || text.toUpperCase().includes(t.toUpperCase()), t);
    assert.doesNotMatch(text, /Nora Probe|Auftragspauschale|5001|undefined|null/);
    const route = card.getByRole('link', { name: 'Route öffnen' });
    assert.equal(await route.getAttribute('href'), 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('Dorfstraße 1, 82000 Musterdorf'));
    assert.equal(await card.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(243, 188, 102)');
    assert.equal(await card.evaluate(el => getComputedStyle(el).color), 'rgb(13, 13, 13)');
    // Der Rest der Woche bleibt als Zeile darunter, das nächste Event nicht doppelt
    const rows = page.locator('#eaWeekList details.week-row');
    assert.equal(await rows.count(), 1);
    assert.match(await rows.first().innerText(), /Jubiläum Probe/);
    await rows.first().locator('summary').click();
    await rows.first().locator('.week-detail dt', { hasText: /^Deine Zeit$/ }).waitFor();
    assert.equal(await page.locator('#eaWeekSection .ea-empty').count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'kein Überlauf bei 390 px');
    await context.close();
  });
}

test('Karte ohne Anschrift: kein „Route öffnen“, „Nur du“, Getränke noch nicht bekannt, kein Leertext', async () => {
  const { context, page } = await pageFor('olli', 'pw-olli-123456', 'dark');
  await page.goto(portal.base + '/employee.html');
  const card = page.locator('#eaWeekSection .ea-next');
  await card.waitFor();
  const text = await card.innerText();
  assert.match(text, /Vereinsfeier Probe/);
  assert.match(text, /Nur du/i);
  assert.match(text, /Noch nicht bekannt/i);
  assert.doesNotMatch(text, /undefined|null|\bKunde\b|\bOrt\b/i);
  assert.equal(await card.getByRole('link', { name: 'Route öffnen' }).count(), 0);
  assert.equal(await page.locator('#eaWeekList details.week-row').count(), 0);
  assert.equal(await page.locator('#eaWeekSection .ea-empty').count(), 0);
  await context.close();
});

test('Karte zeigt das nächste noch nicht beendete Event und nie die Person selbst im Team', async () => {
  const { context, page } = await pageFor('lea', 'pw-lea-1234567', 'dark');
  await page.goto(portal.base + '/employee.html');
  const card = page.locator('#eaWeekSection .ea-next');
  await card.waitFor();
  const text = await card.innerText();
  assert.match(text, /Abendbar Probe/);
  assert.doesNotMatch(text, /Nachtparty Probe/, 'ein vorbeies Event ist nicht „Als Nächstes“');
  assert.match(text, /Mit Paul Probe/);
  assert.doesNotMatch(text, /Lea Probe/i, 'eigener Name fehlt auch bei anderer Schreibweise');
  await context.close();
});

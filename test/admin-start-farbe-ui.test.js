'use strict';
// Admin-Startseite mit mehr Leben: Fotokopf, goldene Schnellaktionen und „Als Nächstes“:
// ein Event als große goldene Karte, mehrere am selben Tag als einzelne goldene Kacheln, mehrtägige mit „Tag X von N“.
// Nur Testpersonen und erfundene Daten.
const { test, after } = require('node:test');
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
const iso = ms => new Date(ms).toISOString();

let portal, browser;
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

// Ein Portal je Testlauf; ein neuer Stand sagt alle bisherigen Events ab.
async function setup(projects, assignments) {
  if (!portal) {
    portal = await startPortal();
    portal.addUser('chef', 'pw-chef-123456', 'admin', 'Max Muster');
    portal.addUser('anna', 'pw-anna-123456', 'employee', 'Anna Probe');
    setMeta(portal.db, 'ab', '2000-01-01');
  }
  portal.db.prepare('UPDATE ea_events SET cancelled = 1').run();
  applySync(portal.db, { crew: [{ id: '1', name: 'Anna Probe' }, { id: '2', name: 'Tom Probe' }, { id: '3', name: 'Lena Neu' }],
    projects: projects.map(([id, number, name]) => ({ id, number, name, statusName: 'Bestätigt' })),
    assignments: assignments.map(([projectId, crewId, start, end]) => ({ projectId, crewId, start, end })) }, Date.now());
  return portal;
}

async function open(_portal, theme, width) {
  browser = browser || await chromium.launch();
  const c = portal.client();
  assert.equal((await c.login('chef', 'pw-chef-123456')).status, 200);
  portal.db.prepare('UPDATE users SET theme = ? WHERE username = ?').run(theme, 'chef');
  const [name, ...rest] = c.cookie.split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }, { name: 'mf_theme', value: theme, url: portal.base }]);
  const page = await context.newPage();
  await page.goto(portal.base + '/admin.html');
  await page.locator('#weekNext .ea-next').first().waitFor();
  return { context, page };
}

let parallel;
async function parallelPortal() {
  if (parallel) return parallel;
  parallel = await setup(
    [['11', '7001', 'Messeempfang Probe'], ['12', '7002', 'Sommerhochzeit Probe'], ['13', '7003', 'Winterfestival Probe'], ['14', '7004', 'Jubiläum Probe']],
    [['11', '2', berlin(1, 11), berlin(1, 17)],
      ['12', '1', berlin(1, 15), berlin(1, 23)], ['12', '3', berlin(1, 16), berlin(1, 23)],
      ['13', '1', berlin(1, 12), berlin(1, 22)], ['13', '1', berlin(2, 12), berlin(2, 22)], ['13', '2', berlin(3, 12), berlin(3, 22)],
      ['14', '1', berlin(4, 18), berlin(4, 23)]]);
  parallel.db.prepare(`UPDATE ea_events SET customer_name = 'Messe Demohausen GmbH', location_name = 'Messehalle 3',
    location_address = 'Messeplatz 1, 80000 München' WHERE project_id = '11'`).run();
  return parallel;
}

test('Mehrere Events am selben Tag: einzelne goldene Kacheln nach Startzeit, Liste ohne diese Events', async () => {
  const { context, page } = await open(await parallelPortal(), 'dark', 390);
  try {
    const group = page.locator('#weekNext .ea-next-group');
    assert.match(await group.locator('.ea-next-when').innerText(), /morgen/i);
    assert.match(await group.locator('.ea-next-count').innerText(), /3 events/i);
    const tiles = group.locator('.ea-next-tile');
    assert.equal(await tiles.count(), 3);
    assert.deepEqual(await tiles.locator('.ea-next-evtime').allInnerTexts(), ['11:00', '12:00', '15:00']);
    assert.deepEqual(await tiles.locator('.ea-next-name').allInnerTexts(), ['Messeempfang Probe', 'Winterfestival Probe', 'Sommerhochzeit Probe']);
    const first = await tiles.nth(0).innerText();
    assert.match(first, /bis 17:00/);
    assert.match(first, /Projekt 7001, Messe Demohausen GmbH/i);
    assert.match(first, /1 ohne App-Konto: Tom Probe/);
    assert.equal(await tiles.nth(0).locator('a[href*="maps"]').count(), 1, 'Route nur mit Anschrift');
    assert.equal(await tiles.nth(2).locator('a[href*="maps"]').count(), 0);
    const multi = await tiles.nth(1).innerText();
    assert.match(multi, /Tag 1 von 3/i);
    assert.match(multi, /1 Person an dem Tag: Anna Probe/);
    assert.doesNotMatch(multi, /Tom Probe/, 'Team nur von diesem Tag');
    assert.deepEqual(await page.locator('#weekList .week-name').allInnerTexts(), ['Jubiläum Probe']);
    // Kacheln sind voneinander abgesetzt
    const [a, b] = [await tiles.nth(0).boundingBox(), await tiles.nth(1).boundingBox()];
    assert.ok(b.y - (a.y + a.height) >= 8, 'Abstand zwischen den Kacheln');
  } finally { await context.close(); }
});

for (const [theme, groupBg] of [['dark', 'rgb(13, 13, 13)'], ['light', 'rgba(0, 0, 0, 0)']]) {
  test(`Fotokopf, Band, goldene Schnellaktionen und Kacheln (${theme})`, async () => {
    const { context, page } = await open(await parallelPortal(), theme, 1280);
    try {
      const head = page.locator('#view-home > .page-head');
      assert.equal(await head.evaluate(el => el.classList.contains('home-hero')), true);
      assert.match(await head.evaluate(el => getComputedStyle(el).backgroundImage), /start-bar\.jpg/);
      assert.equal(await page.locator('#helloLine').evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)');
      assert.equal(await page.locator('#homeTitle').evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)');
      // Events, Team und Controlling in der Fläche der gewählten Ansicht (kein umgekehrtes Band)
      const col = page.locator('#view-home > .home-col').nth(1);
      assert.equal(await col.evaluate(el => el.classList.contains('home-band')), false);
      assert.equal(await col.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
      assert.equal(await page.locator('#eventsTitle').evaluate(el => getComputedStyle(el).color), theme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(13, 13, 13)');
      assert.deepEqual(await page.locator('.quick-btn span').allTextContents(), ['Belege scannen', 'Ankündigung schreiben'],
        'Mitarbeiter anlegen gehört nicht zu den Schnellaktionen');
      assert.equal(await page.locator('.quick-btn svg').first().evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(243, 188, 102)');
      assert.equal(await page.locator('.ea-next-group').evaluate(el => getComputedStyle(el).backgroundColor), groupBg,
        'im Dunkeln schwarze Fläche, im Hellen keine');
      assert.equal(await page.locator('.ea-next-tile').first().evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(243, 188, 102)');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      assert.equal(overflow, false);
    } finally { await context.close(); }
  });
}

test('Ein Event: große goldene Karte; mehrtägig und heute laufend mit „Tag 2 von 3“', async () => {
  const todayStart = Math.max(Date.parse(berlin(0, 0)) + 60000, Date.now() - 3600000);
  const portal = await setup([['21', '8001', 'Stadtfest Probe'], ['22', '8002', 'Firmenfeier Probe']],
    [['21', '1', berlin(-1, 12), berlin(-1, 22)], ['21', '1', iso(todayStart), iso(Date.now() + 2 * 3600000)],
      ['21', '2', iso(todayStart), iso(Date.now() + 2 * 3600000)], ['21', '3', berlin(1, 12), berlin(1, 22)],
      ['22', '1', berlin(3, 18), berlin(3, 23)]]);
  portal.db.prepare(`UPDATE ea_events SET customer_name = 'Stadt Demohausen', location_name = 'Marktplatz',
    location_address = 'Marktplatz 1, 80000 München', material = ? WHERE project_id = '21'`)
    .run(JSON.stringify({ groups: [{ name: 'Glühwein', kind: 'gesamt', items: [] }, { name: 'Auftragspauschale', kind: 'pauschal', items: [] }] }));
  const { context, page } = await open(portal, 'light', 390);
  try {
    assert.equal(await page.locator('#weekNext .ea-next-group').count(), 0);
    const card = page.locator('#weekNext .ea-next');
    assert.equal(await card.count(), 1);
    const text = await card.innerText();
    assert.match(text, /heute/i);
    assert.match(text, /Stadtfest Probe/);
    assert.match(text, /Tag 2 von 3/i);
    assert.match(text, /Projekt 8001, Bestätigt/i);
    assert.match(text, /2 Personen an dem Tag: Anna Probe, Tom Probe/);
    assert.doesNotMatch(text, /Lena Neu/);
    assert.match(text, /Stadt Demohausen/);
    assert.match(text, /Glühwein/);
    assert.doesNotMatch(text, /pauschale|undefined|null/i);
    assert.match(text, /\(an dem Tag\)/);
    assert.equal(await card.locator('a[href*="maps"]').count(), 1);
    assert.deepEqual(await page.locator('#weekList .week-name').allInnerTexts(), ['Firmenfeier Probe']);
  } finally { await context.close(); }
});

// Feste Uhrzeit über nextDayEvents(events, nowMs) direkt im Browser (Winterzeit: Berlin = UTC + 1)
test('Vorbei ist vorbei: beendete Schicht von heute zählt nicht; Nachtschicht seit gestern als „seit gestern“', async () => {
  const { context, page } = await open(await parallelPortal(), 'dark', 390);
  try {
    const r = await page.evaluate(() => {
      const now = Date.parse('2030-01-15T14:00:00Z'); // 15:00 in Berlin
      const ev = (id, shifts) => ({ projectId: id, name: id, start: shifts[0][0], end: shifts[shifts.length - 1][1],
        shifts: shifts.map(([start, end]) => ({ name: 'P', start, end, hasAccount: true })) });
      const a = nextDayEvents([
        ev('A', [['2030-01-15T07:00:00Z', '2030-01-15T09:00:00Z'], ['2030-01-16T07:00:00Z', '2030-01-16T09:00:00Z']]),
        ev('C', [['2030-01-15T13:00:00Z', '2030-01-15T17:00:00Z']]),
        ev('D', [['2030-01-15T07:00:00Z', '2030-01-15T09:00:00Z'], ['2030-01-15T17:00:00Z', '2030-01-15T21:00:00Z']]),
      ], now);
      const night = nextDayEvents([ev('N', [['2030-01-14T19:00:00Z', '2030-01-15T01:00:00Z']])], Date.parse('2030-01-15T00:00:00Z'));
      return { label: a.label, ids: a.list.map(x => x.ev.projectId), dStart: a.list.find(x => x.ev.projectId === 'D').start,
        nightLabel: night.label, nightSince: night.list[0].since };
    });
    assert.equal(r.label, 'Heute');
    assert.deepEqual(r.ids, ['C', 'D'], 'A ist heute vorbei und kommt erst morgen dran');
    assert.equal(r.dStart, '2030-01-15T17:00:00Z', 'Startzeit der nächsten, nicht der beendeten Schicht');
    assert.equal(r.nightLabel, 'Heute');
    assert.equal(r.nightSince, true);
    // Karte zeigt „seit gestern“ statt einer Startzeit, die nach heute Abend aussieht
    await page.evaluate(() => renderWeekNext(nextDayEvents([{ projectId: 'N', name: 'Nachtbar Probe', number: '1', status: 'Bestätigt',
      start: '2030-01-14T19:00:00Z', end: '2030-01-15T01:00:00Z', crew: [], material: [],
      shifts: [{ name: 'P', start: '2030-01-14T19:00:00Z', end: '2030-01-15T01:00:00Z', hasAccount: true }] }], Date.parse('2030-01-15T00:00:00Z'))));
    assert.match(await page.locator('#weekNext .ea-next').innerText(), /seit gestern/i);
  } finally { await context.close(); }
});

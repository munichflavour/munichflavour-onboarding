'use strict';
// Verfügbarkeiten: Kachel für alle Admins und Unterseite mit den Antworten auf Anfragen aus Rentman je Projekt und Tag.
// Keine Absagen, keine Übertragung nach Rentman mehr. Nur erfundene Personen und Projekte.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

const H = 3600000, DAY = 24 * H;
const iso = ms => new Date(ms).toISOString();
const SHOTS = process.env.EINSATZ_SHOTS || null;   // Ordner für Bildschirmfotos zum Ansehen (optional)
let P, browser, cookie;
const T0 = Date.now();

before(async () => {
  P = await startPortal();
  P.addUser('chef', 'pw-chef-123456', 'admin', 'Chef Beispiel');
  const maxId = P.addUser('max', 'pw-max-123456', 'employee', 'Max Beispiel');
  const lisaId = P.addUser('lisa', 'pw-lisa-123456', 'employee', 'Lisa Muster');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE id = ?").run(maxId);
  P.db.prepare("UPDATE users SET rentman_crew_id = '8' WHERE id = ?").run(lisaId);
  P.db.prepare("INSERT INTO ea_crew (id, name) VALUES ('7', 'Max Beispiel'), ('8', 'Lisa Muster'), ('9', 'Tom Ohnekonto')").run();
  P.app.locals.einsatzRentman = { fetchInvitations: async () => [] };
  // Zweitägige Anfrage: Max hat in der Testphase in der App geantwortet (Tag 1 ja, Tag 2 nein), Tom in Rentman ja, Lisa offen.
  const start = Date.parse('2030-06-08T08:00:00Z'), end = Date.parse('2030-06-09T20:00:00Z');
  for (const [id, crew, ans] of [['901', '7', null], ['902', '9', 'yes'], ['903', '8', null]]) {
    P.db.prepare(`INSERT INTO ei_invitations (id, crew_id, start, end, expiration, project_id, project_name, project_number, function_name, rentman_answer, first_seen, last_seen)
      VALUES (?, ?, ?, ?, ?, '801', 'Sommerfest Beispiel', '2027-801', 'Barkeeper', ?, 'x', 'x')`).run(id, crew, iso(start), iso(end), iso(start - DAY), ans);
  }
  P.db.prepare(`INSERT INTO ei_answers (invitation_id, user_id, day, start, end, answer, note, answered_at) VALUES
    ('901', ?, '2030-06-08', 'a', 'b', 'yes', 'Erst ab 12 Uhr', ?), ('901', ?, '2030-06-09', 'a', 'b', 'no', 'Erst ab 12 Uhr', ?)`)
    .run(maxId, iso(T0), maxId, iso(T0));
  // Anfrage ohne Projekt (Rentman gibt bei Verfügbarkeiten oft keine Funktion mit)
  P.db.prepare(`INSERT INTO ei_invitations (id, crew_id, start, end, first_seen, last_seen) VALUES ('904', '8', ?, ?, 'x', 'x')`)
    .run(iso(start + 7 * DAY), iso(start + 7 * DAY + 8 * H));
  const c = P.client();
  assert.equal((await c.login('chef', 'pw-chef-123456')).status, 200);
  cookie = c.cookie;
  browser = await chromium.launch();
});
after(async () => { if (browser) await browser.close(); if (P) await P.close(); });

async function open(theme, width, hash = '') {
  P.db.prepare("UPDATE users SET theme = ? WHERE username = 'chef'").run(theme);
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: P.base }, { name: 'mf_theme', value: theme, url: P.base }]);
  const page = await context.newPage();
  await page.goto(P.base + '/admin.html' + hash);
  return { context, page };
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

test('Startseite: Kachel für alle Admins nach den Eventabschlüssen, keine Hinweise zu Absagen', async () => {
  const { context, page } = await open('dark', 390);
  try {
    await page.locator('#homeTitle').filter({ hasText: /Alles erledigt|wartet|warten/ }).waitFor();
    const tiles = await page.locator('#eventsList .prog-card .prog-title').allInnerTexts();
    assert.deepEqual(tiles.slice(0, 2), ['Eventabschlüsse', 'Verfügbarkeiten']);
    const att = await page.locator('#attentionList').innerText();
    assert.doesNotMatch(att, /Absage|übertragen|Verfügbarkeiten/);
    await shot(page, 'start-dunkel-390');
    await page.locator('#nav-verfuegbarkeiten').click();
    await page.locator('#view-verfuegbarkeiten').waitFor({ state: 'visible' });
    await page.locator('.ei-project').first().waitFor();
  } finally { await context.close(); }
});

test('Unterseite: Zähler je Tag, Herkunft der Antwort, ohne Projekt, kein Prüfknopf für andere Admins', async () => {
  const { context, page } = await open('light', 1280, '#verfuegbarkeiten');
  try {
    const proj = page.locator('.ei-project', { hasText: 'Sommerfest Beispiel' });
    await proj.waitFor();
    assert.match(await proj.innerText(), /1 kann, 0 nicht, 2 offen|2 können/);
    await proj.locator('summary').click();
    const text = await proj.innerText();
    assert.match(text, /Tom Ohnekonto/);
    assert.match(text, /in Rentman/);
    assert.match(text, /in der App \(Testphase\)/);
    assert.match(text, /Erst ab 12 Uhr/);
    assert.match(text, /2 können, 0 nicht, 1 offen/);   // erster Tag: Max (App) und Tom (Rentman)
    assert.match(text, /1 kann, 1 nicht, 1 offen/);      // zweiter Tag
    assert.doesNotMatch(text, /Erneut versuchen|nicht übertragen/);
    const all = await page.locator('#eiContent').innerText();
    assert.doesNotMatch(all, /Absage|Testphase:/);
    await page.locator('.ei-project', { hasText: 'Ohne Projekt' }).waitFor();
    assert.equal(await page.locator('#eiOwnerCheck').isHidden(), true);
    await shot(page, 'verfuegbarkeiten-offen-hell-1280');
  } finally { await context.close(); }
});

test('Ansicht dunkel 390 und hell 390 ohne Überlauf', async () => {
  for (const theme of ['dark', 'light']) {
    const { context, page } = await open(theme, 390, '#verfuegbarkeiten');
    try {
      await page.locator('.ei-project').first().waitFor();
      await page.locator('.ei-project summary').first().click();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const wide = await page.evaluate(() => [...document.querySelectorAll('body *')]
        .filter(e => e.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5)
        .slice(0, 5).map(e => `${e.tagName}.${e.className}`).join(' | '));
      assert.ok(overflow <= 0, `waagrechter Überlauf ${overflow}px bei ${theme}: ${wide}`);
      await shot(page, `verfuegbarkeiten-${theme}-390`);
    } finally { await context.close(); }
  }
});

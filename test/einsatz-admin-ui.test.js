'use strict';
// Einsätze: Admin-Unterseite „Verfügbarkeiten“ und Hinweise auf der Admin-Startseite (Absagen entscheiden, in Rentman
// austragen, Übertragungsfehler). Nur erfundene Personen, Projekte und Gründe.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

const H = 3600000, DAY = 24 * H;
const iso = ms => new Date(ms).toISOString();
const SHOTS = process.env.EINSATZ_SHOTS || null;   // Ordner für Bildschirmfotos zum Ansehen (optional)
let P, browser, cookie, maxId;
const T0 = Date.now();
const S1 = T0 + 10 * DAY, S2 = T0 + 60 * H, S3 = T0 + 20 * DAY;

before(async () => {
  P = await startPortal();
  P.addUser('chef', 'pw-chef-123456', 'admin', 'Chef Beispiel');
  maxId = P.addUser('max', 'pw-max-123456', 'employee', 'Max Beispiel');
  const lisaId = P.addUser('lisa', 'pw-lisa-123456', 'employee', 'Lisa Muster');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE id = ?").run(maxId);
  P.db.prepare("UPDATE users SET rentman_crew_id = '8' WHERE id = ?").run(lisaId);
  P.db.prepare("INSERT INTO user_programs (user_id, program) VALUES (?, 'einsatz')").run(maxId);
  P.db.prepare("INSERT INTO ea_crew (id, name) VALUES ('7', 'Max Beispiel'), ('8', 'Lisa Muster'), ('9', 'Tom Ohnekonto')").run();
  P.app.locals.einsatzRentman = { fetchInvitations: async () => [], listAvailability: async () => [],
    createAvailability: async () => ({ id: '700' }), updateAvailability: async () => {}, deleteAvailability: async () => {} };
  P.app.locals.einsatzPush = () => {};
  const ev = (id, name, start) => P.db.prepare(`INSERT INTO ea_events (project_id, number, name, status_name, confirmed_seen, cancelled, gone, first_start, last_start, last_end)
    VALUES (?, ?, ?, 'Bestätigt', 1, 0, 0, ?, ?, ?)`).run(id, '2027-' + id, name, iso(start), iso(start), iso(start + 8 * H));
  ev('801', 'Sommerfest Beispiel', S1); ev('802', 'Firmenfeier Muster', S2); ev('803', 'Hochzeit Beispiel', S3);
  for (const [p, s] of [['801', S1], ['802', S2], ['803', S3]]) {
    P.db.prepare("INSERT INTO ea_assignments (project_id, crew_id, start, end) VALUES (?, '7', ?, ?)").run(p, iso(s), iso(s + 8 * H));
  }
  const cancel = (p, s, state) => P.db.prepare(`INSERT INTO ei_cancellations (project_id, crew_id, user_id, start, end, reason, state, created_at, decided_at)
    VALUES (?, '7', ?, ?, ?, 'Erfundener Grund: Prüfung an der Uni', ?, ?, ?)`).run(p, maxId, iso(s), iso(s + 8 * H), state, iso(T0), state === 'angefragt' ? null : iso(T0));
  cancel('801', S1, 'angefragt'); cancel('802', S2, 'angefragt'); cancel('803', S3, 'bestaetigt');
  // Zweitägige Verfügbarkeitsanfrage zu 801: Max in der App (Tag 1 ja, Tag 2 nein), Tom in Rentman ja, Lisa offen.
  const start = Date.parse('2030-06-08T08:00:00Z'), end = Date.parse('2030-06-09T20:00:00Z');
  for (const [id, crew, ans] of [['901', '7', null], ['902', '9', 'yes'], ['903', '8', null]]) {
    P.db.prepare(`INSERT INTO ei_invitations (id, crew_id, start, end, expiration, project_id, project_name, project_number, function_name, rentman_answer, first_seen, last_seen)
      VALUES (?, ?, ?, ?, ?, '801', 'Sommerfest Beispiel', '2027-801', 'Barkeeper', ?, 'x', 'x')`).run(id, crew, iso(start), iso(end), iso(start - DAY), ans);
  }
  const avail = state => Number(P.db.prepare(`INSERT INTO ei_avail (crew_id, start, end, status, remark, state, tries, updated_at) VALUES ('7', 'a', 'b', 'B', 'Über die Munich-Flavour-App', ?, 1, 'x')`).run(state).lastInsertRowid);
  P.db.prepare(`INSERT INTO ei_answers (invitation_id, user_id, day, start, end, answer, note, answered_at, avail_id) VALUES
    ('901', ?, '2030-06-08', 'a', 'b', 'yes', 'Erst ab 12 Uhr', ?, ?), ('901', ?, '2030-06-09', 'a', 'b', 'no', 'Erst ab 12 Uhr', ?, ?)`)
    .run(maxId, iso(T0), avail('ok'), maxId, iso(T0), avail('error'));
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

test('Zähler für die Startseite', async () => {
  const c = P.client();
  await c.login('chef', 'pw-chef-123456');
  const r = await c.call('GET', '/api/admin/einsatz/count');
  assert.deepEqual(r.json, { decide: 2, decideUrgent: 1, clear: 1, writeErrors: 1, active: true });
});

test('Startseite: Hinweise, Kachel und Sprung zur Unterseite', async () => {
  const { context, page } = await open('dark', 390);
  try {
    const att = page.locator('#attentionList .att-item');
    await att.filter({ hasText: '2 Absagen zu entscheiden' }).waitFor();
    assert.match(await att.filter({ hasText: '2 Absagen zu entscheiden' }).getAttribute('class'), /att-urgent/);
    await att.filter({ hasText: '1 Absage in Rentman austragen und neu einplanen' }).waitFor();
    await att.filter({ hasText: '1 Eintrag nicht an Rentman übertragen' }).waitFor();
    const tiles = await page.locator('#eventsList .prog-card .prog-title').allInnerTexts();
    assert.deepEqual(tiles.slice(0, 2), ['Eventabschlüsse', 'Verfügbarkeiten']);
    await shot(page, 'start-dunkel-390');
    await att.filter({ hasText: '2 Absagen zu entscheiden' }).click();
    await page.locator('#view-verfuegbarkeiten').waitFor({ state: 'visible' });
    await page.locator('.ei-cancel').first().waitFor();
  } finally { await context.close(); }
});

test('Unterseite: Absage bestätigen, Zähler je Tag, ohne Projekt, kein Prüfknopf für andere Admins', async () => {
  const { context, page } = await open('light', 1280, '#verfuegbarkeiten');
  try {
    await page.locator('#view-verfuegbarkeiten').waitFor({ state: 'visible' });
    const card = page.locator('.ei-cancel', { hasText: 'Sommerfest Beispiel' });
    await card.waitFor();
    assert.match(await card.innerText(), /Max Beispiel/);
    assert.match(await card.innerText(), /Erfundener Grund: Prüfung an der Uni/);
    assert.match(await card.innerText(), /Tom Ohnekonto/);   // Vorschlag: hat in Rentman zugesagt
    await shot(page, 'verfuegbarkeiten-hell-1280');
    await card.getByRole('button', { name: 'Absage bestätigen' }).click();
    await page.locator('.ei-cancel', { hasText: 'Sommerfest Beispiel' }).filter({ hasText: 'in Rentman austragen' }).waitFor();
    assert.equal(P.db.prepare("SELECT state FROM ei_cancellations WHERE project_id = '801'").get().state, 'bestaetigt');

    const proj = page.locator('.ei-project', { hasText: 'Sommerfest Beispiel' });
    assert.match(await proj.innerText(), /1 kann, 1 nicht, 1 offen|können/);
    await proj.locator('summary').click();
    const text = await proj.innerText();
    assert.match(text, /Tom Ohnekonto/);
    assert.match(text, /ohne App-Konto, antwortet in Rentman/);
    assert.match(text, /nicht übertragen/i);
    assert.match(text, /Erst ab 12 Uhr/);
    assert.match(text, /2 können, 0 nicht, 1 offen/);   // erster Tag: Max (App) und Tom (Rentman)
    assert.match(text, /1 kann, 1 nicht, 1 offen/);      // zweiter Tag
    await page.locator('.ei-project', { hasText: 'Ohne Projekt' }).waitFor();
    assert.equal(await page.locator('#eiOwnerCheck').count() === 0 || await page.locator('#eiOwnerCheck').isHidden(), true);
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

test('Übertragungsfehler: Startseite und Unterseite zählen dasselbe, „Erneut versuchen“ auf der Unterseite', async () => {
  // Ein unsicherer Eintrag zu Lisas Antwort und ein fehlgeschlagener Eintrag einer bestätigten Absage (ohne Antwort).
  const lisaId = P.db.prepare("SELECT id FROM users WHERE username = 'lisa'").get().id;
  const unsure = Number(P.db.prepare(`INSERT INTO ei_avail (crew_id, start, end, status, remark, state, tries, updated_at)
    VALUES ('8', 'a', 'b', 'B', 'Über die Munich-Flavour-App', 'unsure', 1, 'x')`).run().lastInsertRowid);
  P.db.prepare(`INSERT INTO ei_answers (invitation_id, user_id, day, start, end, answer, answered_at, avail_id) VALUES ('903', ?, '2030-06-08', 'a', 'b', 'yes', ?, ?)`)
    .run(lisaId, iso(T0), unsure);
  P.db.prepare(`INSERT INTO ei_avail (crew_id, start, end, status, remark, state, tries, updated_at)
    VALUES ('7', 'c', 'd', 'N', 'Über die Munich-Flavour-App: Einsatz abgesagt', 'pending', 2, 'x')`).run();
  const c = P.client();
  await c.login('chef', 'pw-chef-123456');
  assert.equal((await c.call('GET', '/api/admin/einsatz/count')).json.writeErrors, 3);
  const o = (await c.call('GET', '/api/admin/einsatz/uebersicht')).json;
  assert.equal(o.writeErrors, 3);
  assert.equal(o.projects.find(g => g.key === 'p:801').people.find(p => p.name === 'Lisa Muster').sync, 'error');
  const { context, page } = await open('dark', 390, '#verfuegbarkeiten');
  try {
    const box = page.locator('#eiContent .ei-write-errors');
    await box.filter({ hasText: '3 Einträge nicht an Rentman übertragen' }).waitFor();
    await shot(page, 'uebertragung-dunkel-390');
    await box.getByRole('button', { name: 'Erneut versuchen' }).click();
    await box.waitFor({ state: 'detached' });
    assert.equal((await c.call('GET', '/api/admin/einsatz/count')).json.writeErrors, 0);
  } finally { await context.close(); }
});

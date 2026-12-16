'use strict';
// Einsätze: Mitarbeiter-Startseite für Testpersonen. Verfügbarkeitsanfrage je Tag beantworten und ändern, Events für
// 3 Monate mit Funktion und Hinweis, Einsatz absagen und zurückziehen, kurzfristig Büro anrufen. Ohne Freischaltung
// bleibt alles wie bisher. Nur erfundene Personen, Projekte und Gründe.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

const H = 3600000, DAY = 24 * H;
const iso = ms => new Date(ms).toISOString();
const SHOTS = process.env.EINSATZ_SHOTS || null;
let P, browser, calls, cookies = {};
const T0 = Date.now();
// Tag in 5 Tagen, 10 Uhr UTC: zweitägige Anfrage bis zum nächsten Abend.
const INV_START = Math.floor((T0 + 5 * DAY) / DAY) * DAY + 10 * H;

before(async () => {
  process.env.BUERO_TELEFON = '089 000000';
  P = await startPortal();
  const maxId = P.addUser('max', 'pw-max-123456', 'employee', 'Max Beispiel');
  const lisaId = P.addUser('lisa', 'pw-lisa-123456', 'employee', 'Lisa Muster');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE id = ?").run(maxId);
  P.db.prepare("UPDATE users SET rentman_crew_id = '8' WHERE id = ?").run(lisaId);
  P.db.prepare("INSERT INTO user_programs (user_id, program) VALUES (?, 'einsatz')").run(maxId);
  P.db.prepare("INSERT INTO ea_crew (id, name) VALUES ('7', 'Max Beispiel'), ('8', 'Lisa Muster')").run();
  calls = [];
  let next = 500;
  P.app.locals.einsatzRentman = { fetchInvitations: async () => [], listAvailability: async () => [],
    createAvailability: async (crew, b) => { calls.push(['create', b.status]); return { id: String(next++) }; },
    updateAvailability: async (id, b) => { calls.push(['update', id, b.status]); }, deleteAvailability: async () => {} };
  P.app.locals.einsatzPush = () => {};
  const ev = (id, name, start, crew, fn, remark) => {
    P.db.prepare(`INSERT OR IGNORE INTO ea_events (project_id, number, name, status_name, confirmed_seen, cancelled, gone, first_start, last_start, last_end)
      VALUES (?, ?, ?, 'Bestätigt', 1, 0, 0, ?, ?, ?)`).run(id, '2027-' + id, name, iso(start), iso(start), iso(start + 8 * H));
    P.db.prepare('INSERT INTO ea_assignments (project_id, crew_id, start, end, function_name, crew_remark) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, crew, iso(start), iso(start + 8 * H), fn, remark);
  };
  ev('811', 'Firmenfeier Muster', T0 + 30 * H, '7', 'Theke', null);
  ev('812', 'Sommerfest Beispiel', T0 + 10 * DAY, '7', 'Barkeeper', 'Bitte schwarze Schuhe');
  ev('813', 'Herbstmarkt Beispiel', T0 + 40 * DAY, '7', null, null);
  ev('813', 'Herbstmarkt Beispiel', T0 + 40 * DAY, '8', null, null);
  P.db.prepare(`INSERT INTO ei_invitations (id, crew_id, start, end, expiration, remark, project_id, project_name, function_name, first_seen, last_seen)
    VALUES ('901', '7', ?, ?, ?, 'Wer kann am Wochenende?', '812', 'Sommerfest Beispiel', 'Barkeeper', 'x', 'x')`)
    .run(iso(INV_START), iso(INV_START + DAY + 10 * H), iso(INV_START - DAY));
  for (const [u, pw] of [['max', 'pw-max-123456'], ['lisa', 'pw-lisa-123456']]) {
    const c = P.client();
    assert.equal((await c.login(u, pw)).status, 200);
    cookies[u] = c.cookie;
  }
  browser = await chromium.launch();
});
after(async () => { if (browser) await browser.close(); if (P) await P.close(); });

async function open(user, theme, width) {
  P.db.prepare('UPDATE users SET theme = ? WHERE username = ?').run(theme, user);
  const [name, ...rest] = cookies[user].split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: P.base }, { name: 'mf_theme', value: theme, url: P.base }]);
  const page = await context.newPage();
  await page.goto(P.base + '/employee.html');
  await page.locator('#homeStatus').filter({ hasText: /wartet|warten|erledigt|geladen/ }).waitFor();
  return { context, page };
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

test('Anfrage je Tag beantworten und ändern', async () => {
  const { context, page } = await open('max', 'dark', 390);
  try {
    const card = page.locator('#einsatzTodo .ei-ask', { hasText: 'Sommerfest Beispiel' });
    await card.waitFor();
    assert.match(await card.innerText(), /Wer kann am Wochenende\?/);
    assert.match(await page.locator('#homeStatus').textContent(), /1 Sache wartet auf dich/);
    await shot(page, 'ma-anfrage-dunkel-390');
    const days = card.locator('.ei-ask-day');
    assert.equal(await days.count(), 2);
    await days.nth(0).getByRole('button', { name: 'Ich kann', exact: true }).click();
    await days.nth(1).getByRole('button', { name: 'Ich kann nicht' }).click();
    await card.locator('input.ei-ask-note').fill('Erst ab 12 Uhr');
    await card.getByRole('button', { name: 'Antwort senden' }).click();
    await card.locator('.ei-ask-done').waitFor();
    assert.match(await card.innerText(), /Erst ab 12 Uhr/);
    assert.match(await card.innerText(), /in Rentman eingetragen/i);
    assert.deepEqual(calls, [['create', 'B'], ['create', 'N']]);
    await page.locator('#homeStatus').filter({ hasText: 'Alles erledigt' }).waitFor();
    await card.getByRole('button', { name: 'Ändern' }).click();
    await card.getByRole('button', { name: 'Ich kann alle Tage' }).click();
    await card.getByRole('button', { name: 'Antwort senden' }).click();
    await card.locator('.ei-ask-done').waitFor();
    assert.deepEqual(calls.slice(2), [['update', '501', 'B']]);
    assert.deepEqual(P.db.prepare("SELECT answer FROM ei_answers WHERE invitation_id = '901' ORDER BY day").all().map(r => r.answer), ['yes', 'yes']);
  } finally { await context.close(); }
});

test('Events für 3 Monate mit Funktion und Hinweis; kurzfristig Büro anrufen', async () => {
  const { context, page } = await open('max', 'light', 390);
  try {
    const next = page.locator('#eaNext .ea-next');
    await next.waitFor();
    assert.match(await next.innerText(), /Firmenfeier Muster/);
    assert.match(await next.innerText(), /Theke/);
    assert.match(await next.innerText(), /Kurzfristig\? Bitte ruf im Büro an/);
    assert.equal(await next.locator('a[href="tel:089000000"]').count(), 1);
    const rows = page.locator('#eaWeekList .ea-week-item');
    await rows.filter({ hasText: 'Herbstmarkt Beispiel' }).waitFor();   // 40 Tage voraus
    const summer = rows.filter({ hasText: 'Sommerfest Beispiel' });
    await summer.locator('summary').click();
    assert.match(await summer.innerText(), /Barkeeper/);
    assert.match(await summer.innerText(), /Bitte schwarze Schuhe/);
    await shot(page, 'ma-events-hell-390');
  } finally { await context.close(); }
});

test('Einsatz absagen und zurückziehen', async () => {
  const { context, page } = await open('max', 'dark', 1280);
  try {
    const summer = page.locator('#eaWeekList .ea-week-item', { hasText: 'Sommerfest Beispiel' });
    await summer.waitFor();
    // Absagen steht in der aufgeklappten Zeile und bleibt nach dem Neuladen sichtbar.
    assert.equal(await summer.getByRole('button', { name: 'Einsatz absagen' }).isVisible(), false);
    await summer.locator('summary').click();
    await summer.getByRole('button', { name: 'Einsatz absagen' }).click();
    const dlg = page.locator('#eiCancelModal');
    await dlg.waitFor({ state: 'visible' });
    await dlg.getByRole('button', { name: 'Absage anfragen' }).click();
    await dlg.locator('.alert-error').waitFor();   // ohne Grund geht es nicht
    await dlg.locator('textarea').fill('Erfundener Grund: Prüfung an der Uni');
    await shot(page, 'ma-absage-dunkel-1280');
    await dlg.getByRole('button', { name: 'Absage anfragen' }).click();
    await summer.filter({ hasText: 'Absage angefragt, du bist weiter eingeteilt' }).waitFor();
    assert.equal(P.db.prepare("SELECT state FROM ei_cancellations WHERE project_id = '812'").get().state, 'angefragt');
    await shot(page, 'ma-angefragt-dunkel-1280');
    await summer.getByRole('button', { name: 'Zurückziehen' }).click();
    await summer.getByRole('button', { name: 'Einsatz absagen' }).waitFor();
    assert.equal(P.db.prepare("SELECT state FROM ei_cancellations WHERE project_id = '812'").get().state, 'zurueckgezogen');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0);
  } finally { await context.close(); }
});

test('Ohne Freischaltung wie bisher: keine Anfragen, nur 7 Tage, kein Absagen', async () => {
  const { context, page } = await open('lisa', 'light', 390);
  try {
    await page.locator('#eaWeekSection').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#einsatzTodo .ei-ask').count(), 0);
    assert.match(await page.locator('#eaWeekList').innerText(), /Diese Woche bist du für kein Event eingeplant/);
    assert.equal(await page.getByRole('button', { name: 'Einsatz absagen' }).count(), 0);
    await shot(page, 'ma-ohne-hell-390');
  } finally { await context.close(); }
});

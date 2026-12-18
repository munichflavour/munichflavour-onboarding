// Stundenerfassung, Admin-Oberfläche: Schalter „Abrechnung ohne Mitarbeiter“ und „Aus Rentman übernehmen“.
// Am Handy (390 px) und am Desktop (1280 px). Nur erfundene Personen, Events und Rentman-Daten.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

const SHOTS = process.env.STUNDEN_SHOTS || '';
let P, browser, maxId;
const NOW = Date.parse('2026-12-18T10:00:00Z');
const reg = (id, crew, start, end, remark = '') => ({ id, crewmember: `/crew/${crew}`, start, end, break_duration: 0, remark,
  leavetype: '/leavetypes/1', status: 'approved', updateHash: 'h' });

before(async () => {
  P = await startPortal();
  P.app.locals.stundenNow = NOW;
  P.app.locals.stundenPush = () => {};
  P.app.locals.stundenRentman = {
    fetchTimes: async () => [
      reg(1, 7, '2026-12-05T16:00:00+01:00', '2026-12-05T23:30:00+01:00', '<p>Beispiel&nbsp;AG</p>'),
      reg(2, 7, '2026-12-08T10:00:00+01:00', '2026-12-08T14:00:00+01:00', '<p>Lager</p>'),
      reg(3, 9, '2026-12-08T10:00:00+01:00', '2026-12-08T14:00:00+01:00'),
    ],
    fetchWorkTypes: async () => new Set(['1']),
  };
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  maxId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Beispiel');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE id = ?").run(maxId);
  P.db.prepare('INSERT INTO personal_profiles (user_id, employment) VALUES (?, ?)').run(maxId, 'aushilfe');
  P.db.prepare("INSERT INTO ea_crew (id, name) VALUES ('9', 'Rentman Ohne')").run();
  P.db.prepare(`INSERT INTO ea_events (project_id, number, name, confirmed_seen, first_start, last_start, last_end, customer_name)
    VALUES ('701', 'P701', 'Weihnachtsfeier Beispiel', 1, '2026-12-05T15:00:00Z', '2026-12-05T15:00:00Z', '2026-12-05T22:00:00Z', 'Beispiel AG')`).run();
  P.db.prepare("INSERT INTO ea_assignments (project_id, crew_id, start, end) VALUES ('701', '7', '2026-12-05T15:00:00Z', '2026-12-05T22:00:00Z')").run();
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (P) await P.close();
});

async function open(url, { width = 1280, theme = 'dark' } = {}) {
  const c = P.client();
  assert.equal((await c.login('inhaber', 'inhaber-passwort-1')).status, 200);
  const [name, ...rest] = c.cookie.split('=');
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: P.base }, { name: 'mf_theme', value: theme, url: P.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(P.base + url);
  return { page, context, errors };
}
const shot = (page, name) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, name), fullPage: true }) : null);

test('Abrechnung einschalten, Stunden aus Rentman übernehmen, Kommentar sichtbar', async () => {
  const { page, context, errors } = await open('/stunden-admin.html#2026-12');
  await page.locator('#saAbrechnungRow').waitFor();
  assert.equal(await page.locator('#saRentman').count(), 0, 'Probe: kein Knopf');
  await page.locator('#saAbrechnungRow').click();
  await page.locator('#saConfirmOk').click();
  await page.locator('#saAbrechnungInfo').waitFor();
  assert.equal(await page.locator('#saAbrechnung').isChecked(), true);
  assert.equal(await page.locator('#saProbe').count(), 0);

  await page.locator('#saRentman').click();
  assert.match(await page.locator('#saConfirmTitle').textContent(), /Dezember 2026 aus Rentman/);
  await page.locator('#saConfirmOk').click();
  await page.locator('#saImport').waitFor();
  const box = await page.locator('#saImport').textContent();
  assert.match(box, /2 Einträge neu\./);
  assert.match(box, /Ohne App-Konto, nicht übernommen: Rentman Ohne\./);

  await page.locator(`tr.sa-row[data-user="${maxId}"] .sa-toggle`).click();
  await page.locator('.sa-entry-remark').waitFor();
  assert.equal((await page.locator('.sa-entry-remark').textContent()).trim(), '„Beispiel AG“');
  const titles = await page.locator('.sa-entry-title').allTextContents();
  assert.deepEqual(titles.map(t => t.trim()), ['Weihnachtsfeier Beispiel', 'Lager']);
  await shot(page, 'rentman-import-1280.png');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Handy: Ergebnis und Knopf passen in die Breite', async () => {
  const { page, context, errors } = await open('/stunden-admin.html#2026-12', { width: 390, theme: 'light' });
  await page.locator('#saRentman').waitFor();
  await page.locator('#saRentman').click();
  await page.locator('#saConfirmOk').click();
  await page.locator('#saImport').waitFor();
  assert.match(await page.locator('#saImport').textContent(), /2 unverändert/);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(over <= 0, `waagrecht scrollbar um ${over} px`);
  await shot(page, 'rentman-import-390.png');
  assert.deepEqual(errors, []);
  await context.close();
});

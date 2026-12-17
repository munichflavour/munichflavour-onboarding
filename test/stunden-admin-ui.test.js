'use strict';
// Stundenerfassung, Admin-Oberfläche: Kachel, Startseite, Seite „Stunden“ mit Schalter, Monatsliste, Markierungen,
// Freigabe, Summen und Eintrag im Fenster. Am Handy (390 px) und am Desktop (1280 px), dunkel und hell.
// Nur erfundene Personen und Events.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

const SHOTS = process.env.STUNDEN_SHOTS || '';
let P, browser, inhaber, buero, maxId, lisaId, tomId, benId, olaId, maxNine;
const NOW = Date.parse('2026-12-17T10:00:00Z');
const hours = id => P.db.prepare('SELECT hours FROM overtime_balances WHERE user_id = ?').get(id).hours;
const enabled = () => (P.db.prepare("SELECT value FROM settings WHERE key = 'stunden_aktiv'").get() || {}).value === '1';

before(async () => {
  P = await startPortal();
  P.app.locals.stundenNow = NOW;
  P.app.locals.stundenPush = () => {};
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  const bueroId = P.addUser('buero', 'buero-passwort-12', 'admin', 'Büro Beispiel');
  P.db.prepare(`UPDATE users SET admin_programs = '["personal"]' WHERE id = ?`).run(bueroId);
  maxId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Beispiel');
  lisaId = P.addUser('lisa', 'lisa-passwort-12', 'employee', 'Lisa Muster');
  tomId = P.addUser('tom', 'tom-passwort-123', 'employee', 'Tom Ohnekonto');
  benId = P.addUser('ben', 'ben-passwort-123', 'employee', 'Ben Neu');
  olaId = P.addUser('ola', 'ola-passwort-123', 'employee', 'Ola Ehemalig');
  P.db.prepare("UPDATE users SET left_at = '2026-10-31' WHERE id = ?").run(olaId);
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE id = ?").run(maxId);
  const prof = P.db.prepare('INSERT INTO personal_profiles (user_id, employment) VALUES (?, ?)');
  prof.run(maxId, 'minijob'); prof.run(lisaId, 'werkstudent'); prof.run(tomId, 'aushilfe'); prof.run(benId, 'minijob');
  P.db.prepare("INSERT INTO personal_wages (user_id, valid_from, cents) VALUES (?, '2026-01-01', 1500)").run(maxId);
  P.db.prepare('INSERT INTO overtime_balances (user_id, hours) VALUES (?, 6)').run(maxId);
  // Start der echten Erfassung im November (wie nach dem Einschalten am 1.11.).
  P.db.prepare("INSERT INTO st_meta (key, value) VALUES ('live_since', '2026-11-01')").run();
  P.db.prepare(`INSERT INTO ea_events (project_id, number, name, confirmed_seen, first_start, last_start, last_end)
    VALUES ('601', 'P601', 'Firmenfeier Probe', 1, '2026-11-20T17:00:00Z', '2026-11-20T17:00:00Z', '2026-11-20T22:00:00Z')`).run();
  P.db.prepare("INSERT INTO ea_assignments (project_id, crew_id, start, end) VALUES ('601', '7', '2026-11-20T17:00:00Z', '2026-11-20T22:00:00Z')").run();
  P.db.prepare(`INSERT INTO ea_reports (project_id, status, data) VALUES ('601', 'eingegangen', ?)`)
    .run(JSON.stringify({ times: [{ name: 'Max Beispiel', crewId: '7', day: '2026-11-20', arrive: '18:00', leave: '23:00' }] }));
  P.db.prepare("INSERT OR REPLACE INTO ea_meta (key, value) VALUES ('ab', '2026-12-20')").run();
  inhaber = P.client();
  assert.equal((await inhaber.login('inhaber', 'inhaber-passwort-1')).status, 200);
  buero = P.client();
  assert.equal((await buero.login('buero', 'buero-passwort-12')).status, 200);
  assert.equal((await inhaber.call('PUT', '/api/admin/stunden/testkonten', { userIds: [maxId] })).status, 200);
  const add = async body => { const r = await inhaber.call('POST', '/api/admin/stunden/eintrag', body); assert.equal(r.status, 200, r.text); return r.json.id; };
  const lager = (userId, day, start, end, pauseMin = 0) => add({ userId, day, start, end, pauseMin, kind: 'sonstiges', label: 'Lager' });
  // Max: 3 x 13:00 h, 1 x 9:00 h, Event 4:00 h = 52:00 h im November.
  for (const day of ['2026-11-02', '2026-11-04', '2026-11-06']) await lager(maxId, day, '08:00', '21:45', 45);
  maxNine = await lager(maxId, '2026-11-10', '08:00', '17:30', 30);
  await add({ userId: maxId, day: '2026-11-20', start: '18:00', end: '22:00', pauseMin: 0, kind: 'event', projectId: '601' });
  await lager(lisaId, '2026-11-12', '10:00', '16:00');
  await lager(tomId, '2026-11-14', '10:00', '16:00');
  await lager(tomId, '2026-11-15', '10:00', '16:00');
  await lager(benId, '2026-11-10', '10:00', '14:00');
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (P) await P.close();
});

// Öffnet eine Seite als angemeldete Person; sammelt Skriptfehler und Konsolenfehler.
async function open(user, pw, url, { theme = 'dark', width = 1280, clipboard = false } = {}) {
  const c = P.client();
  assert.equal((await c.login(user, pw)).status, 200);
  const [name, ...rest] = c.cookie.split('=');
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 1, serviceWorkers: 'block',
    ...(clipboard ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}) });
  await context.addCookies([{ name, value: rest.join('='), url: P.base }, { name: 'mf_theme', value: theme, url: P.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(P.base + url);
  return { page, context, errors };
}
const row = (page, id) => page.locator(`tr.sa-row[data-user="${id}"]`);

const ALT12 = 'Stunden älter als 12 Monate auf dem Konto. Bitte mit dem Steuerberater klären.';

test('Schalter aus: Probe-Freigabe mit Bestätigung', async () => {
  // Probebuchung vor mehr als 12 Monaten: Warnung „alt12“ (das Einschalten löscht sie wieder).
  P.db.prepare("INSERT INTO st_konto (user_id, at, min, kind, probe) VALUES (?, '2025-10-01', 600, 'hand', 1)").run(maxId);
  const { page, context, errors } = await open('inhaber', 'inhaber-passwort-1', '/stunden-admin.html#2026-11');
  await row(page, maxId).waitFor();
  assert.equal((await page.locator(`tr.sa-warn-row[data-warn="${maxId}"]`).textContent()).trim(), ALT12);
  assert.match(await page.locator('#saMonthName').textContent(), /November 2026/);
  assert.match(await page.locator('#saProbe').textContent(), /Probe/);
  assert.match(await page.locator('#saProbe').textContent(), /nichts ins Überstundenkonto/);
  assert.equal(await page.locator('tr.sa-row').count(), 1, 'nur Testkonten');
  const approve = page.locator('#saApprove');
  assert.equal((await approve.textContent()).trim(), 'Probe-Freigabe');
  await approve.click();
  const dlg = page.locator('#saConfirm');
  await dlg.waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => document.getElementById('saConfirm').contains(document.activeElement)), true, 'Fokus im Fenster');
  const text = await page.locator('#saConfirmText').textContent();
  assert.match(text, /1 Person\b/);
  assert.match(text, /4 Markierungen/);
  assert.match(text, /Probe/);
  assert.ok(text.includes(`Max Beispiel: ${ALT12}`), 'Warnungen mit Namen in der Bestätigung: ' + text);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'stunden-admin-bestaetigung.png') });
  await page.locator('#saConfirmOk').click();
  await page.locator('#saLocked').waitFor();
  assert.match(await page.locator('#saLocked').textContent(), /Probe/);
  assert.equal(await page.locator('#saRevoke').isVisible(), true);
  assert.equal(hours(maxId), 6, 'Probe bucht nichts');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Kachel nur für Inhaber, solange aus', async () => {
  let o = await open('inhaber', 'inhaber-passwort-1', '/admin.html');
  await o.page.locator('#nav-stunden').waitFor({ state: 'visible' });
  assert.equal(await o.page.locator('#nav-stunden').getAttribute('href'), '/stunden-admin.html');
  const ids = await o.page.locator('#teamList .prog-card:visible').evaluateAll(l => l.map(x => x.id));
  assert.deepEqual(ids.slice(0, 2), ['nav-employees', 'nav-stunden']);
  await o.context.close();

  o = await open('buero', 'buero-passwort-12', '/admin.html');
  await o.page.waitForSelector('#attentionList .att-item, #attentionList .att-done');
  await o.page.waitForLoadState('networkidle');
  assert.equal(await o.page.locator('#nav-stunden').isHidden(), true);
  await o.context.close();

  // Inhaber schaltet ein: Bestätigung erklärt die Folgen.
  o = await open('inhaber', 'inhaber-passwort-1', '/stunden-admin.html#2026-11');
  await o.page.locator('#saSwitch').waitFor();
  await o.page.locator('label[for="saEnabled"], #saEnabledRow').first().click();
  const dlg = o.page.locator('#saConfirm');
  await dlg.waitFor({ state: 'visible' });
  const text = (await o.page.locator('#saConfirmText').textContent()).replace(/\s+/g, ' ');
  assert.match(text, /1 Probe-Freigabe wird gelöscht/);
  assert.match(text, /am 1\. eines Monats/);
  assert.match(text, /alle Stunden dieses Monats in der App/);
  assert.match(text, /der erste, den du freigibst/);
  assert.match(text, /Mitarbeiter/);
  await o.page.locator('#saConfirmOk').click();
  await dlg.waitFor({ state: 'hidden' });
  await o.page.waitForFunction(() => document.getElementById('saEnabled') && document.getElementById('saEnabled').checked);
  assert.equal(enabled(), true);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM st_months WHERE probe = 1').get().n, 0, 'Probe gelöscht');
  assert.deepEqual(o.errors, []);
  await o.context.close();

  o = await open('buero', 'buero-passwort-12', '/admin.html');
  await o.page.locator('#nav-stunden').waitFor({ state: 'visible' });
  await o.context.close();
});

test('Schalterbereich nur Inhaber', async () => {
  let o = await open('inhaber', 'inhaber-passwort-1', '/stunden-admin.html#2026-11');
  const sw = o.page.locator('#saSwitch');
  await sw.waitFor();
  assert.match(await sw.textContent(), /Stundenerfassung/);
  assert.equal(await o.page.locator('#saEnabled').isChecked(), true);
  const names = await o.page.locator('#saTestUsers label').allTextContents();
  assert.deepEqual(names.map(n => n.trim()), ['Ben Neu', 'Lisa Muster', 'Max Beispiel', 'Tom Ohnekonto'], 'nur aktive Mitarbeiter');
  assert.equal(await o.page.locator(`#saTestUsers input[data-user="${maxId}"]`).isChecked(), true);
  assert.equal(await o.page.locator(`#saTestUsers input[data-user="${lisaId}"]`).isChecked(), false);
  await o.context.close();

  o = await open('buero', 'buero-passwort-12', '/stunden-admin.html#2026-11');
  await row(o.page, maxId).waitFor();
  assert.equal(await o.page.locator('#saSwitch').count(), 0);
  assert.equal(await o.page.getByText('Testkonten').count(), 0);
  await o.context.close();
});

test('Monat mit Zeilen und Markierung', async () => {
  const { page, context, errors } = await open('buero', 'buero-passwort-12', '/stunden-admin.html#2026-11');
  const max = row(page, maxId);
  await max.waitFor();
  const t = await max.textContent();
  assert.match(t, /Max Beispiel/);
  assert.match(t, /Minijob/);
  assert.match(t, /52:00/);
  assert.match(t, /40:00/);
  assert.match(t, /\+12:00/);
  assert.match(t, /18:00/);
  assert.equal(await max.locator('.st-chip.st-open').count(), 1, 'Zahl der Markierungen rot');
  assert.match(await max.locator('.st-chip.st-open').textContent(), /4/);
  assert.equal(await page.locator(`.sa-paid[data-user="${maxId}"]`).inputValue(), '40:00');
  // Aushilfe: auszahlen = gearbeitet, kein Konto, kein Eingabefeld.
  const tom = row(page, tomId);
  assert.match(await tom.textContent(), /Aushilfe/);
  assert.match(await tom.textContent(), /12:00/);
  assert.equal(await page.locator(`.sa-paid[data-user="${tomId}"]`).count(), 0);
  // Ben ohne Stundenlohn: Hinweis mit Link zur Personalakte, Freigabe gesperrt.
  const ben = row(page, benId);
  assert.match(await ben.textContent(), /Stundenlohn fehlt/);
  assert.equal(await ben.locator(`a[href="/personal.html#${benId}"]`).count(), 1);
  assert.equal(await page.locator('#saApprove').count(), 0);
  assert.equal((await page.locator('#saBlocked').textContent()).trim(), 'Bitte zuerst in der Personalakte ergänzen: Ben Neu (Stundenlohn).', 'Text vom Server');
  // Aufklappen: Einträge mit Markierungen und Zeit vor Ort.
  await max.locator('.sa-toggle').click();
  assert.equal(await max.locator('.sa-toggle').getAttribute('aria-expanded'), 'true');
  const detail = page.locator(`#saDetail-${maxId}`);
  await detail.locator('.sa-entry').first().waitFor();
  const long = detail.locator('.sa-entry', { hasText: '02.11.' });
  assert.equal(await long.locator('.st-chip.st-open', { hasText: 'über 10 h' }).count(), 1);
  const ev = detail.locator('.sa-entry', { hasText: 'Firmenfeier Probe' });
  assert.match(await ev.textContent(), /vor Ort 18:00 bis 23:00/);
  assert.match(await ev.textContent(), /18:00 bis 22:00/);
  assert.equal(await ev.locator('.st-chip.st-open', { hasText: 'kürzer als vor Ort' }).count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Eintrag ändern im Fenster: Fokus bleibt im Fenster', async () => {
  const { page, context, errors } = await open('buero', 'buero-passwort-12', '/stunden-admin.html#2026-11', { width: 390 });
  await row(page, maxId).locator('.sa-toggle').click();
  const edit = page.locator(`[data-edit="${maxNine}"]`);
  await edit.click();
  const modal = page.locator('#saModal');
  await modal.waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => document.getElementById('saModal').contains(document.activeElement)), true, 'Fokus im Fenster');
  assert.equal(await page.locator('#saStart').inputValue(), '08:00');
  assert.equal(await page.locator('#saEnd').inputValue(), '17:30');
  assert.equal(await page.locator('#saPause').inputValue(), '30');
  assert.equal(await page.locator('#saNoteGroup').isHidden(), true, 'vor der Freigabe kein Vermerk');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'stunden-admin-fenster-390.png') });
  for (let i = 0; i < 15; i++) await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.getElementById('saModal').contains(document.activeElement)), true, 'Tab bleibt im Fenster');
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(id => document.activeElement && document.activeElement.dataset.edit === String(id), maxNine), true, 'Fokus zurück');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Summen kopieren', async () => {
  const { page, context, errors } = await open('buero', 'buero-passwort-12', '/stunden-admin.html#2026-11', { clipboard: true });
  await row(page, maxId).waitFor();
  await page.locator('#saCopy').click();
  await page.locator('#saCopied', { hasText: 'Kopiert' }).waitFor();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const summen = await buero.call('GET', '/api/admin/stunden/summen?month=2026-11');
  assert.equal(summen.status, 200);
  assert.equal(copied, summen.text);
  assert.match(copied, /Max Beispiel\t40,00/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Startseite: Stunden freigeben', async () => {
  const { page, context, errors } = await open('buero', 'buero-passwort-12', '/admin.html');
  const item = page.locator('#attentionList .att-item', { hasText: 'Stunden November freigeben' });
  await item.waitFor();
  assert.match(await item.getAttribute('class'), /att-todo/, 'gold');
  await item.click();
  await page.waitForURL(/\/stunden-admin\.html#2026-11$/);
  await page.locator('#saMonthName', { hasText: 'November 2026' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

// Kein Überlauf und Bedienelemente ab 48 px, am Handy (Tabelle als Zeilen) und am Desktop, dunkel und hell.
async function checkLayout(shots) {
  for (const width of [390, 1280]) {
    for (const theme of ['dark', 'light']) {
      const { page, context, errors } = await open('inhaber', 'inhaber-passwort-1', '/stunden-admin.html#2026-11', { width, theme });
      await row(page, maxId).waitFor();
      await row(page, maxId).locator('.sa-toggle').click();
      await page.locator(`#saDetail-${maxId} .sa-entry`).first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(over <= 0, `${width} ${theme}: ${over} px zu breit`);
      const display = await row(page, maxId).evaluate(el => getComputedStyle(el).display);
      if (width === 390) assert.notEqual(display, 'table-row', 'am Handy Zeilen statt Tabelle');
      else assert.equal(display, 'table-row');
      // Bedienelemente mindestens 48 px hoch.
      const small = await page.evaluate(() => [...document.querySelectorAll('main button, main a.btn, main input:not([type="checkbox"]), main select, main .sa-check')]
        .filter(el => el.offsetParent !== null).map(el => [el.id || el.className || el.tagName, Math.round(el.getBoundingClientRect().height)])
        .filter(([, h]) => h < 48));
      assert.deepEqual(small, [], `${width} ${theme}: zu kleine Bedienelemente`);
      await page.evaluate(() => window.scrollTo(0, 0));
      if (shots && SHOTS) await page.screenshot({ path: path.join(SHOTS, `stunden-admin-${width}-${theme}.png`), fullPage: true });
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
}

test('kein Überlauf vor der Freigabe, dunkel und hell, Handy und Desktop', () => checkLayout(true));

test('Freigeben mit Bestätigung', async () => {
  P.db.prepare("INSERT INTO personal_wages (user_id, valid_from, cents) VALUES (?, '2026-01-01', 1500)").run(benId);
  const { page, context, errors } = await open('buero', 'buero-passwort-12', '/stunden-admin.html#2026-11');
  await row(page, maxId).waitFor();
  const paid = page.locator(`.sa-paid[data-user="${maxId}"]`);
  // Zu viel: der Hinweis kommt vor dem Absenden.
  await paid.fill('99:00');
  await page.locator('#saApprove').click();
  assert.match(await page.locator('#saPageError').textContent(), /zwischen 0:00 und 58:00/);
  assert.equal(await page.locator('#saConfirm').isHidden(), true);
  await paid.fill('41:30');
  const approve = page.locator('#saApprove');
  assert.equal((await approve.textContent()).trim(), 'Monat freigeben');
  await approve.click();
  await page.locator('#saConfirm').waitFor({ state: 'visible' });
  const text = await page.locator('#saConfirmText').textContent();
  assert.match(text, /4 Personen/);
  assert.match(text, /4 Markierungen/);
  assert.doesNotMatch(text, /Probe/);
  await page.locator('#saConfirmOk').click();
  await page.locator('#saLocked').waitFor();
  assert.match(await page.locator('#saLocked').textContent(), /Freigegeben/);
  assert.equal(await page.locator('#saLocked .st-chip.st-done').count(), 1, 'grün nur für freigegeben');
  assert.equal(await page.locator('#saRevoke').textContent(), 'Freigabe zurücknehmen');
  assert.equal(await page.locator('.sa-paid').count(), 0, 'nach der Freigabe kein Eingabefeld');
  const t = await row(page, maxId).textContent();
  assert.match(t, /41:30/);
  assert.match(t, /\+10:30/);
  assert.match(t, /16:30/);
  assert.equal(hours(maxId), 16.5);
  // Im freigegebenen Monat ist ein Vermerk Pflicht.
  await row(page, maxId).locator('.sa-toggle').click();
  await page.locator(`[data-edit="${maxNine}"]`).click();
  await page.locator('#saModal').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#saNoteGroup').isVisible(), true);
  await page.locator('#saSave').click();
  assert.match(await page.locator('#saError').textContent(), /Vermerk/);
  await page.locator('#saCancel').click();
  assert.deepEqual(errors, []);
  await context.close();

  // Startseite: November erledigt, Dezember läuft noch.
  const home = await open('buero', 'buero-passwort-12', '/admin.html');
  await home.page.waitForSelector('#attentionList .att-item, #attentionList .att-done');
  await home.page.waitForLoadState('networkidle');
  assert.equal(await home.page.locator('#attentionList', { hasText: 'Stunden' }).count(), 0);
  await home.context.close();
});

test('Verlauf unter den Einträgen', async () => {
  const put = await buero.call('PUT', `/api/admin/stunden/eintrag/${maxNine}`,
    { day: '2026-11-10', start: '08:00', end: '17:00', pauseMin: 30, kind: 'sonstiges', label: 'Lager', note: '<b>Ende</b> laut Lagerliste' });
  assert.equal(put.status, 200, put.text);
  const { page, context, errors } = await open('buero', 'buero-passwort-12', '/stunden-admin.html#2026-11');
  await row(page, maxId).locator('.sa-toggle').click();
  const log = page.locator(`#saDetail-${maxId} .sa-log`);
  await log.waitFor();
  const t = await log.textContent();
  assert.match(t, /Verlauf/);
  assert.match(t, /Büro Beispiel/);
  assert.match(t, /Eintrag geändert: 10\.11\., 08:00 bis 17:00 \(vorher 08:00 bis 17:30\)/);
  assert.ok(t.includes('<b>Ende</b> laut Lagerliste'), 'Vermerk als Text: ' + t);
  assert.equal(await log.locator('b').count(), 0, 'nichts als HTML');
  // Ohne Änderungen durch Admins kein Verlauf (Lisas Eintrag gilt hier als selbst eingetragen).
  P.db.prepare('UPDATE st_log SET by_id = user_id WHERE user_id = ?').run(lisaId);
  await row(page, lisaId).locator('.sa-toggle').click();
  await page.locator(`#saDetail-${lisaId} .sa-entry`).first().waitFor();
  assert.equal(await page.locator(`#saDetail-${lisaId} .sa-log`).count(), 0);
  await row(page, lisaId).locator('.sa-toggle').click();
  await page.evaluate(() => document.fonts.ready);
  if (SHOTS) {
    await page.locator(`#saDetail-${maxId}`).scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, 'stunden-admin-verlauf-1280.png'), fullPage: true });
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('kein Überlauf nach der Freigabe', () => checkLayout(false));

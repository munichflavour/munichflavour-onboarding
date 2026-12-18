'use strict';
// Stundenerfassung, Mitarbeiter-Oberfläche: Kachel und Punkt auf der Startseite, Seite „Meine Stunden“.
// Am Handy (390 px), dunkel und hell. Nur erfundene Personen und Events.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let P, browser, inhaber, jonasId, miaId;
before(async () => {
  P = await startPortal();
  P.app.locals.stundenNow = Date.parse('2026-12-17T10:00:00Z');
  P.app.locals.stundenPush = () => {};
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  P.addUser('lena', 'lena-passwort-12', 'employee', 'Lena Ohnestunden');
  jonasId = P.addUser('jonas', 'jonas-passwort-12', 'employee', 'Jonas Beispiel');
  miaId = P.addUser('mia', 'mia-passwort-123', 'employee', 'Mia Muster');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE id = ?").run(jonasId);
  P.db.prepare("UPDATE users SET rentman_crew_id = '9' WHERE id = ?").run(miaId);
  const ev = P.db.prepare(`INSERT INTO ea_events (project_id, number, name, confirmed_seen, first_start, last_start, last_end)
    VALUES (?, ?, ?, 1, ?, ?, ?)`);
  ev.run('501', 'P501', 'Hochzeit Probe', '2026-12-11T14:00:00Z', '2026-12-11T14:00:00Z', '2026-12-11T22:00:00Z');
  ev.run('502', 'P502', 'Firmenfeier Beispiel', '2026-12-12T17:00:00Z', '2026-12-12T17:00:00Z', '2026-12-12T23:00:00Z');
  const ins = P.db.prepare('INSERT INTO ea_assignments (project_id, crew_id, start, end) VALUES (?, ?, ?, ?)');
  ins.run('501', '7', '2026-12-11T14:00:00Z', '2026-12-11T22:00:00Z');
  ins.run('502', '9', '2026-12-12T17:00:00Z', '2026-12-12T23:00:00Z');
  // Abschlusslisten erst ab später: so zählt auf der Startseite nur der Punkt aus den Stunden.
  P.db.prepare("INSERT OR REPLACE INTO ea_meta (key, value) VALUES ('ab', '2026-12-13')").run();
  inhaber = P.client();
  assert.equal((await inhaber.login('inhaber', 'inhaber-passwort-1')).status, 200);
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (P) await P.close();
});

// Öffnet eine Seite als angemeldete Person; sammelt Skriptfehler und Konsolenfehler.
async function open(user, pw, theme, url) {
  const c = P.client();
  assert.equal((await c.login(user, pw)).status, 200);
  const [name, ...rest] = c.cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: P.base }, { name: 'mf_theme', value: theme, url: P.base }]);
  const page = await context.newPage();
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', r => requests.push(new URL(r.url()).pathname));
  await page.goto(P.base + url);
  return { page, context, errors, requests };
}
const setTestUsers = async ids => assert.equal((await inhaber.call('PUT', '/api/admin/stunden/testkonten', { userIds: ids })).status, 200);

test('ohne Schalter keine Kachel und kein Punkt', async () => {
  for (const theme of ['dark', 'light']) {
    const { page, context, errors, requests } = await open('lena', 'lena-passwort-12', theme, '/employee.html');
    await page.waitForFunction(() => document.getElementById('homeStatus').textContent.trim() !== '');
    await page.waitForLoadState('networkidle', { timeout: 5000 });
    // Ausgeschaltet: /api/me sagt stunden: false, die Startseite fragt /api/me/stunden gar nicht erst ab.
    assert.ok(requests.includes('/api/me'));
    assert.equal(requests.filter(r => r.startsWith('/api/me/stunden')).length, 0);
    assert.equal(await page.locator('#stundenTile').count(), 1);
    assert.equal(await page.locator('#stundenTile').isHidden(), true);
    assert.equal(await page.locator('#stundenTodo').count(), 1);
    assert.equal(await page.getByText('Stunden eintragen').count(), 0);
    assert.equal((await page.locator('#homeStatus').textContent()).trim(), 'Alles erledigt');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('Testkonto: Kachel, Punkt, eintragen mit Vorschlag', async () => {
  await setTestUsers([jonasId, miaId]);
  const { page, context, errors } = await open('jonas', 'jonas-passwort-12', 'dark', '/employee.html');
  const todo = page.locator('#stundenTodo');
  await todo.getByText('1 Stunden eintragen').waitFor();
  assert.equal(await todo.locator('a[href="/stunden.html"]').count(), 1);
  assert.equal(await todo.locator('.st-chip.st-todo').count(), 1);
  assert.equal((await page.locator('#homeStatus').textContent()).trim(), '1 Sache wartet auf dich');
  const tile = page.locator('#stundenTile');
  assert.equal(await tile.isVisible(), true);
  assert.match(await tile.textContent(), /Meine Stunden/);
  await tile.click();
  await page.waitForURL(/\/stunden\.html$/);

  const openRow = page.locator('#stOpen .ms-open-row', { hasText: 'Hochzeit Probe' });
  await openRow.waitFor();
  assert.match(await openRow.textContent(), /15:00 bis 23:00/);
  // Ohne Kontostand keine Zahl „Konto“.
  assert.equal(await page.locator('#stKonto').count(), 0);
  await openRow.getByRole('button', { name: 'Eintragen' }).click();
  const modal = page.locator('#stModal');
  await modal.waitFor({ state: 'visible' });
  assert.equal(await page.locator('#stStart').inputValue(), '15:00');
  assert.equal(await page.locator('#stEnd').inputValue(), '23:00');
  assert.equal(await page.locator('#stPause').inputValue(), '30');
  assert.match(await page.locator('#stDuration').textContent(), /7:30 h/);
  await modal.getByRole('button', { name: 'Speichern' }).click();
  await modal.waitFor({ state: 'hidden' });

  const row = page.locator('#stEntries .ms-entry', { hasText: 'Hochzeit Probe' });
  await row.waitFor();
  assert.match(await row.textContent(), /7:30 h/);
  assert.match(await row.textContent(), /15:00 bis 23:00/);
  assert.equal((await page.locator('#stTotal').textContent()).trim(), '7:30 h');
  assert.match(await page.locator('#stOpen').textContent(), /Nichts offen/);
  assert.equal(await page.locator('#stOpen .ms-open-row').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Konto erscheint nur mit Kontostand', async () => {
  P.db.prepare("INSERT INTO overtime_balances (user_id, hours, updated_at) VALUES (?, 6, datetime('now'))").run(jonasId);
  const { page, context } = await open('jonas', 'jonas-passwort-12', 'light', '/stunden.html');
  await page.locator('#stKonto').waitFor();
  assert.equal((await page.locator('#stKonto').textContent()).trim(), '6:00 h');
  await context.close();
});

test('Sonstiges eintragen', async () => {
  const { page, context, errors } = await open('jonas', 'jonas-passwort-12', 'light', '/stunden.html');
  await page.getByRole('button', { name: 'Stunden eintragen' }).click();
  const modal = page.locator('#stModal');
  await modal.waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => document.getElementById('stModal').contains(document.activeElement)), true, 'Fokus nicht im Fenster');
  await modal.getByLabel('Sonstiges').check();
  await page.locator('#stLabel').fill('Lager');
  await page.locator('#stDay').fill('2026-12-15');
  await page.locator('#stStart').fill('10:00');
  await page.locator('#stEnd').fill('14:00');
  assert.equal(await page.locator('#stPause').inputValue(), '0');
  await page.locator('#stPause').fill('0');
  assert.match(await page.locator('#stDuration').textContent(), /4:00 h/);
  await modal.getByRole('button', { name: 'Speichern' }).click();
  await modal.waitFor({ state: 'hidden' });
  const row = page.locator('#stEntries .ms-entry', { hasText: 'Lager' });
  await row.waitFor();
  // Nach dem Speichern wird neu geladen: Fokus auf „Stunden eintragen“.
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'stAdd');
  assert.match(await row.textContent(), /4:00 h/);
  assert.match(await row.textContent(), /10:00 bis 14:00/);
  assert.equal((await page.locator('#stTotal').textContent()).trim(), '11:30 h');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Fenster: Fokus bleibt drin und kehrt zum Knopf zurück', async () => {
  const { page, context, errors } = await open('jonas', 'jonas-passwort-12', 'dark', '/stunden.html');
  const inModal = () => page.evaluate(() => document.getElementById('stModal').contains(document.activeElement));
  await page.locator('#stAdd').focus();
  await page.keyboard.press('Enter');
  await page.locator('#stModal').waitFor({ state: 'visible' });
  assert.equal(await inModal(), true);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await inModal(), true, 'Shift+Tab verlässt das Fenster');
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    assert.equal(await inModal(), true, `Tab ${i + 1} verlässt das Fenster`);
  }
  await page.keyboard.press('Escape');
  await page.locator('#stModal').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'stAdd');
  // Bearbeiten, Abbrechen: zurück auf denselben Knopf; Knöpfe mindestens 48 px hoch.
  const edit = page.locator('#stEntries .ms-entry', { hasText: 'Lager' }).locator('button.ms-edit');
  assert.ok((await edit.boundingBox()).height >= 48, 'Bearbeiten unter 48 px');
  await edit.click();
  await page.locator('#stModal').waitFor({ state: 'visible' });
  assert.ok((await page.locator('#stDelete').boundingBox()).height >= 48, 'Löschen unter 48 px');
  await page.locator('#stCancel').click();
  await page.locator('#stModal').waitFor({ state: 'hidden' });
  assert.equal(await edit.evaluate(b => b === document.activeElement), true);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Nicht gearbeitet blendet die Einteilung aus', async () => {
  const { page, context, errors } = await open('mia', 'mia-passwort-123', 'dark', '/stunden.html');
  const openRow = page.locator('#stOpen .ms-open-row', { hasText: 'Firmenfeier Beispiel' });
  await openRow.waitFor();
  for (const b of await openRow.locator('button').all()) assert.ok((await b.boundingBox()).height >= 48, 'Knopf unter 48 px');
  await openRow.getByRole('button', { name: 'Nicht gearbeitet' }).click();
  await page.locator('#stOpen').getByText('Nichts offen').waitFor();
  assert.equal(await page.locator('#stEntries .ms-entry').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Startseite: überfällige Einteilung rot mit „überfällig“', async () => {
  const tomId = P.addUser('tom', 'tom-passwort-1234', 'employee', 'Tom Beispiel');
  P.db.prepare("UPDATE users SET rentman_crew_id = '10' WHERE id = ?").run(tomId);
  P.db.prepare(`INSERT INTO ea_events (project_id, number, name, confirmed_seen, first_start, last_start, last_end)
    VALUES ('503', 'P503', 'Sommerfest Muster', 1, '2026-12-05T15:00:00Z', '2026-12-05T15:00:00Z', '2026-12-05T21:00:00Z')`).run();
  P.db.prepare('INSERT INTO ea_assignments (project_id, crew_id, start, end) VALUES (?, ?, ?, ?)').run('503', '10', '2026-12-05T15:00:00Z', '2026-12-05T21:00:00Z');
  await setTestUsers([jonasId, miaId, tomId]);
  const { page, context, errors } = await open('tom', 'tom-passwort-1234', 'light', '/employee.html');
  const todo = page.locator('#stundenTodo');
  await todo.getByText('1 Stunden eintragen').waitFor();
  assert.equal(await todo.locator('.ea-open.ea-open-urgent').count(), 1);
  assert.equal((await todo.locator('.st-chip.st-open').textContent()).trim(), 'überfällig');
  assert.equal((await page.locator('#homeStatus').textContent()).trim(), '1 Sache wartet auf dich');
  assert.deepEqual(errors, []);
  await context.close();
});

test('freigegebener Monat ohne Bearbeiten', async () => {
  P.db.prepare("INSERT INTO st_months (month, probe, approved_at) VALUES ('2026-12', 1, '2026-12-17T09:00:00Z')").run();
  try {
    const { page, context, errors } = await open('jonas', 'jonas-passwort-12', 'dark', '/stunden.html');
    await page.locator('#stEntries .ms-entry').first().waitFor();
    assert.equal(await page.locator('#stLocked').isVisible(), true);
    assert.match(await page.locator('#stLocked').textContent(), /Freigegeben/);
    assert.equal(await page.locator('#stLocked svg').count(), 1);
    assert.equal(await page.getByRole('button', { name: /Bearbeiten/ }).count(), 0);
    assert.equal(await page.getByRole('button', { name: /Löschen/ }).count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
    // Offene Einteilung im freigegebenen Monat: kein „Eintragen“ mehr, „Nicht gearbeitet“ bleibt.
    const t = await open('tom', 'tom-passwort-1234', 'light', '/stunden.html');
    const openRow = t.page.locator('#stOpen .ms-open-row', { hasText: 'Sommerfest Muster' });
    await openRow.waitFor();
    assert.equal(await openRow.getByRole('button', { name: /^Eintragen/ }).count(), 0);
    assert.equal(await openRow.getByRole('button', { name: /Nicht gearbeitet/ }).count(), 1);
    assert.deepEqual(t.errors, []);
    await t.context.close();
  } finally {
    P.db.prepare("DELETE FROM st_months WHERE month = '2026-12'").run();
  }
});

test('kein Überlauf bei 390 px', async () => {
  for (const theme of ['dark', 'light']) {
    const { page, context, errors } = await open('jonas', 'jonas-passwort-12', theme, '/stunden.html');
    await page.locator('#stEntries .ms-entry').first().waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'Seite breiter als 390 px');
    await page.locator('#stEntries .ms-entry', { hasText: 'Lager' }).getByRole('button', { name: /Bearbeiten/ }).click();
    await page.locator('#stModal').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#stLabel').inputValue(), 'Lager');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'Fenster breiter als 390 px');
    await page.locator('#stModal').getByRole('button', { name: 'Abbrechen' }).click();
    await page.locator('#stModal').waitFor({ state: 'hidden' });
    // Monatsleiste: zurück in den Vormonat und wieder vor.
    await page.locator('#stPrev').click();
    await page.locator('#stMonthName').getByText('November 2026').waitFor();
    assert.equal(await page.locator('#stEntries .ms-entry').count(), 0);
    await page.locator('#stNext').click();
    await page.locator('#stMonthName').getByText('Dezember 2026').waitFor();
    assert.equal(await page.locator('#stNext').isDisabled(), true);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('Löschen eines eigenen Eintrags', async () => {
  const { page, context, errors } = await open('jonas', 'jonas-passwort-12', 'dark', '/stunden.html');
  const row = page.locator('#stEntries .ms-entry', { hasText: 'Lager' });
  await row.waitFor();
  await row.getByRole('button', { name: /Bearbeiten/ }).click();
  const modal = page.locator('#stModal');
  await modal.getByRole('button', { name: 'Löschen' }).click();
  await modal.getByRole('button', { name: 'Wirklich löschen' }).click();
  await modal.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => !document.querySelector('#stEntries').textContent.includes('Lager'));
  assert.equal((await page.locator('#stTotal').textContent()).trim(), '7:30 h');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Eingesprungen: Event ohne Einteilung wählen und eintragen', async () => {
  for (const theme of ['dark', 'light']) {
    const { page, context, errors } = await open('jonas', 'jonas-passwort-12', theme, '/stunden.html');
    await page.getByRole('button', { name: 'Stunden eintragen' }).click();
    const modal = page.locator('#stModal');
    await modal.waitFor({ state: 'visible' });
    await page.locator('#stKindEvent').check();
    const group = page.locator('#stEvent optgroup[label="Weitere Events (eingesprungen)"]');
    assert.equal(await group.locator('option', { hasText: 'Firmenfeier Beispiel' }).count(), 1);
    await page.locator('#stEvent').selectOption({ label: (await group.locator('option').first().textContent()) });
    assert.equal(await page.locator('#stDay').inputValue(), '2026-12-12');
    assert.equal(await page.locator('#stStart').inputValue(), '', 'keine geplanten Zeiten');
    assert.equal(await page.locator('#stEventHint').isVisible(), true);
    assert.match(await page.locator('#stEvent option:checked').textContent(), /Firmenfeier Beispiel, Sa 12\.12\.$/, 'Ende um Mitternacht zählt zum Vortag');
    await page.screenshot({ path: `/tmp/claude-0/s/509297034888/scratchpad/einspringen-${theme}.png` });
    if (theme === 'dark') {
      await page.locator('#stStart').fill('18:00');
      await page.locator('#stEnd').fill('22:00');
      await modal.getByRole('button', { name: 'Speichern' }).click();
      await modal.waitFor({ state: 'hidden' });
      await page.locator('#stEntries .ms-entry', { hasText: 'Firmenfeier Beispiel' }).waitFor();
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('Gesetzliche Pause wird immer abgezogen, auch wenn weniger eingetragen ist', async () => {
  const { page, context, errors } = await open('jonas', 'jonas-passwort-12', 'dark', '/stunden.html');
  await page.getByRole('button', { name: 'Stunden eintragen' }).click();
  const modal = page.locator('#stModal');
  await modal.waitFor({ state: 'visible' });
  await page.locator('#stKindOther').check();
  await page.locator('#stLabel').fill('Packen');
  await page.locator('#stDay').fill('2026-12-16');
  await page.locator('#stStart').fill('09:00');
  await page.locator('#stEnd').fill('16:00');
  await page.locator('#stPause').fill('10');
  assert.match(await page.locator('#stPauseHint').textContent(), /mindestens 30/);
  assert.match(await page.locator('#stDuration').textContent(), /6:30 h\s*mit 30 min gesetzlicher Pause/);
  await page.screenshot({ path: '/tmp/claude-0/s/509297034888/scratchpad/pflichtpause.png' });
  await modal.getByRole('button', { name: 'Speichern' }).click();
  await modal.waitFor({ state: 'hidden' });
  const row = page.locator('#stEntries .ms-entry', { hasText: 'Packen' });
  await row.waitFor();
  assert.match(await row.textContent(), /Pause 30 min/);
  assert.match(await row.textContent(), /6:30 h/);
  assert.deepEqual(errors, []);
  await context.close();
});

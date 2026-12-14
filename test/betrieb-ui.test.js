'use strict';
// Rentman-Ablösung, Phase 0 im Browser: Die Kachel „Projekte (Test)“ sieht nur der Entwickler-Admin. Auf der Seite
// schaltet er Zugang und Testkonto, schickt die Probe-Nachricht und sieht die Bestandsaufnahme. Nur Testpersonen.
process.env.PORTAL_ENTWICKLER = 'entwickler';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser, cookies = {}, ids = {};
before(async () => {
  portal = await startPortal();
  ids.dev = portal.addUser('entwickler', 'passwort-dev-1', 'admin', 'Entwickler Konto');
  ids.buero = portal.addUser('buero', 'passwort-buero-1', 'admin', 'Buero Konto');
  ids.testMa = portal.addUser('test-ma', 'passwort-test-1', 'employee', 'Test Person');
  for (const [key, user, pw] of [['dev', 'entwickler', 'passwort-dev-1'], ['buero', 'buero', 'passwort-buero-1']]) {
    const c = portal.client();
    assert.equal((await c.login(user, pw)).status, 200);
    cookies[key] = c.cookie;
  }
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function open(who, url, { width = 1280, routes } = {}) {
  const [name, ...rest] = cookies[who].split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (routes) await routes(page);
  await page.goto(portal.base + url);
  return { context, page, errors };
}

const BERICHT = {
  at: '2026-12-13T10:00:00.000Z',
  endpoints: [
    { path: '/contacts', status: 'ok', count: 412, fields: [
      { name: 'type', filled: 400, pct: 97, kind: 'text', values: [{ wert: 'company', anzahl: 300 }, { wert: 'private', anzahl: 100 }], verschiedene: 2 },
      { name: 'created', filled: 412, pct: 100, kind: 'datum', range: ['2019-03', '2026-12'] },
    ] },
    { path: '/projects', status: 'ok', count: 30000, abgeschnitten: true, fields: [
      { name: 'number', filled: 30000, pct: 100, kind: 'text', patterns: [{ muster: '9999', anzahl: 30000 }] },
    ] },
    { path: '/vehicles', status: 'nicht verfügbar' },
    { path: '/crew', status: 'fehler', fehler: 'Fehler 500' },
  ],
};
const json = body => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

test('Kachel „Projekte (Test)“ nur für den Entwickler', async () => {
  for (const [who, expected] of [['buero', false], ['dev', true]]) {
    const { context, page, errors } = await open(who, '/admin.html');
    await page.waitForSelector('#view-home a.prog-card');
    await page.waitForFunction(() => document.getElementById('greeting') === null || document.body.innerText.length > 0);
    await page.waitForLoadState('networkidle');
    const text = await page.locator('#controllingList').innerText();
    assert.equal(/Projekte \(Test\)/i.test(text), expected, who);
    if (expected) assert.equal(await page.locator('#controllingList a[href="/betrieb/"]').count(), 1);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('Seite: Kopfzeile, Modus, Zugang schalten und Testkonto setzen', async () => {
  let { context, page, errors } = await open('dev', '/betrieb/');
  await page.waitForSelector(`[data-user-id="${ids.testMa}"]`);
  assert.match(await page.locator('header h1').innerText(), /Projekte \(Test\)/i);
  assert.equal(await page.locator('header a.portal-back[href="/zurueck"]').count(), 1);
  await page.waitForSelector('header .theme-menu-btn');
  assert.match(await page.evaluate(() => document.querySelector('header .theme-menu').nextElementSibling.className), /portal-back/);
  assert.match(await page.locator('#modusTitle').innerText(), /Schattenbetrieb/i);
  assert.match(await page.locator('#modus').innerText(), /Rentman führt, die App liest nur mit/i);

  const row = page.locator(`[data-user-id="${ids.testMa}"]`);
  assert.match(await row.innerText(), /Test Person/);
  const access = row.locator('input[data-kind="access"]');
  const testFlag = row.locator('input[data-kind="test"]');
  assert.equal(await access.isChecked(), false);
  assert.equal(await testFlag.isChecked(), false);
  // Schalter haben einen Namen für Vorleseprogramme und sind per Tastatur bedienbar
  assert.match(await access.getAttribute('aria-label'), /Neue Bereiche sehen.*Test Person/);
  // Erst Testkonto, dann Zugang: Für ein Testkonto fragt die Seite nicht nach
  await Promise.all([page.waitForResponse(r => r.url().includes('/api/betrieb/users/') && r.request().method() === 'PUT'), row.locator('.switch').nth(1).click()]);
  await Promise.all([page.waitForResponse(r => r.url().includes('/api/betrieb/users/') && r.request().method() === 'PUT'), access.focus().then(() => page.keyboard.press('Space'))]);
  assert.equal(portal.db.prepare('SELECT is_test FROM users WHERE id = ?').get(ids.testMa).is_test, 1);
  assert.ok(portal.db.prepare('SELECT 1 FROM bt_access WHERE user_id = ?').get(ids.testMa));

  // Admins können kein Testkonto sein, der Entwickler hat immer Zugang
  const buero = page.locator(`[data-user-id="${ids.buero}"]`);
  assert.equal(await buero.locator('input[data-kind="test"]').count(), 0);
  const dev = page.locator(`[data-user-id="${ids.dev}"]`);
  assert.equal(await dev.locator('input[data-kind="access"]').isChecked(), true);
  assert.equal(await dev.locator('input[data-kind="access"]').isDisabled(), true);
  assert.deepEqual(errors, []);
  await context.close();

  ({ context, page, errors } = await open('dev', '/betrieb/'));
  await page.waitForSelector(`[data-user-id="${ids.testMa}"]`);
  const again = page.locator(`[data-user-id="${ids.testMa}"]`);
  assert.equal(await again.locator('input[data-kind="access"]').isChecked(), true);
  assert.equal(await again.locator('input[data-kind="test"]').isChecked(), true);
  await context.close();
});

test('Schalter springt zurück und zeigt eine Meldung, wenn das Speichern scheitert', async () => {
  const { context, page } = await open('dev', '/betrieb/', { routes: p => p.route('**/api/betrieb/users/*', r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Interner Fehler. Bitte erneut versuchen."}' })) });
  await page.waitForSelector(`[data-user-id="${ids.buero}"]`);
  const access = page.locator(`[data-user-id="${ids.buero}"] input[data-kind="access"]`);
  assert.equal(await access.isChecked(), false);
  page.on('dialog', d => d.accept());
  await page.locator(`[data-user-id="${ids.buero}"] .switch`).first().click();
  await page.waitForFunction(() => /nicht gespeichert/i.test(document.getElementById('zugangMsg').textContent));
  assert.equal(await access.isChecked(), false);
  await context.close();
});

test('Probe-Nachricht zeigt, wie viele Konten und Geräte erreicht wurden', async () => {
  const { context, page } = await open('dev', '/betrieb/', { routes: p => p.route('**/api/betrieb/probe', r => r.fulfill(json({ empfaenger: 2, gesendet: 3, fehler: 0 }))) });
  await page.waitForSelector('#probeBtn');
  await page.click('#probeBtn');
  await page.waitForFunction(() => document.getElementById('probeMsg').textContent.trim().length > 0);
  assert.equal((await page.locator('#probeMsg').innerText()).trim(), 'An 2 Konten geschickt, 3 Geräte erreicht.');
  await context.close();
});

test('Probe-Nachricht ohne erreichtes Gerät sagt, woran es liegen kann', async () => {
  const { context, page } = await open('dev', '/betrieb/', { routes: p => p.route('**/api/betrieb/probe', r => r.fulfill(json({ empfaenger: 1, gesendet: 0, fehler: 0 }))) });
  await page.waitForSelector('#probeBtn');
  await page.click('#probeBtn');
  await page.waitForFunction(() => document.getElementById('probeMsg').textContent.trim().length > 0);
  assert.match(await page.locator('#probeMsg').innerText(), /Kein Gerät erreicht/);
  await context.close();
});

test('Probe-Nachricht: vorher steht da, an wen sie geht; Zugang für ein echtes Konto nur nach Rückfrage', async () => {
  const { context, page, errors } = await open('dev', '/betrieb/');
  await page.waitForSelector(`[data-user-id="${ids.buero}"]`);
  const an = async () => (await page.locator('#probeAn').innerText()).trim();
  assert.equal(await an(), 'Geht an: Entwickler Konto, Test Person');

  const access = page.locator(`[data-user-id="${ids.buero}"] input[data-kind="access"]`);
  const sw = page.locator(`[data-user-id="${ids.buero}"] .switch`).first();
  const asked = [];
  let answer = 'dismiss';
  page.on('dialog', (d) => { asked.push(d.message()); return answer === 'accept' ? d.accept() : d.dismiss(); });

  // Abgelehnt: nichts wird gespeichert, der Schalter bleibt aus
  await sw.click();
  await page.waitForFunction(() => true);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /Buero Konto ist kein Testkonto/);
  assert.match(asked[0], /Nachrichten/);
  assert.equal(await access.isChecked(), false);
  assert.equal(portal.db.prepare('SELECT COUNT(*) AS n FROM bt_access WHERE user_id = ?').get(ids.buero).n, 0);
  assert.equal(await an(), 'Geht an: Entwickler Konto, Test Person');

  // Bestätigt: gespeichert, und die Zeile unter dem Knopf nennt die Person sofort
  answer = 'accept';
  await Promise.all([page.waitForResponse(r => r.url().includes(`/api/betrieb/users/${ids.buero}`) && r.request().method() === 'PUT'), sw.click()]);
  await page.waitForFunction(() => /Buero Konto/.test(document.getElementById('probeAn').textContent));
  assert.equal(await an(), 'Geht an: Buero Konto, Entwickler Konto, Test Person');
  assert.equal(portal.db.prepare('SELECT COUNT(*) AS n FROM bt_access WHERE user_id = ?').get(ids.buero).n, 1);

  // Ausschalten fragt nicht nach
  await Promise.all([page.waitForResponse(r => r.url().includes(`/api/betrieb/users/${ids.buero}`) && r.request().method() === 'PUT'), sw.click()]);
  await page.waitForFunction(() => !/Buero Konto/.test(document.getElementById('probeAn').textContent));
  assert.equal(asked.length, 2);
  assert.equal(portal.db.prepare('SELECT COUNT(*) AS n FROM bt_access WHERE user_id = ?').get(ids.buero).n, 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Service Worker: die Seite wird nirgends gespeichert und ist ohne Netz nicht aufrufbar', async () => {
  const [name, ...rest] = cookies.dev.split('=');
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });   // hier mit Service Worker
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  await page.goto(portal.base + '/admin.html');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.goto(portal.base + '/betrieb/');
  await page.waitForSelector(`[data-user-id="${ids.testMa}"]`);
  assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), true);
  const stored = await page.evaluate(async () => {
    const out = [];
    for (const key of await caches.keys()) for (const req of await (await caches.open(key)).keys()) out.push(new URL(req.url).pathname);
    return out;
  });
  // Gegenprobe: die Admin-Seite liegt im Speicher, die Seite des Bereichs nicht
  assert.ok(stored.includes('/admin.html'));
  assert.deepEqual(stored.filter(p => /betrieb/i.test(p)), []);
  await context.setOffline(true);
  await assert.rejects(page.goto(portal.base + '/betrieb/'));
  await context.setOffline(false);
  await context.close();
});

test('Bestandsaufnahme: Hinweis, den Bericht vor dem Weitergeben durchzulesen', async () => {
  const { context, page } = await open('dev', '/betrieb/');
  await page.waitForSelector('#bestandStart');
  const help = await page.locator('#h-bestand + .bt-help').innerText();
  assert.match(help, /ab drei gleichen Einträgen/);
  assert.match(help, /Lies ihn trotzdem kurz durch, bevor du ihn weitergibst/);
  assert.doesNotMatch(help, /zeigt keine Namen/);
  await context.close();
});

test('Bestandsaufnahme zeigt Ergebnis, Felder und Kopierknopf', async () => {
  const { context, page, errors } = await open('dev', '/betrieb/', { routes: p => p.route('**/api/betrieb/bestand', r => r.fulfill(json({ laeuft: false, stand: null, bericht: BERICHT, text: 'Bestandsaufnahme Rentman vom 13.12.2026\n', fehler: null }))) });
  await page.waitForSelector('#bestandList [data-path="/contacts"]');
  const contacts = page.locator('#bestandList [data-path="/contacts"]');
  assert.match(await contacts.locator('summary').innerText(), /\/contacts/);
  assert.match(await contacts.locator('summary').innerText(), /412/);
  await contacts.locator('summary').click();
  const table = await contacts.locator('table').innerText();
  assert.match(table, /type/);
  assert.match(table, /97 %/);
  assert.match(table, /company \(300\)/);
  assert.match(table, /2019-03 bis 2026-12/);
  assert.match(await page.locator('#bestandList [data-path="/projects"] summary').innerText(), /mehr vorhanden/i);
  assert.match(await page.locator('#bestandList [data-path="/vehicles"]').innerText(), /nicht verfügbar/i);
  assert.match(await page.locator('#bestandList [data-path="/crew"]').innerText(), /Fehler 500/);
  assert.match(await page.locator('#bestandMeta').innerText(), /13\.12\.2026/);
  assert.equal(await page.locator('#bestandCopy').isVisible(), true);
  assert.match(await page.locator('#bestandCopy').innerText(), /Als Text kopieren/i);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Bestandsaufnahme: ohne Bericht ein Hinweis, während des Laufs der Stand, Fehler sichtbar', async () => {
  let state = { laeuft: false, stand: null, bericht: null, text: '', fehler: null };
  const { context, page } = await open('dev', '/betrieb/', { routes: async (p) => {
    await p.route('**/api/betrieb/bestand', (r) => {
      if (r.request().method() === 'POST') { state = { ...state, laeuft: true, stand: '/contacts' }; return r.fulfill({ status: 202, contentType: 'application/json', body: '{"laeuft":true}' }); }
      return r.fulfill(json(state));
    });
  } });
  await page.waitForSelector('#bestandStart');
  await page.waitForFunction(() => /Noch keine Bestandsaufnahme/.test(document.getElementById('bestandMeta').textContent));
  assert.equal(await page.locator('#bestandCopy').isVisible(), false);
  await page.click('#bestandStart');
  await page.waitForFunction(() => /Läuft/.test(document.getElementById('bestandMeta').textContent));
  assert.match(await page.locator('#bestandMeta').innerText(), /\/contacts/);
  assert.equal(await page.locator('#bestandStart').isDisabled(), true);
  state = { laeuft: false, stand: null, bericht: null, text: '', fehler: 'Rentman hat den Zugang abgelehnt.' };
  await page.evaluate(() => window.betriebPollNow());
  await page.waitForFunction(() => /Zugang abgelehnt/.test(document.getElementById('bestandMsg').textContent));
  assert.equal(await page.locator('#bestandStart').isDisabled(), false);
  await context.close();
});

test('Handy 390 px: nichts ragt seitlich hinaus, Schalter gut tippbar', async () => {
  const { context, page } = await open('dev', '/betrieb/', { width: 390, routes: p => p.route('**/api/betrieb/bestand', r => r.fulfill(json({ laeuft: false, stand: null, bericht: BERICHT, text: 'x', fehler: null }))) });
  await page.waitForSelector(`[data-user-id="${ids.testMa}"]`);
  await page.waitForSelector('#bestandList [data-path="/contacts"]');
  await page.locator('#bestandList [data-path="/contacts"] summary').click();
  const m = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    label: Math.min(...[...document.querySelectorAll('.bt-toggle')].map(l => l.getBoundingClientRect().height)),
  }));
  assert.ok(m.scroll <= 390, `Breite ${m.scroll}`);
  assert.ok(m.label >= 44, `Schalterzeile ${m.label}px`);
  await context.close();
});

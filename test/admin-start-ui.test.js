'use strict';
// Q3: Die Admin-Startseite meldet „Alles erledigt“ nur, wenn alle Quellen geladen wurden. Fehlt die Buchhaltung
// oder scheitert das Laden, steht dort ein Hinweis statt einer falschen Entwarnung. Nur Testpersonen.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser, cookie;
before(async () => {
  portal = await startPortal();
  portal.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  const c = portal.client();
  assert.equal((await c.login('chef', 'geheim-passwort-1')).status, 200);
  cookie = c.cookie;
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function attention({ auslagen, employees } = {}) {
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  if (auslagen) await page.route('**/buchhaltung/api/auslagen/count', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(auslagen) }));
  if (employees) await page.route('**/api/admin/employees', r => r.fulfill(employees));
  await page.goto(portal.base + '/admin.html');
  await page.waitForSelector('#attentionList .att-item, #attentionList .att-done');
  const text = await page.locator('#attentionList').innerText();
  await context.close();
  return text;
}

test('Buchhaltung nicht erreichbar: Hinweis statt „Alles erledigt“', async () => {
  const text = await attention();
  assert.match(text, /Buchhaltung gerade nicht erreichbar/);
  assert.match(text, /offene Auslagen unbekannt/);
  assert.doesNotMatch(text, /Alles erledigt/);
});

test('Alles geladen und nichts offen: „Alles erledigt“', async () => {
  const id = portal.addUser('test.eins', 'pw-eins-12345', 'employee', 'Testperson Eins');
  try {
    const text = await attention({ auslagen: { offen: 0, totalCents: 0 } });
    assert.match(text, /Alles erledigt/);
  } finally { portal.db.prepare('DELETE FROM users WHERE id = ?').run(id); }
});

test('Leere Mitarbeiterliste: „Noch keine Mitarbeiter“; Liste nicht geladen: kein solcher Hinweis, keine Entwarnung', async () => {
  let text = await attention({ auslagen: { offen: 0, totalCents: 0 } });
  assert.match(text, /Noch keine Mitarbeiter angelegt/);
  text = await attention({ auslagen: { offen: 0, totalCents: 0 }, employees: { status: 500, contentType: 'application/json', body: '{"error":"x"}' } });
  assert.doesNotMatch(text, /Noch keine Mitarbeiter/);
  assert.doesNotMatch(text, /Alles erledigt/);
  assert.match(text, /nicht geladen/);
});

'use strict';
// Benachrichtigungen lassen sich nicht erzwingen, aber: Der Hinweis bei Mitarbeitern bleibt stehen, bis sie an sind
// (mit Hilfe bei Sperre und am iPhone ohne Home-Bildschirm), und der Admin sieht, wer sie noch nicht eingeschaltet hat.
// Nur Testpersonen und erfundene Daten.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');

let portal, browser, ids;
before(async () => {
  portal = await startPortal();
  browser = await chromium.launch();
  portal.addUser('chef', 'pw-chef-123456', 'admin', 'Max Muster');
  ids = {
    mit: portal.addUser('mit', 'pw-mit-1234567', 'employee', 'Mia Mitpush'),
    ohne: portal.addUser('ohne', 'pw-ohne-123456', 'employee', 'Olaf Ohnepush'),
    nie: portal.addUser('nie', 'pw-nie-1234567', 'employee', 'Nina Nieangemeldet'),
  };
  portal.db.prepare("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, 'https://push.example.invalid/1', 'k', 'a')").run(ids.mit);
  portal.db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id IN (?, ?)").run(ids.mit, ids.ohne);
  portal.db.prepare('UPDATE users SET last_login_at = NULL WHERE id = ?').run(ids.nie);
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function pageAs(user, pw, opts = {}) {
  const c = portal.client();
  assert.equal((await c.login(user, pw)).status, 200);
  if (user !== 'chef') portal.db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE username = ?").run(user);
  const [name, ...rest] = c.cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...opts });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  return { context, page: await context.newPage(), client: c };
}

test('Mitarbeiterliste sagt, wer Benachrichtigungen an hat', async () => {
  const c = portal.client();
  await c.login('chef', 'pw-chef-123456');
  const r = await c.call('GET', '/api/admin/employees');
  assert.equal(r.status, 200);
  const by = Object.fromEntries(r.json.map(u => [u.username, u.push]));
  assert.deepEqual([by.mit, by.ohne, by.nie], [true, false, false]);
});

test('Admin: Startseite meldet Mitarbeiter ohne Benachrichtigungen, Liste zeigt es je Person', async () => {
  const { context, page } = await pageAs('chef', 'pw-chef-123456', { serviceWorkers: 'block' });
  try {
    await page.goto(portal.base + '/admin.html');
    const item = page.locator('#attentionList .att-item', { hasText: 'ohne Benachrichtigungen' });
    await item.waitFor();
    const text = await item.innerText();
    assert.match(text, /1 Mitarbeiter ohne Benachrichtigungen/);
    assert.match(text, /Olaf Ohnepush/);
    assert.doesNotMatch(text, /Mia Mitpush|Nina/, 'wer sich nie angemeldet hat, zählt hier nicht');
    await item.click();
    const row = page.locator('.employee-row', { hasText: 'Olaf Ohnepush' });
    await row.waitFor();
    assert.match(await row.innerText(), /Benachrichtigungen aus/);
    assert.match(await page.locator('.employee-row', { hasText: 'Mia Mitpush' }).innerText(), /Benachrichtigungen an/);
  } finally { await context.close(); }
});

test('Admin: Startseite meldet Mitarbeiter, die sich noch nie angemeldet haben', async () => {
  const { context, page } = await pageAs('chef', 'pw-chef-123456', { serviceWorkers: 'block' });
  try {
    await page.goto(portal.base + '/admin.html');
    const item = page.locator('#attentionList .att-item', { hasText: 'noch nie angemeldet' });
    await item.waitFor();
    const text = await item.innerText();
    assert.match(text, /1 Mitarbeiter noch nie angemeldet/);
    assert.match(text, /Nina/);
    assert.doesNotMatch(text, /Mia Mitpush|Olaf Ohnepush|Chef/, 'nur wer sich nie angemeldet hat, keine Admins');
    await item.click();
    await page.locator('.employee-row', { hasText: 'Nina' }).waitFor();
  } finally { await context.close(); }
});

test('Mitarbeiter: Hinweis bleibt stehen, bis Benachrichtigungen an sind (kein Wegtippen)', async () => {
  const { context, page } = await pageAs('ohne', 'pw-ohne-123456');
  try {
    await page.addInitScript(() => {
      // Normalfall am Handy: noch nicht gefragt (headless Chromium meldet sonst „blockiert“)
      Object.defineProperty(Notification, 'permission', { get: () => 'default' });
      localStorage.setItem('pushReminderDismissedUntil', String(Date.now() + 864e5));
    });
    await page.goto(portal.base + '/employee.html');
    const hint = page.locator('#pushHint');
    await hint.waitFor();
    assert.match(await hint.innerText(), /Benachrichtigungen/);
    assert.equal(await hint.getByRole('button', { name: 'Einschalten' }).count(), 1);
    assert.equal(await hint.locator('[aria-label="Hinweis ausblenden"]').count(), 0, 'nicht wegtippbar');
  } finally { await context.close(); }
});

test('Mitarbeiter: im Handy blockiert, Hinweis erklärt die Freigabe', async () => {
  const { context, page } = await pageAs('ohne', 'pw-ohne-123456');
  try {
    await page.addInitScript(() => Object.defineProperty(Notification, 'permission', { get: () => 'denied' }));
    await page.goto(portal.base + '/employee.html');
    const hint = page.locator('#pushHint');
    await hint.waitFor();
    assert.match(await hint.innerText(), /blockiert/i);
    assert.match(await hint.innerText(), /Einstellungen/);
    assert.equal(await hint.getByRole('button', { name: 'Einschalten' }).count(), 0);
  } finally { await context.close(); }
});

test('Mitarbeiter: iPhone im Browser, Hinweis erklärt „Zum Home-Bildschirm“', async () => {
  const { context, page } = await pageAs('ohne', 'pw-ohne-123456', {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
  try {
    await page.addInitScript(() => { delete window.PushManager; });
    await page.goto(portal.base + '/employee.html');
    const hint = page.locator('#pushHint');
    await hint.waitFor();
    assert.match(await hint.innerText(), /Home-Bildschirm/);
    assert.equal(await hint.getByRole('button', { name: 'Einschalten' }).count(), 0);
  } finally { await context.close(); }
});

'use strict';
// Admin sieht eine Abschlussliste unter „Offen“, sobald die Mitarbeiter sie ausfüllen können (ab Beginn am letzten
// Event-Tag), nicht erst nach dem Ende. Die Startseite zählt sie erst nach dem Ende. Nur Testdaten.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');
const { applySync } = require('../modules/eventabschluss/sync');
const { setMeta } = require('../modules/eventabschluss/schema');

const H = 3600 * 1000;
const iso = ms => new Date(ms).toISOString();
let P, admin, browser, end;

before(async () => {
  P = await startPortal();
  browser = await chromium.launch();
  P.addUser('chef', 'passwort-chef-1', 'admin', 'Chef');
  P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  const now = Date.now();
  end = now + 4 * H;
  applySync(P.db, {
    crew: [{ id: '7', name: 'Max Beispiel', email: null }],
    projects: [
      { id: '20', number: '2000', name: 'Laufendes Fest', statusName: 'Bestätigt' },
      { id: '21', number: '2001', name: 'Morgiges Fest', statusName: 'Bestätigt' },
    ],
    assignments: [
      { projectId: '20', crewId: '7', start: iso(now - 2 * H), end: iso(end) },
      { projectId: '21', crewId: '7', start: iso(now + 24 * H), end: iso(now + 30 * H) },
    ],
  }, now);
  setMeta(P.db, 'ab', '2000-01-01');
  admin = P.client();
  await admin.login('chef', 'passwort-chef-1');
});
after(async () => { if (browser) await browser.close(); if (P) P.close(); });

test('Laufendes Event steht für den Admin schon unter „Offen“, ein morgiges noch nicht', async () => {
  const r = await admin.call('GET', '/api/admin/eventabschluss');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.open.map(e => e.projectId), ['20']);
  assert.equal(r.json.open[0].isOpen, false);
  assert.equal(r.json.open[0].overdue, false);
  assert.equal(r.json.counts.overdue, 0);
});

test('Unterseite zeigt „läuft“ mit Ende, die Startseite zählt das laufende Event nicht', async () => {
  const [name, ...rest] = admin.cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: P.base }]);
  const page = await context.newPage();
  try {
    // Erst die Unterseite (Sprung per #eventabschluss lädt nur beim ersten Aufruf der Seite), dann die Startseite neu.
    await page.goto(P.base + '/admin.html#eventabschluss');
    const row = page.locator('#eaLists [data-ea="20"]');
    await row.waitFor();
    const hhmm = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(end));
    assert.match(await row.innerText(), new RegExp(`läuft, Ende ${hhmm}`));
    await page.reload();
    await page.waitForSelector('#attentionList .att-item, #attentionList .att-done');
    assert.doesNotMatch(await page.locator('#attentionList').innerText(), /Abschlussliste/);
  } finally { await context.close(); }
});

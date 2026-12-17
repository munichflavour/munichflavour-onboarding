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

async function attention({ auslagen, employees, payables, ea, pruefen, postfach, personal = { count: 0 } } = {}) {
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  if (auslagen) await page.route('**/buchhaltung/api/auslagen/count', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(auslagen) }));
  if (employees) await page.route('**/api/admin/employees', r => r.fulfill(employees));
  if (ea) await page.route('**/api/admin/eventabschluss', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ea) }));
  // Personalakten haben eigene Tests (personal-admin-ui); hier zählt nur, was der Test vorgibt.
  await page.route('**/api/admin/personal/count', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(personal) }));
  if (pruefen) await page.route('**/buchhaltung/api/pruefen/count', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(pruefen) }));
  if (postfach) await page.route('**/buchhaltung/api/postfach/count', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(postfach) }));
  if (payables) await page.route('**/buchhaltung/api/zu-bezahlen/count', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payables) }));
  await page.goto(portal.base + '/admin.html');
  await page.waitForSelector('#attentionList .att-item, #attentionList .att-done');
  const text = await page.locator('#attentionList').innerText();
  lastTitle = await page.locator('#homeTitle').innerText();
  await context.close();
  return text;
}
let lastTitle = '';

test('Buchhaltung nicht erreichbar: Hinweis statt „Alles erledigt“', async () => {
  const text = await attention();
  assert.match(text, /Buchhaltung gerade nicht erreichbar/);
  assert.match(text, /offene Auslagen unbekannt/);
  assert.doesNotMatch(text, /Alles erledigt/);
});

// Eine Person, die die App nutzt: angemeldet und Benachrichtigungen an (sonst meldet die Startseite sie).
const aktiv = id => {
  portal.db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(id);
  portal.db.prepare("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, 'k', 'a')").run(id, `https://fcm.googleapis.com/test-${id}`);
};

test('Alles geladen und nichts offen: „Alles erledigt“', async () => {
  const id = portal.addUser('test.eins', 'pw-eins-12345', 'employee', 'Testperson Eins');
  aktiv(id);
  try {
    const text = await attention({ auslagen: { offen: 0, totalCents: 0 } });
    assert.match(text, /Alles erledigt/);
  } finally { portal.db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(id); portal.db.prepare('DELETE FROM users WHERE id = ?').run(id); }
});

test('Leere Mitarbeiterliste: „Noch keine Mitarbeiter“; Liste nicht geladen: kein solcher Hinweis, keine Entwarnung', async () => {
  let text = await attention({ auslagen: { offen: 0, totalCents: 0 } });
  assert.match(text, /Noch keine Mitarbeiter angelegt/);
  text = await attention({ auslagen: { offen: 0, totalCents: 0 }, employees: { status: 500, contentType: 'application/json', body: '{"error":"x"}' } });
  assert.doesNotMatch(text, /Noch keine Mitarbeiter/);
  assert.doesNotMatch(text, /Alles erledigt/);
  assert.match(text, /nicht geladen/);
});

test('Startseite: Hinweise, Schnellaktionen, dann Events, Team und Controlling; nichts mehr „Zuletzt hochgeladen“', async () => {
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  try {
    await page.goto(portal.base + '/admin.html');
    await page.waitForSelector('#view-home a.prog-card');
    const heads = await page.locator('#view-home .home-block .section-title').allTextContents();
    assert.deepEqual(heads.map(h => h.trim()), ['Braucht deine Aufmerksamkeit', 'Schnellaktionen', 'Nächste 7 Tage', 'Events', 'Team', 'Controlling']);
    // Nur sichtbare Kacheln (die Kachel „Stunden“ steht versteckt im Team-Bereich, solange der Server sie nicht zeigt).
    const titles = sel => page.locator(`${sel} .prog-card:visible .prog-title`).allTextContents().then(t => t.map(x => x.trim()));
    assert.deepEqual(await titles('#eventsList'), ['Eventabschlüsse', 'Verfügbarkeiten', 'Anfragen', 'Kartengenerator', 'Catering-Kalkulator']);
    assert.deepEqual(await titles('#teamList'), ['Mitarbeiter', 'Codes', 'Ankündigungen', 'Dokumente']);
    assert.deepEqual(await titles('#controllingList'), ['Buchhaltung', 'Finanzen']);
    assert.equal(await page.locator('#recentDocs').count(), 0);
    assert.equal(await page.getByText('Zuletzt hochgeladen').count(), 0);
  } finally { await context.close(); }
});

test('Ohne Reiter: Startseite führt über Events und Team in die Bereiche, „Start“ und die Zurück-Geste führen zurück', async () => {
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  try {
    await page.goto(portal.base + '/admin.html');
    assert.equal(await page.locator('nav.tabs, .tab-btn').count(), 0, 'keine Reiterleiste mehr');
    const ids = await page.locator('#eventsList button.prog-card, #teamList button.prog-card').evaluateAll(bs => bs.map(b => b.id));
    assert.deepEqual(ids, ['nav-eventabschluss', 'nav-verfuegbarkeiten', 'nav-employees', 'nav-codes', 'nav-announcements', 'nav-documents']);
    const visible = () => page.evaluate(() => ['home', 'documents', 'employees', 'announcements', 'codes', 'eventabschluss']
      .filter(t => !document.getElementById(`view-${t}`).classList.contains('hidden')));

    await page.click('#nav-employees');
    assert.deepEqual(await visible(), ['employees']);
    await page.locator('header a.portal-back:visible').click();
    assert.deepEqual(await visible(), ['home']);

    await page.click('#nav-codes');
    assert.deepEqual(await visible(), ['codes']);
    await page.goBack();
    await page.waitForFunction(() => !document.getElementById('view-home').classList.contains('hidden'));
    assert.deepEqual(await visible(), ['home']);
    assert.match(page.url(), /\/admin\.html$/, 'Zurück bleibt im Admin-Bereich');
  } finally { await context.close(); }
});

test('Rechnungen mit Frist in 7 Tagen oder überfällig: Hinweis mit Summe, führt zu Zu bezahlen', async () => {
  let text = await attention({ auslagen: { offen: 0, totalCents: 0 }, payables: { offen: 3, totalCents: 60950, ueberfaellig: 1, baldFaellig: 2 } });
  assert.match(text, /1 Rechnung überfällig/);
  assert.match(text, /3 Rechnungen offen, zusammen 609,50 EUR/);
  text = await attention({ auslagen: { offen: 0, totalCents: 0 }, payables: { offen: 2, totalCents: 1000, ueberfaellig: 0, baldFaellig: 2 } });
  assert.match(text, /2 Rechnungen bald fällig/);
  text = await attention({ auslagen: { offen: 0, totalCents: 0 }, payables: { offen: 2, totalCents: 1000, ueberfaellig: 0, baldFaellig: 0 } });
  assert.doesNotMatch(text, /Rechnung/);
});

test('Klick auf den Rechnungs-Hinweis öffnet Zu bezahlen in der Buchhaltung', async () => {
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  await page.route('**/buchhaltung/api/auslagen/count', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"offen":0,"totalCents":0}' }));
  await page.route('**/buchhaltung/api/zu-bezahlen/count', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"offen":1,"totalCents":100,"ueberfaellig":1,"baldFaellig":1}' }));
  await page.route('**/buchhaltung/', r => r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
  try {
    await page.goto(portal.base + '/admin.html');
    await page.getByRole('button', { name: /1 Rechnung überfällig/ }).click();
    await page.waitForURL(/\/buchhaltung\/#zu-bezahlen$/);
  } finally { await context.close(); }
});

test('Abschlusslisten: offen (gold) und überfällig (rot) getrennt auf der Startseite', async () => {
  const ev = (name, overdue) => ({ projectId: name, name, overdue, isOpen: true, crew: [], start: '2026-12-10T16:00:00Z' });
  const ea = { open: [ev('Sommerfest Test', false), ev('Altes Fest Test', true)], done: [], unmatched: [], ignored: [], toInvoice: [],
    counts: { overdue: 1, unmatched: 0, invoice: 0 }, sync: null };
  const text = await attention({ auslagen: { offen: 0, totalCents: 0 }, ea });
  assert.match(text, /1 Abschlussliste offen\s+Event vorbei, noch nicht ausgefüllt: Sommerfest Test\./);
  assert.match(text, /1 Abschlussliste überfällig\s+Event seit über einem Tag vorbei: Altes Fest Test\./);
  const only = await attention({ auslagen: { offen: 0, totalCents: 0 }, ea: { ...ea, open: [ev('Sommerfest Test', false)], counts: { overdue: 0, unmatched: 0, invoice: 0 } } });
  assert.match(only, /1 Abschlussliste offen/);
  assert.doesNotMatch(only, /überfällig|Alles erledigt/);
});

test('Überschrift der Startseite zeigt, wie viel ansteht; Fehler zählen nicht mit, ohne alles geladen keine Entwarnung', async () => {
  const id = portal.addUser('test.zwei', 'pw-zwei-12345', 'employee', 'Testperson Zwei');
  aktiv(id);
  try {
    await attention({ auslagen: { offen: 0, totalCents: 0 } });
    assert.match(lastTitle, /^alles erledigt$/i);
    await attention({ auslagen: { offen: 2, totalCents: 1000 } });
    assert.match(lastTitle, /^1 Sache wartet auf dich$/i);
    await attention({ auslagen: { offen: 2, totalCents: 1000 }, payables: { offen: 1, totalCents: 500, ueberfaellig: 1, baldFaellig: 1 } });
    assert.match(lastTitle, /^2 Dinge warten auf dich$/i);
    await attention();   // Buchhaltung nicht erreichbar: nur ein Fehler, keine Entwarnung
    assert.match(lastTitle, /^nicht alles geladen$/i);
  } finally { portal.db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(id); portal.db.prepare('DELETE FROM users WHERE id = ?').run(id); }
});

test('Neue Belege in der Prüfliste: „N Belege zu prüfen“, Klick öffnet Belege prüfen in der Buchhaltung', async () => {
  let text = await attention({ auslagen: { offen: 0, totalCents: 0 }, pruefen: { offen: 3 } });
  assert.match(text, /3 Belege zu prüfen\s+Neu hochgeladen oder aus dem Eingang, wartet auf deine Prüfung\./);
  text = await attention({ auslagen: { offen: 0, totalCents: 0 }, pruefen: { offen: 1 } });
  assert.match(text, /1 Beleg zu prüfen/);
  text = await attention({ auslagen: { offen: 0, totalCents: 0 }, pruefen: { offen: 0 } });
  assert.doesNotMatch(text, /zu prüfen/);
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  await page.route('**/buchhaltung/api/auslagen/count', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"offen":0,"totalCents":0}' }));
  await page.route('**/buchhaltung/api/pruefen/count', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"offen":2}' }));
  await page.route('**/buchhaltung/', r => r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
  try {
    await page.goto(portal.base + '/admin.html');
    await page.getByRole('button', { name: /2 Belege zu prüfen/ }).click();
    await page.waitForURL(/\/buchhaltung\/#pruefen$/);
  } finally { await context.close(); }
});

test('Nächste 7 Tage: kommende Events als Zeilen, Tippen zeigt Zeitraum, Team und Getränke', async () => {
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  // Das laufende Event steht in der Karte „Als Nächstes“, das spätere als Zeile
  const now = Date.now(), running = { projectId: '500', number: '2000', name: 'Laufend Test', status: 'Bestätigt', customer: null, location: null,
    start: new Date(now - 3600000).toISOString(), end: new Date(now + 3600000).toISOString(), crew: [], shifts: [], material: [] };
  const week = { events: [running, { projectId: '501', number: '2001', name: 'Sommerfest Test', status: 'Bestätigt',
    customer: 'Kunde Test GmbH', location: { name: 'Halle Test', address: 'Musterweg 3, 80331 München' },
    start: '2030-12-18T15:00:00Z', end: '2030-12-18T22:30:00Z',
    crew: [{ name: 'Testperson Eins', start: '2030-12-18T14:00:00Z', end: '2030-12-18T23:00:00Z', hasAccount: true },
      { name: 'Testperson Zwei', start: '2030-12-18T14:00:00Z', end: '2030-12-18T23:00:00Z', hasAccount: false }],
    material: ['Getränke', 'Hot Drinks'] }] };
  await page.route('**/api/admin/eventabschluss/woche', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(week) }));
  try {
    await page.goto(portal.base + '/admin.html');
    const row = page.locator('#weekList details').first();
    await row.waitFor();
    assert.match(await row.locator('summary').innerText(), /Mi 18\.12\.[\s\S]*16:00[\s\S]*Sommerfest Test/);
    assert.equal(await row.locator('.week-detail').isVisible(), false);
    await row.locator('summary').click();
    const detail = await row.locator('.week-detail').innerText();
    assert.match(detail, /2001/);
    assert.match(detail, /Bestätigt/);
    assert.match(detail, /16:00 bis 23:30/);
    assert.match(detail, /KUNDE\s+Kunde Test GmbH/i);
    assert.match(detail, /ORT\s+Halle Test\s+Musterweg 3, 80331 München/i);
    assert.equal(await row.locator('a[href*="maps"]').count(), 1, 'Adresse öffnet die Karte');
    assert.match(detail, /Testperson Eins\s+15:00 bis 00:00/);
    assert.match(detail, /Testperson Zwei[\s\S]*ohne App-Konto/);
    assert.match(detail, /GETRÄNKE\s+Getränke\s+Hot Drinks/i);
    assert.doesNotMatch(detail, /Bier|undefined/);

    assert.match(await page.locator('#weekNext .ea-next').innerText(), /Laufend Test/);
    assert.equal(await page.locator('#weekList details').count(), 1, 'Event aus der Karte nicht noch einmal als Zeile');
    await page.route('**/api/admin/eventabschluss/woche', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ events: [running] }) }));
    await page.reload();
    await page.getByText('Keine weiteren Events in den nächsten 7 Tagen.').waitFor();
    await page.route('**/api/admin/eventabschluss/woche', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"events":[]}' }));
    await page.reload();
    await page.getByText('Keine Events in den nächsten 7 Tagen.').waitFor();
    await page.route('**/api/admin/eventabschluss/woche', r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' }));
    await page.reload();
    await page.getByText('Events der nächsten 7 Tage nicht geladen.').waitFor();
  } finally { await context.close(); }
});

// Postfach der Rechnungsmails: Störung, ablaufender Schlüssel und Mails ohne Anhang als Hinweise.
const OK = { auslagen: { offen: 0, totalCents: 0 } };
const POSTFACH = { eingerichtet: true, gestoert: false, ohneAnhang: 0, schluesselAblauf: null };

test('Postfach gestört: roter Hinweis, nicht eingerichtet oder ruhig: nichts', async () => {
  let text = await attention({ ...OK, postfach: { ...POSTFACH, gestoert: true } });
  assert.match(text, /Postfach-Abruf gestört\s+Rechnungsmails kommen gerade nicht an\./);
  text = await attention({ ...OK, postfach: { ...POSTFACH, eingerichtet: false, gestoert: true, ohneAnhang: 3 } });
  assert.doesNotMatch(text, /Postfach/);
  assert.doesNotMatch(text, /ohne Anhang/);
  text = await attention({ ...OK, postfach: POSTFACH });
  assert.doesNotMatch(text, /Postfach/);
});

test('Postfach-Schlüssel: Datum TT.MM.JJJJ, abgelaufen dringend, ohne Datum nichts', async () => {
  let text = await attention({ ...OK, postfach: { ...POSTFACH, schluesselAblauf: '2099-03-05' } });
  assert.match(text, /Postfach-Schlüssel läuft am 05\.03\.2099 ab/);
  text = await attention({ ...OK, postfach: { ...POSTFACH, schluesselAblauf: '2020-01-31' } });
  assert.match(text, /Postfach-Schlüssel ist abgelaufen/);
  assert.doesNotMatch(text, /läuft am/);
});

test('Mails ohne Anhang: Einzahl und Mehrzahl, Klick öffnet das Postfach in der Buchhaltung', async () => {
  let text = await attention({ ...OK, postfach: { ...POSTFACH, ohneAnhang: 1 } });
  assert.match(text, /1 Mail ohne Anhang\s+Rechnung von Hand holen\./);
  text = await attention({ ...OK, postfach: { ...POSTFACH, ohneAnhang: 2 } });
  assert.match(text, /2 Mails ohne Anhang/);
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  await page.route('**/buchhaltung/api/auslagen/count', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"offen":0,"totalCents":0}' }));
  await page.route('**/buchhaltung/api/postfach/count', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...POSTFACH, ohneAnhang: 2 }) }));
  await page.route('**/buchhaltung/', r => r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
  try {
    await page.goto(portal.base + '/admin.html');
    await page.getByRole('button', { name: /2 Mails ohne Anhang/ }).click();
    await page.waitForURL(/\/buchhaltung\/#postfach$/);
  } finally { await context.close(); }
});

test('Ohne Freigabe Buchhaltung: keine Postfach-Hinweise und keine Abfrage', async () => {
  const id = portal.db.prepare("SELECT id FROM users WHERE username = 'chef'").get().id;
  portal.db.prepare('UPDATE users SET admin_programs = ? WHERE id = ?').run(JSON.stringify(['karten']), id);
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  let asked = 0;
  await page.route('**/buchhaltung/api/postfach/count', r => { asked++; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...POSTFACH, gestoert: true, ohneAnhang: 4 }) }); });
  try {
    await page.goto(portal.base + '/admin.html');
    await page.waitForSelector('#attentionList .att-item, #attentionList .att-done');
    const text = await page.locator('#attentionList').innerText();
    assert.doesNotMatch(text, /Postfach|ohne Anhang/);
    assert.equal(asked, 0);
  } finally {
    portal.db.prepare('UPDATE users SET admin_programs = NULL WHERE id = ?').run(id);
    await context.close();
  }
});

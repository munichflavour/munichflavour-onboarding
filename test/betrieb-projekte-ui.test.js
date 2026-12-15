'use strict';
// Rentman-Ablösung, Phase 2a im Browser: Projektliste und Projekt mit Zeitplan und Material (Handy und Desktop),
// 404 für das Büro. Nur erfundene Daten.
process.env.PORTAL_ENTWICKLER = 'entwickler';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startPortal } = require('./portal-helpers');
const { createFakeRentman, lagerDaten, kontakteDaten, projekteDaten } = require('./betrieb-fake-rentman');
const { runImport } = require('../modules/betrieb/import/run');
const { lager } = require('../modules/betrieb/import/lager');
const { kontakte } = require('../modules/betrieb/import/kontakte');
const { projekte } = require('../modules/betrieb/import/projekte');

const JETZT = new Date('2026-12-13T12:00:00Z');
let portal, browser;
const cookies = {};
before(async () => {
  portal = await startPortal();
  portal.addUser('entwickler', 'passwort-dev-1', 'admin', 'Entwickler Konto');
  portal.addUser('buero', 'passwort-buero-1', 'admin', 'Buero Konto');
  for (const [key, user, pw] of [['dev', 'entwickler', 'passwort-dev-1'], ['buero', 'buero', 'passwort-buero-1']]) {
    const c = portal.client();
    assert.equal((await c.login(user, pw)).status, 200);
    cookies[key] = c.cookie;
  }
  const fake = createFakeRentman({ ...lagerDaten(), ...kontakteDaten(), ...projekteDaten() });
  const lauf = await runImport({ db: portal.db, get: fake.get, teile: [lager, kontakte, projekte], pause: 0, jetzt: () => JETZT });
  assert.equal(lauf.ergebnis, 'ok');
  portal.app.locals.betriebJetzt = JETZT;
  browser = await chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
  if (portal) await portal.close();
});

async function open(who, url, width) {
  const [name, ...rest] = cookies[who].split('=');
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const res = await page.goto(portal.base + url);
  return { context, page, errors, res };
}

test('Projektliste und Detail am Handy und am Desktop', async () => {
  for (const width of [390, 1280]) {
    const { page, errors, context } = await open('dev', '/betrieb/projekte.html?filter=alle', width);
    try {
      await page.waitForSelector('#projektList .list-row');
      await page.click('#projektList a[href*="projekt.html"]:has-text("Sommerfest")');
      await page.waitForSelector('#zeitplan');
      assert.match(await page.textContent('#zeitplan'), /Aufbau/);
      await page.click('.bt-set-toggle');
      await page.waitForSelector('.bt-set-kinder:not(.hidden)');
      assert.equal(await page.locator('#editBtn').count(), 0); // importiert: keine Bearbeiten-Knöpfe
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(overflow, false, `Seite ist bei ${width} px breiter als der Bildschirm`);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('Filter und Suche in der Projektliste', async () => {
  const { page, errors, context } = await open('dev', '/betrieb/projekte.html', 1280);
  try {
    await page.waitForSelector('#projektList .list-row');
    assert.equal(await page.locator('#projektList .list-row').count(), 1); // kommend: nur 1006
    await page.click('[data-filter="vergangen"]');
    await page.waitForFunction(() => document.querySelectorAll('#projektList .list-row').length === 4);
    await page.fill('#q', 'seeblick');
    await page.waitForFunction(() => document.querySelectorAll('#projektList .list-row').length === 1);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

for (const width of [390, 1280]) {
  test(`Testprojekt anlegen, Set hinzufügen, löschen (${width} px)`, async () => {
    const { page, errors, context } = await open('dev', '/betrieb/projekte.html?filter=test', width);
    try {
      page.on('dialog', d => d.accept());
      const name = `Testfeier Probe ${width}`;
      await page.click('#newBtn');
      await page.waitForSelector('#projektDialog:not(.hidden)');
      // Ein Klick neben das Fenster darf das Formular nicht schließen.
      await page.mouse.click(3, 3);
      assert.equal(await page.isVisible('#projektDialog'), true, 'Dialog bleibt nach Klick daneben offen');
      await page.fill('#fName', name);
      await page.fill('#fAufbau', '2027-03-01T14:00');
      await page.fill('#fServiceVon', '2027-03-01T18:00');
      await page.fill('#fServiceBis', '2027-03-01T23:00');
      await page.fill('#fAbbau', '2027-03-02T01:00');
      await page.click('#projektForm button[type=submit]');
      await page.waitForURL(/projekt\.html\?id=\d+/);
      await page.waitForSelector('#zeitplan');
      assert.match(await page.textContent('#zeitplan'), /Aufbau.*14:00/s);
      assert.equal(await page.locator('#editBtn').count(), 1);
      assert.match(await page.textContent('#offen'), /Kunde fehlt.*Ort fehlt.*Kein Material/s);
      assert.match(await page.textContent('#projektHerkunft'), /Angelegt von Entwickler Konto am/);
      await page.click('#addGruppeBtn');
      await page.fill('#gName', 'Bar');
      await page.click('#gruppeForm button[type=submit]');
      await page.locator('.bt-gruppe', { hasText: 'Bar' }).locator('[data-add-material]').click();
      await page.fill('#artikelSuche', 'Cocktailbar');
      await page.locator('#artikelTreffer [data-wahl]', { hasText: 'Cocktailbar 4 Stunden' }).click();
      await page.fill('#mMenge', '2');
      await page.click('#materialForm button[type=submit]');
      await page.waitForSelector('.bt-set-toggle');
      assert.match(await page.textContent('.bt-set-toggle'), /Was eingepackt wird \(2\)/);
      await page.click('.bt-set-toggle');
      await page.waitForSelector('.bt-set-kinder:not(.hidden)');
      assert.equal(await page.locator('.bt-set-kinder .bt-pos').count(), 2);
      assert.doesNotMatch(await page.textContent('#offen'), /Kein Material/);
      assert.match(await page.textContent('#verlauf summary'), /Verlauf \(3\)/);
      await page.click('#verlauf summary');
      assert.match(await page.textContent('#verlauf'), /Cocktailbar 4 Stunden hinzugefügt \(Menge 2\).*Entwickler Konto/s);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(overflow, false, `Seite ist bei ${width} px breiter als der Bildschirm`);
      await page.click('#deleteBtn');
      await page.waitForURL(/projekte\.html/);
      await page.waitForSelector('#projektList .list-row, #projektList .bt-empty');
      assert.equal(await page.locator('#projektList').getByText(name).count(), 0);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}

test('Als Testprojekt kopieren führt zur Kopie mit Schild Test', async () => {
  const id = portal.db.prepare('SELECT id FROM bt_projekte WHERE rentman_id = 1').get().id;
  const { page, errors, context } = await open('dev', `/betrieb/projekt.html?id=${id}`, 390);
  try {
    await page.waitForSelector('#zeitplan');
    assert.match(await page.textContent('#projektHerkunft'), /Aus Rentman übernommen/);
    assert.match(await page.getAttribute('#kundeOrt a.bt-maps', 'href'), /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/);
    assert.match(await page.textContent('.bt-pos-preis'), /je 10,00\s€/);
    assert.equal(await page.locator('#verlauf').count(), 0);
    await page.click('#copyBtn');
    await page.waitForURL(url => !url.search.includes(`id=${id}&`) && !url.search.endsWith(`id=${id}`));
    await page.waitForSelector('#zeitplan');
    assert.ok(await page.locator('#projektKopf .bt-tag', { hasText: 'Test' }).isVisible());
    assert.equal(await page.locator('#editBtn').count(), 1);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('Überbuchungen am Handy und am Desktop', async () => {
  // Projekt 1 liegt ab diesem Tag in der Zukunft und bucht Barmodul Eiche dreimal gleichzeitig
  portal.app.locals.betriebJetzt = new Date('2026-05-01T00:00:00Z');
  const a100 = portal.db.prepare('SELECT id FROM bt_artikel WHERE rentman_id = 100').get().id;
  portal.db.prepare("INSERT OR REPLACE INTO bt_anzahl (artikel_id, anzahl, geaendert_am) VALUES (?, 1, datetime('now'))").run(a100);
  try {
    for (const width of [390, 1280]) {
      const { page, errors, context } = await open('dev', '/betrieb/ueberbuchungen.html', width);
      try {
        const zeile = page.locator('#ueberbuchungList .bt-ueber', { hasText: 'Barmodul Eiche' });
        await zeile.waitFor();
        assert.match(await zeile.locator('.st-chip').textContent(), /überbucht/);
        assert.match(await zeile.textContent(), /belegt 3 von 1/);
        assert.equal(await zeile.locator('a[href*="projekt.html"]', { hasText: 'Sommerfest' }).count(), 1);
        await page.goto(portal.base + '/betrieb/projekte.html?filter=kommend');
        // Die Kopie aus dem vorigen Test heißt gleich, trägt aber das Schild Test
        const p1 = page.locator('#projektList .list-row', { hasText: 'Sommerfest' })
          .filter({ hasNot: page.locator('.bt-tag', { hasText: 'Test' }) });
        await p1.waitFor();
        assert.match(await p1.textContent(), /1 überbucht/);
        await p1.click();
        await page.waitForSelector('#zeitplan');
        assert.ok(await page.locator('.bt-pos .st-chip', { hasText: 'überbucht' }).first().isVisible());
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        assert.equal(overflow, false, `Seite ist bei ${width} px breiter als der Bildschirm`);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    }
  } finally {
    portal.db.prepare('DELETE FROM bt_anzahl WHERE artikel_id = ?').run(a100);
    portal.app.locals.betriebJetzt = JETZT;
  }
});

test('Projekt ohne belegenden Status sagt, dass es kein Material belegt', async () => {
  const id = Number(portal.db.prepare(`INSERT INTO bt_projekte (herkunft, test, name, plan_von, plan_bis)
    VALUES ('app', 1, 'Ohne Status Probe', '2027-02-01T10:00:00Z', '2027-02-01T22:00:00Z')`).run().lastInsertRowid);
  const echt = portal.db.prepare('SELECT id FROM bt_projekte WHERE rentman_id = 1').get().id;
  try {
    for (const width of [390, 1280]) {
      const { page, errors, context } = await open('dev', `/betrieb/projekt.html?id=${id}`, width);
      try {
        await page.waitForSelector('#zeitplan');
        assert.match(await page.locator('#belegtHinweis').textContent(), /Ohne Status belegt das Projekt kein Material/);
        await page.goto(`${portal.base}/betrieb/projekt.html?id=${echt}`);
        await page.waitForSelector('#zeitplan');
        assert.equal(await page.locator('#belegtHinweis').count(), 0, 'Bestätigt belegt');
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    }
  } finally { portal.db.prepare('DELETE FROM bt_projekte WHERE id = ?').run(id); }
});

for (const width of [390, 1280]) {
  test(`Neuen Kunden und Ort direkt im Testprojekt anlegen (${width} px)`, async () => {
    const { page, errors, context } = await open('dev', '/betrieb/projekte.html?filter=test', width);
    try {
      page.on('dialog', d => d.accept());
      const kunde = `Brauerei Neumann ${width}`;
      const ort = `Gutshof Lindenau ${width}`;
      await page.click('#newBtn');
      await page.waitForSelector('#projektDialog:not(.hidden)');
      await page.fill('#fName', `Kundenprobe ${width}`);
      // ohne gewählten Kunden kein Ansprechpartner zum Anlegen
      assert.equal(await page.isDisabled('#kundeApNeuBtn'), true);
      await page.fill('#fAufbau', '2027-04-01T14:00');
      await page.fill('#fServiceVon', '2027-04-01T18:00');
      await page.fill('#fServiceBis', '2027-04-01T23:00');
      await page.fill('#fAbbau', '2027-04-02T01:00');

      // Kunde: Suche ohne Treffer bietet „als neuen Kunden anlegen“, Name ist vorbelegt
      await page.fill('#fkundeSuche', kunde);
      await page.locator('#kundeTreffer [data-neu]', { hasText: `„${kunde}“ als neuen Kunden anlegen` }).click();
      await page.waitForSelector('#kundeNeu:not(.hidden)');
      assert.equal(await page.inputValue('#fkundeNeuName'), kunde);
      assert.equal(await page.isVisible('#fkundeSuche'), false);
      // ohne Namen: Fehlermeldung, Dialog bleibt offen
      await page.fill('#fkundeNeuName', '');
      await page.click('#kundeNeu [data-neu-speichern]');
      await page.waitForFunction(() => document.querySelector('#kundeNeuMsg').textContent.includes('Bitte einen Namen angeben.'));
      // Enter im Formular legt den Kunden an und schickt nicht das Projekt ab
      await page.fill('#fkundeNeuName', kunde);
      await page.fill('#fkundeNeuPlz', '80331');
      await page.fill('#fkundeNeuOrt', 'München');
      await page.press('#fkundeNeuName', 'Enter');
      await page.waitForSelector('[data-wahl-art="kunde"] .bt-wahl-aktuell:not(.hidden)');
      assert.equal(await page.textContent('[data-wahl-art="kunde"] .bt-wahl-name'), kunde);
      assert.equal(await page.isVisible('#kundeNeu'), false);
      assert.equal(await page.isVisible('#projektDialog'), true);

      // Ansprechpartner zum neuen Kunden: ohne Namen Fehler, Enter legt an und wählt ihn aus
      await page.click('#kundeApNeuBtn');
      await page.waitForSelector('#kundeApNeu:not(.hidden)');
      await page.click('#kundeApNeu [data-ap-speichern]');
      await page.waitForFunction(() => document.querySelector('#kundeApNeuMsg').textContent.includes('Bitte Vor- oder Nachnamen angeben.'));
      await page.fill('#fkundeApNeuVorname', 'Lena');
      await page.fill('#fkundeApNeuNachname', `Muster ${width}`);
      await page.fill('#fkundeApNeuHandy', '0170 3');
      await page.press('#fkundeApNeuNachname', 'Enter');
      await page.waitForSelector('#kundeApNeu.hidden', { state: 'attached' });
      assert.equal(await page.isVisible('#projektDialog'), true);
      assert.equal((await page.locator('#fkundeAp option:checked').textContent()).trim(), `Lena Muster ${width}`);

      // Ort: ebenso, mit Anschrift
      await page.fill('#fortSuche', ort);
      await page.locator('#ortTreffer [data-neu]', { hasText: `„${ort}“ als neuen Ort anlegen` }).click();
      await page.waitForSelector('#ortNeu:not(.hidden)');
      await page.fill('#fortNeuStrasse', 'Lindenweg');
      await page.click('#ortNeu [data-neu-speichern]');
      await page.waitForSelector('[data-wahl-art="ort"] .bt-wahl-aktuell:not(.hidden)');
      assert.equal(await page.textContent('[data-wahl-art="ort"] .bt-wahl-name'), ort);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(overflow, false, `Seite ist bei ${width} px breiter als der Bildschirm`);
      await page.click('#projektForm button[type=submit]');
      await page.waitForURL(/projekt\.html\?id=\d+/);
      await page.waitForSelector('#zeitplan');
      const text = await page.textContent('main');
      assert.ok(text.includes(kunde) && text.includes(ort), 'Kunde und Ort stehen im Projekt');
      assert.ok(text.includes(`Lena Muster ${width}`), 'Ansprechpartner steht im Projekt');

      // beide sind Testeinträge in der richtigen Liste
      const k = await page.evaluate(async q => (await (await fetch(`/api/betrieb/kontakte?liste=kunden&q=${encodeURIComponent(q)}`)).json()).kontakte, kunde);
      assert.equal(k.length, 1);
      assert.equal(k[0].test, true);
      const o = await page.evaluate(async q => (await (await fetch(`/api/betrieb/kontakte?liste=orte&q=${encodeURIComponent(q)}`)).json()).kontakte, ort);
      assert.equal(o.length, 1);
      assert.equal(o[0].test, true);
      await page.click('#deleteBtn');
      await page.waitForURL(/projekte\.html/);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}

test('Büro bekommt 404 auf den Seiten', async () => {
  for (const url of ['/betrieb/projekte.html', '/betrieb/projekt.html?id=1', '/betrieb/ueberbuchungen.html']) {
    const { context, res } = await open('buero', url, 1280);
    try { assert.equal(res.status(), 404, url); } finally { await context.close(); }
  }
});

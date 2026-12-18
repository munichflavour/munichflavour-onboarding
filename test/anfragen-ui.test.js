'use strict';
// Oberfläche /anfragen/: Liste, Detail, Anlegen in Rentman (Attrappe), Handy (390 px) und Desktop (1280 px).
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

process.env.RENTMAN_API = 'test-token';
const { startPortal } = require('./portal-helpers');
const rentmanWrite = require('../modules/anfragen/rentmanWrite');

const SCREENS = path.join(__dirname, '..', '.superpowers', 'sdd', '2026-12-09-anfragen-rentman', 'screens');
const WIDTHS = [390, 1280];
const TEMPLATES = [{ id: 199, name: 'Schwarze Bar' }, { id: 200, name: 'WohnBar' }, { id: 197, name: 'Kaffee' }, { id: 300, name: 'Chrombar' }];

let portal, browser, cookie;
const realFetch = globalThis.fetch;
let rentmanCalls = [];
let contacts = [];

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

// Rentman-Attrappe im Testprozess (das Portal läuft im selben Prozess)
function installRentman() {
  let nextContact = 100;
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(String(url));
    if (u.host !== 'api.rentman.net') return realFetch(url, opts);
    const call = { method: opts.method || 'GET', path: u.pathname, query: Object.fromEntries(u.searchParams), body: opts.body ? JSON.parse(opts.body) : undefined };
    rentmanCalls.push(call);
    const p = call.path;
    if (call.method === 'GET' && p === '/projecttemplates') return json({ data: TEMPLATES });
    if (call.method === 'GET' && p === '/contacts') {
      const rows = call.query.email_1 ? contacts.filter(c => c.email_1 === call.query.email_1) : contacts;
      return json({ data: rows });
    }
    if (call.method === 'GET' && /^\/contacts\/\d+\/contactpersons$/.test(p)) return json({ data: [{ id: 41, firstname: 'Paula', lastname: 'Planer', email: 'p@example.com' }] });
    if (call.method === 'POST' && p === '/contacts') return json({ data: { id: nextContact++ } });
    if (call.method === 'POST' && /^\/contacts\/\d+\/contactpersons$/.test(p)) return json({ data: { id: 201 } });
    if (call.method === 'POST' && p === '/projects/:createFromTemplate') return json({ data: { path: '/projects/500' } });
    let m;
    if (call.method === 'PUT' && (m = p.match(/^\/projects\/(\d+)$/))) return json({ data: { id: Number(m[1]), number: 2701, name: call.body.name } });
    if (call.method === 'POST' && /^\/projects\/\d+\/:set(Client|Location)$/.test(p)) return json({ data: {} });
    return json({ error: 'unbekannt' }, 404);
  };
}
const writes = () => rentmanCalls.filter(c => c.method !== 'GET');

const f = (label, value) => ({ key: label, label, value });
const BEISPIEL = [
  f('Name', 'TESTANFRAGE bitte ignorieren'), f('E-Mail', 'test@example.com'), f('Telefon', '0171 2345678'),
  f('Datum', '12.6.2027 – 13.6.2027'), f('Uhrzeit', '18:00'), f('Gäste', '150'), f('Anlass', 'Firmenfeier'),
  f('Straße und Hausnummer', 'Hauptstr. 11b'), f('PLZ', '85586'), f('Ort', 'Poing'),
  f('Bar', 'Schwarze Bar'), f('Getränke', 'Cocktails, Kaffee'), f('Branding', 'ja'),
  f('Nachricht', 'Wir freuen uns.\nZweite Zeile der Nachricht.'), f('Aufmerksam durch', 'Instagram'), f('Sprache', 'Deutsch'),
  f('Budget', '500'),
];
function insert({ felder = BEISPIEL, status = 'neu', fortschritt = null, quelle = 'netlify' } = {}) {
  return Number(portal.db.prepare('INSERT INTO anfragen (quelle, eingang_at, felder, status, fortschritt) VALUES (?, ?, ?, ?, ?)')
    .run(quelle, new Date().toISOString(), JSON.stringify(felder), status, fortschritt ? JSON.stringify(fortschritt) : null).lastInsertRowid);
}
const rowOf = id => portal.db.prepare('SELECT * FROM anfragen WHERE id = ?').get(id);

async function open(width, hash = '', theme = 'dark') {
  const [name, ...rest] = cookie.split('=');
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 } });
  await context.addCookies([{ name, value: rest.join('='), url: portal.base }, { name: 'mf_theme', value: theme, url: portal.base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${portal.base}/anfragen/${hash}`);
  return { context, page, errors };
}
const openDetail = async (width, id, theme) => {
  const o = await open(width, `#${id}`, theme);
  await o.page.waitForSelector('#detail .anf-sec');
  return o;
};
const waitForm = async page => {
  await page.waitForSelector('#rmForm[data-bereit="1"]');
  await page.waitForSelector('#rmForm select#vorlage option[value="199"]', { state: 'attached' });
};

before(async () => {
  portal = await startPortal();
  portal.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  const c = portal.client();
  assert.equal((await c.login('chef', 'geheim-passwort-1')).status, 200);
  cookie = c.cookie;
  installRentman();
  browser = await chromium.launch();
  fs.mkdirSync(SCREENS, { recursive: true });
});
after(async () => {
  globalThis.fetch = realFetch;
  if (browser) await browser.close();
  if (portal) await portal.close();
});
beforeEach(() => { rentmanWrite._reset(); rentmanCalls = []; contacts = []; });

test('Detail zeigt alle Felder der Beispielanfrage inklusive Weitere Angaben', async () => {
  const id = insert();
  for (const width of WIDTHS) {
    const { context, page, errors } = await openDetail(width, id);
    const head = await page.locator('#detail .anf-head h2').textContent();
    assert.equal(head, 'Firmenfeier · 12.06.2027 bis 13.06.2027 (2 Tage)');
    assert.match(await page.locator('#detail .anf-head .anf-meta').innerText(), /^Eingang \d\d\.\d\d\.\d{4}, \d\d:\d\d · Neu$/);
    const titles = await page.locator('#detail .anf-sec h3').allInnerTexts();
    assert.deepEqual(titles.map(t => t.toUpperCase()), ['VERANSTALTUNG', 'WÜNSCHE', 'NACHRICHT DES KUNDEN', 'KUNDE', 'WEITERE ANGABEN']);
    const text = await page.locator('#detail .anf-info').textContent();
    for (const v of ['12.6.2027 – 13.6.2027', '18:00', '150', 'Firmenfeier', 'Hauptstr. 11b', '85586 Poing', 'Schwarze Bar',
      'Cocktails, Kaffee', 'ja', 'Zweite Zeile der Nachricht.', 'TESTANFRAGE bitte ignorieren', 'Privat', 'test@example.com',
      '0171 2345678', 'Deutsch', 'Instagram', 'Budget', '500']) {
      assert.ok(text.includes(v), `fehlt: ${v}`);
    }
    // Projektname und Startdatum vorgeschlagen
    await waitForm(page);
    assert.equal(await page.inputValue('#projektname'), 'TESTANFRAGE bitte ignorieren - Firmenfeier');
    assert.equal(await page.inputValue('#start'), '2027-06-12');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('leere Angaben erscheinen als Strich, ohne Weitere Angaben', async () => {
  const id = insert({ felder: [f('Name', 'Erika Muster'), f('Datum', '19.12.2026'), f('Uhrzeit', '–')] });
  const { context, page } = await openDetail(390, id);
  assert.equal(await page.locator('#detail .anf-sec h3', { hasText: 'Weitere Angaben' }).count(), 0);
  const uhrzeit = page.locator('#detail .anf-row', { hasText: 'Uhrzeit' }).locator('dd');
  assert.equal(await uhrzeit.innerText(), '–');
  assert.equal(await page.locator('#detail .anf-head h2').textContent(), 'Anfrage · 19.12.2026');
  await context.close();
});

test('Feld mit <img src=x onerror=...> erscheint als Text', async () => {
  const bad = '<img src=x onerror="window.__xss=1">';
  const id = insert({ felder: [f('Name', bad), f('Anlass', bad), f('Nachricht', bad), f(bad, bad)] });
  const { context, page } = await openDetail(1280, id);
  await waitForm(page);
  assert.equal(await page.locator('#detail img').count(), 0);
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  const text = await page.locator('#detail').innerText();
  assert.ok(text.includes(bad));
  assert.equal(await page.inputValue('#projektname'), `${bad} - ${bad}`);
  // auch in der Liste nur Text
  await page.goto(`${portal.base}/anfragen/`);
  await page.waitForSelector('#list .list-row');
  assert.equal(await page.locator('#list img').count(), 0);
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  await context.close();
});

test('Vorlage vorausgewählt bei Schwarze Bar', async () => {
  const id = insert();
  for (const width of WIDTHS) {
    const { context, page } = await openDetail(width, id);
    await waitForm(page);
    assert.equal(await page.inputValue('#vorlage'), '199');
    assert.equal(await page.isEnabled('#anlegenBtn'), true);
    await context.close();
  }
});

test('Anlegen ohne Vorlage nicht möglich', async () => {
  const felder = BEISPIEL.map(x => (x.label === 'Bar' ? f('Bar', 'Schwarze Bar, Chrombar') : x));
  const id = insert({ felder });
  for (const width of WIDTHS) {
    const { context, page } = await openDetail(width, id);
    await waitForm(page);
    assert.ok((await page.locator('#detail .anf-info').innerText()).includes('mehrere Bars, im Gespräch klären'));
    assert.equal(await page.inputValue('#vorlage'), '');
    assert.equal(await page.isDisabled('#anlegenBtn'), true);
    await page.waitForSelector('#rmHint:has-text("Bitte eine Vorlage wählen.")');
    await page.selectOption('#vorlage', '300');
    assert.equal(await page.isEnabled('#anlegenBtn'), true);
    await page.selectOption('#vorlage', '');
    assert.equal(await page.isDisabled('#anlegenBtn'), true);
    await context.close();
  }
  assert.equal(writes().length, 0);
  assert.equal(rowOf(id).status, 'neu');
});

test('nach Anlegen Link und Erledigen-Liste sichtbar', async () => {
  for (const width of WIDTHS) {
    rentmanCalls = [];
    const id = insert();
    const { context, page } = await openDetail(width, id);
    await waitForm(page);
    await page.waitForSelector('#rmForm input[name="kunde"][value="neu"]:checked');
    await page.check('#rmForm input[name="ort"][value="keiner"]');
    await page.click('#anlegenBtn');
    await page.waitForSelector('#rmResult');
    assert.equal(await page.locator('#rmResult h3').textContent(), 'In Rentman angelegt');
    assert.ok((await page.locator('#rmResult').innerText()).includes('2701'));
    assert.match(await page.locator('#rmResult .anf-muted').first().innerText(), /^von Chef.* am /);
    const link = page.locator('#rmResult a', { hasText: 'Projekt in Rentman öffnen' });
    assert.equal(await link.getAttribute('href'), 'https://munichflavour.rentmanapp.com/#/projects/500/details');
    assert.equal(await page.locator('#rmResult .anf-todo-title').textContent(), 'In Rentman noch erledigen');
    assert.deepEqual(await page.locator('#rmResult .anf-todo li').allInnerTexts(),
      ['Notiz im Projekt ausfüllen', 'Zeitraum bis 13.06.2027 anpassen', 'Ort setzen']);
    if (width === 390) await page.screenshot({ path: path.join(SCREENS, 'anfragen-angelegt-390-dunkel.png'), fullPage: true });
    assert.equal(rowOf(id).status, 'angelegt');
    const neu = writes().find(c => c.path === '/contacts');
    assert.equal(neu.body.name, 'TESTANFRAGE bitte ignorieren');
    assert.equal(neu.body.type, 'private');
    assert.equal(neu.body.firstname, 'TESTANFRAGE bitte');
    assert.equal(neu.body.surname, 'ignorieren');
    assert.equal(neu.body.email_1, 'test@example.com');
    assert.equal(writes().find(c => c.path === '/projects/:createFromTemplate').body.template, 199);
    assert.equal(writes().find(c => c.path === '/projects/:createFromTemplate').body.start_date, '2027-06-12');
    // später geöffnet: angelegt mit Nummer, Link und wer
    await page.reload();
    await page.waitForSelector('#rmDone');
    assert.ok((await page.locator('#rmDone').innerText()).includes('2701'));
    assert.ok((await page.locator('#rmDone').innerText()).includes('Chef'));
    assert.equal(await page.locator('#rmDone .anf-todo-title').textContent(), 'In Rentman noch erledigen');
    assert.deepEqual(await page.locator('#rmDone .anf-todo li').allInnerTexts(),
      ['Notiz im Projekt ausfüllen', 'Zeitraum bis 13.06.2027 anpassen', 'Ort setzen']);
    assert.equal(await page.locator('#rmDone a', { hasText: 'Projekt in Rentman öffnen' }).getAttribute('href'),
      'https://munichflavour.rentmanapp.com/#/projects/500/details');
    await context.close();
  }
});

test('vorhandener Kunde mit Ansprechpartner und neuer Ort', async () => {
  contacts = [{ id: 77, displayname: 'Kalb Media GmbH', type: 'company', email_1: 'info@kalb.de', phone_1: '089 1',
    visit_street: 'Hauptstr.', visit_number: '11b', visit_postalcode: '85586', visit_city: 'Poing' }];
  const felder = BEISPIEL.map(x => (x.label === 'Name' ? f('Name', 'Kalb Media GmbH') : x.label === 'E-Mail' ? f('E-Mail', 'info@kalb.de') : x));
  const id = insert({ felder });
  const { context, page } = await openDetail(1280, id);
  await waitForm(page);
  await page.check('#rmForm input[name="kunde"][value="77"]');
  await page.waitForSelector('#rmForm .anf-diff');   // Telefon weicht ab
  await page.waitForSelector('#rmForm input[name="ap"][value="41"]');
  await page.check('#rmForm input[name="ap"][value="41"]');
  await page.check('#rmForm input[name="ort"][value="neu"]');
  assert.equal(await page.inputValue('#ortStrasse'), 'Hauptstr.');
  assert.equal(await page.inputValue('#ortHausnummer'), '11b');
  assert.equal(await page.inputValue('#ortPlz'), '85586');
  assert.equal(await page.inputValue('#ortOrt'), 'Poing');
  await page.fill('#ortName', 'Halle Poing');
  await page.click('#anlegenBtn');
  await page.waitForSelector('#rmResult');
  assert.deepEqual(writes().map(c => `${c.method} ${c.path}`), ['POST /projects/:createFromTemplate', 'PUT /projects/500',
    'POST /projects/500/:setClient', 'POST /contacts', 'POST /projects/500/:setLocation']);
  assert.equal(writes()[2].body.contact_person, 41);
  assert.equal(writes()[3].body.name, 'Halle Poing');
  assert.deepEqual(await page.locator('#rmResult .anf-todo li').allInnerTexts(), ['Notiz im Projekt ausfüllen', 'Zeitraum bis 13.06.2027 anpassen']);
  await context.close();
});

test('vorhandener Ort über die Suche', async () => {
  contacts = [{ id: 90, displayname: 'Messe München', type: 'company', visit_street: 'Am Messesee', visit_number: '1', visit_postalcode: '81829', visit_city: 'München' }];
  const id = insert();
  const { context, page } = await openDetail(390, id);
  await waitForm(page);
  await page.check('#rmForm input[name="ort"][value="vorhanden"]');
  await page.fill('#ortSuche', 'messe');
  await page.click('#ortSucheBtn');
  await page.waitForSelector('#rmForm input[name="ortId"][value="90"]');
  await page.check('#rmForm input[name="ortId"][value="90"]');
  await page.click('#anlegenBtn');
  await page.waitForSelector('#rmResult');
  const loc = writes().find(c => /:setLocation$/.test(c.path));
  assert.equal(loc.body.location, 90);
  await context.close();
});

const ortGewaehlt = page => page.locator('#rmForm input[name="ort"]:checked').getAttribute('value');

// Seit Dezember 2026: Die Adressfelder sind die Kundenadresse, der Freitext „Veranstaltungsort“ ist freiwillig.
const mitOrt = (text, adresse) => [...BEISPIEL.filter(x => !adresse || !['Straße und Hausnummer', 'PLZ', 'Ort'].includes(x.label)),
  ...(adresse || []), f('Veranstaltungsort', text)];
const zeile = (page, dt) => page.locator('#detail .anf-row', { has: page.locator('dt', { hasText: new RegExp(`^${dt}$`) }) }).locator('dd').innerText();

test('Ort-Vorschlag: ohne Veranstaltungsort ist die Kundenadresse der Ort', async () => {
  const id = insert();
  const { context, page } = await openDetail(390, id);
  await waitForm(page);
  await page.waitForSelector('#ortVorschlag');
  assert.equal(await ortGewaehlt(page), 'kunde');
  assert.match(await page.locator('#ortVorschlag').innerText(), /Adresse des Kunden/);
  assert.match(await zeile(page, 'Ort'), /An der Kundenadresse/);
  assert.match(await zeile(page, 'Adresse'), /Hauptstr\. 11b/);
  assert.match(await page.locator('#rmForm').innerText(), /bekommt die Adresse aus der Anfrage/);
  await page.click('#anlegenBtn');
  await page.waitForSelector('#rmResult');
  const kunde = writes().filter(c => c.path === '/contacts');
  assert.equal(kunde.length, 1);
  assert.equal(kunde[0].body.visit_street, 'Hauptstr.'); assert.equal(kunde[0].body.visit_postalcode, '85586');
  assert.equal(writes().find(c => /:setLocation$/.test(c.path)).body.location, writes().find(c => /:setClient$/.test(c.path)).body.client);
  await context.close();
});

test('Ort-Vorschlag: „gleich wie Adresse“ ist die Kundenadresse', async () => {
  const id = insert({ felder: mitOrt('gleich wie Adresse') });
  const { context, page } = await openDetail(1280, id);
  await waitForm(page);
  await page.waitForSelector('#ortVorschlag');
  assert.equal(await ortGewaehlt(page), 'kunde');
  assert.match(await zeile(page, 'Ort'), /An der Kundenadresse \(„gleich wie Adresse“\)/);
  await context.close();
});

test('Ort-Vorschlag: bekannter Veranstaltungsort wählt den vorhandenen Ort, Kunde bekommt seine Adresse', async () => {
  contacts = [{ id: 90, displayname: 'Eventhalle Poing', type: 'company', visit_street: 'Hauptstraße', visit_number: '11b', visit_postalcode: '85586', visit_city: 'Poing' }];
  const id = insert({ felder: mitOrt('Eventhalle Poing, Hauptstraße 11b, 85586 Poing',
    [f('Straße und Hausnummer', 'Musterweg 2'), f('PLZ', '80331'), f('Ort', 'München')]) });
  const { context, page } = await openDetail(390, id);
  await waitForm(page);
  await page.waitForSelector('#ortVorschlag');
  assert.equal(await ortGewaehlt(page), 'vorhanden');
  assert.equal(await page.locator('#rmForm input[name="ortId"]:checked').getAttribute('value'), '90');
  assert.match(await page.locator('#ortVorschlag').innerText(), /Eventhalle Poing/);
  assert.match(await zeile(page, 'Ort'), /Eventhalle Poing, Hauptstraße 11b/);
  await page.click('#anlegenBtn');
  await page.waitForSelector('#rmResult');
  assert.equal(writes().find(c => /:setLocation$/.test(c.path)).body.location, 90);
  const kunde = writes().filter(c => c.path === '/contacts');
  assert.equal(kunde.length, 1);
  assert.equal(kunde[0].body.visit_street, 'Musterweg'); assert.equal(kunde[0].body.visit_city, 'München');
  await context.close();
});

test('Ort-Vorschlag: neuer Veranstaltungsort mit Name und Adresse vorbelegt', async () => {
  const id = insert({ felder: mitOrt('Schloss Beispiel, Am Park 3, 82000 Musterdorf') });
  const { context, page } = await openDetail(390, id);
  await waitForm(page);
  await page.waitForSelector('#ortVorschlag');
  assert.equal(await ortGewaehlt(page), 'neu');
  assert.equal(await page.inputValue('#ortName'), 'Schloss Beispiel');
  assert.equal(await page.inputValue('#ortStrasse'), 'Am Park');
  assert.equal(await page.inputValue('#ortHausnummer'), '3');
  assert.equal(await page.inputValue('#ortPlz'), '82000');
  assert.equal(await page.inputValue('#ortOrt'), 'Musterdorf');
  assert.match(await page.locator('#ortVorschlag').innerText(), /noch nicht/);
  await page.click('#anlegenBtn');
  await page.waitForSelector('#rmResult');
  const [kunde, ort] = writes().filter(c => c.path === '/contacts');
  assert.equal(kunde.body.visit_street, 'Hauptstr.');
  assert.equal(ort.body.name, 'Schloss Beispiel'); assert.equal(ort.body.visit_street, 'Am Park');
  await context.close();
});

test('Ort-Vorschlag: Veranstaltungsort nur als Name findet den Ort in Rentman', async () => {
  contacts = [{ id: 91, displayname: 'Biergarten am See', type: 'company', visit_street: 'Seeweg', visit_number: '1', visit_postalcode: '82001', visit_city: 'Seedorf' },
    { id: 92, displayname: 'Biergarten am See Nord', type: 'company' }];
  const id = insert({ felder: mitOrt('Biergarten am See') });
  const { context, page } = await openDetail(1280, id);
  await waitForm(page);
  await page.waitForSelector('#ortVorschlag');
  assert.equal(await ortGewaehlt(page), 'vorhanden');
  assert.equal(await page.locator('#rmForm input[name="ortId"]:checked').getAttribute('value'), '91');
  await context.close();
});

test('Ort-Vorschlag: unbekannter Name legt neuen Ort an, Suche vorbelegt', async () => {
  const id = insert({ felder: mitOrt('Villa Sonnenschein') });
  const { context, page } = await openDetail(390, id);
  await waitForm(page);
  await page.waitForSelector('#ortVorschlag');
  assert.equal(await ortGewaehlt(page), 'neu');
  assert.equal(await page.inputValue('#ortName'), 'Villa Sonnenschein');
  assert.equal(await page.inputValue('#ortStrasse'), '');
  await page.check('#rmForm input[name="ort"][value="vorhanden"]');
  assert.equal(await page.inputValue('#ortSuche'), 'Villa Sonnenschein');
  await context.close();
});

test('Ort-Vorschlag: ohne Adresse Keiner', async () => {
  const felder = BEISPIEL.filter(x => !['Straße und Hausnummer', 'PLZ', 'Ort'].includes(x.label));
  const id = insert({ felder });
  const { context, page } = await openDetail(1280, id);
  await waitForm(page);
  assert.equal(await ortGewaehlt(page), 'keiner');
  assert.match(await page.locator('#ortVorschlag').innerText(), /keine Adresse/);
  await context.close();
});

test('Ort-Vorschlag: vorhandener Kunde mit gleicher Adresse ergibt Wie Kunde', async () => {
  contacts = [{ id: 77, displayname: 'Kalb Media GmbH', type: 'company', email_1: 'info@kalb.de', phone_1: '089 1',
    visit_street: 'Hauptstr.', visit_number: '11b', visit_postalcode: '85586', visit_city: 'Poing' }];
  const felder = BEISPIEL.map(x => (x.label === 'Name' ? f('Name', 'Kalb Media GmbH') : x.label === 'E-Mail' ? f('E-Mail', 'info@kalb.de') : x));
  const id = insert({ felder });
  const { context, page } = await openDetail(1280, id);
  await waitForm(page);
  await page.check('#rmForm input[name="kunde"][value="77"]');
  await page.waitForSelector('#rmForm input[name="ort"][value="kunde"]:checked');
  assert.match(await page.locator('#ortVorschlag').innerText(), /Adresse des Kunden/);
  await context.close();
});

test('Ort-Vorschlag: eigene Wahl bleibt, auch wenn sich der Kunde ändert', async () => {
  const id = insert();
  const { context, page } = await openDetail(390, id);
  await waitForm(page);
  await page.waitForSelector('#ortVorschlag');
  assert.equal(await ortGewaehlt(page), 'kunde');
  await page.check('#rmForm input[name="ort"][value="keiner"]');
  await page.check('#rmForm input[name="art"][value="company"]');
  assert.equal(await ortGewaehlt(page), 'keiner');
  assert.equal(await page.locator('#ortVorschlag').count(), 0);
  await context.close();
});

test('Firmenkunde: Ansprechpartner ist Pflicht, neu und vorhanden', async () => {
  // neuer Firmenkunde
  let id = insert({ felder: BEISPIEL.map(x => (x.label === 'Name' ? f('Name', 'Muster Events GmbH') : x)) });
  let { context, page } = await openDetail(390, id);
  await waitForm(page);
  await page.check('#rmForm input[name="art"][value="company"]');
  assert.equal(await page.isDisabled('#anlegenBtn'), true);
  assert.match(await page.locator('#rmHint').innerText(), /Ansprechpartner/);
  await page.fill('#apNachname', 'Muster');
  assert.equal(await page.isDisabled('#anlegenBtn'), false);
  await context.close();
  // vorhandener Firmenkunde: ohne Auswahl kein Anlegen, „Ohne Ansprechpartner“ gibt es nicht
  contacts = [{ id: 77, displayname: 'Kalb Media GmbH', type: 'company', email_1: 'info@kalb.de' }];
  id = insert({ felder: BEISPIEL.map(x => (x.label === 'Name' ? f('Name', 'Kalb Media GmbH') : x.label === 'E-Mail' ? f('E-Mail', 'info@kalb.de') : x)) });
  ({ context, page } = await openDetail(1280, id));
  await waitForm(page);
  await page.check('#rmForm input[name="kunde"][value="77"]');
  await page.waitForSelector('#rmForm input[name="ap"][value="41"]');
  assert.equal(await page.locator('#rmForm input[name="ap"][value=""]').count(), 0);
  assert.equal(await page.isDisabled('#anlegenBtn'), true);
  await page.check('#rmForm input[name="ap"][value="41"]');
  assert.equal(await page.isDisabled('#anlegenBtn'), false);
  await context.close();
});

test('Firma und Person im Namen: neuer Firmenkunde mit Ansprechpartner vorausgefüllt', async () => {
  const id = insert({ felder: BEISPIEL.map(x => (x.label === 'Name' ? f('Name', 'Beispiel Technik GmbH (TEST), Anna Muster') : x)) });
  const { context, page } = await openDetail(390, id);
  await waitForm(page);
  await page.waitForSelector('#rmForm input[name="kunde"][value="neu"]:checked');
  assert.equal(await page.locator('#rmForm input[name="art"]:checked').getAttribute('value'), 'company');
  assert.equal(await page.inputValue('#kName'), 'Beispiel Technik GmbH (TEST)');
  assert.equal(await page.inputValue('#apVorname'), 'Anna');
  assert.equal(await page.inputValue('#apNachname'), 'Muster');
  await page.check('#rmForm input[name="ort"][value="keiner"]');
  await page.click('#anlegenBtn');
  await page.waitForSelector('#rmResult');
  const ap = writes().find(c => /\/contactpersons$/.test(c.path));
  assert.equal(ap.body.firstname, 'Anna'); assert.equal(ap.body.lastname, 'Muster');
  assert.equal(ap.body.email, 'test@example.com');
  assert.equal(writes().find(c => c.path === '/contacts').body.name, 'Beispiel Technik GmbH (TEST)');
  await context.close();
});

test('Firma und Person im Namen: vorhandene Firma, Person wird erkannt oder neu vorausgefüllt', async () => {
  contacts = [{ id: 77, displayname: 'Kalb Media GmbH', type: 'company', email_1: 'info@kalb.de' }];
  // Paula Planer (ID 41) gibt es bei der Firma schon
  let id = insert({ felder: BEISPIEL.map(x => (x.label === 'Name' ? f('Name', 'Kalb Media GmbH, Paula Planer') : x)) });
  let { context, page } = await openDetail(1280, id);
  await waitForm(page);
  await page.check('#rmForm input[name="kunde"][value="77"]');
  await page.waitForSelector('#rmForm input[name="ap"][value="41"]:checked');
  await context.close();
  // Anna Muster gibt es noch nicht
  id = insert({ felder: BEISPIEL.map(x => (x.label === 'Name' ? f('Name', 'Kalb Media GmbH, Anna Muster') : x)) });
  ({ context, page } = await openDetail(1280, id));
  await waitForm(page);
  await page.check('#rmForm input[name="kunde"][value="77"]');
  await page.waitForSelector('#rmForm input[name="ap"][value="neu"]:checked');
  assert.equal(await page.inputValue('#apVorname'), 'Anna');
  assert.equal(await page.inputValue('#apNachname'), 'Muster');
  await context.close();
});

test('Notiz kopieren nach dem Anlegen und beim späteren Öffnen', async () => {
  const id = insert();
  const { context, page } = await openDetail(390, id);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: portal.base });
  await waitForm(page);
  await page.check('#rmForm input[name="ort"][value="keiner"]');
  await page.click('#anlegenBtn');
  await page.waitForSelector('#rmResult #notizText');
  const text = await page.inputValue('#notizText');
  assert.match(text, /^Personenanzahl ca\.\n150\n\nEvent\nFirmenfeier\n/);
  assert.match(text, /Nachricht des Kunden:\nWir freuen uns\.\nZweite Zeile der Nachricht\.$/);
  await page.click('#notizKopieren');
  await page.waitForFunction(() => document.getElementById('notizKopieren').textContent.includes('Kopiert'));
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), text);
  await page.reload();
  await page.waitForSelector('#rmDone #notizText');
  assert.equal(await page.inputValue('#notizText'), text);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390);
  await page.screenshot({ path: path.join(SCREENS, 'anfragen-notiz-390-dunkel.png'), fullPage: true });
  await context.close();
});

test('hängende Anfrage: zeigt Bestand, fragt nach dem unsicheren Schritt und setzt fort', async () => {
  const id = insert({ status: 'in_arbeit', fortschritt: { kundeId: 100, unsicher: { schritt: 'projektId' } } });
  for (const width of WIDTHS) {
    const { context, page } = await openDetail(width, id);
    await waitForm(page);
    const box = page.locator('#rmBestand');
    await box.waitFor();
    const t = await box.innerText();
    assert.ok(t.includes('Kunde (ID 100)'), t);
    assert.ok(t.includes('wiederverwendet'), t);
    assert.ok((await page.locator('#rmUnsicher').innerText()).includes('Projekt'));
    assert.equal(await page.locator('#anlegenBtn').textContent(), 'Fortsetzen');
    assert.equal(await page.isDisabled('#anlegenBtn'), true);   // erst bestätigen
    if (width === 390) await page.screenshot({ path: path.join(SCREENS, 'anfragen-fortsetzen-390-dunkel.png'), fullPage: true });
    if (width === 1280) {
      await page.check('#rmForm input[name="ort"][value="keiner"]');
      await page.check('#rmUnsicher input[value="gefunden"]');
      await page.fill('#unsicherId', '500');
      await page.click('#anlegenBtn');
      await page.waitForSelector('#rmResult');
      // Privatkunde: die fehlende Kontaktperson wird beim Fortsetzen nachgetragen
      assert.deepEqual(writes().map(c => `${c.method} ${c.path}`), ['POST /contacts/100/contactpersons', 'PUT /projects/500', 'POST /projects/500/:setClient']);
      assert.equal(rowOf(id).status, 'angelegt');
    }
    await context.close();
  }
});

test('Fehler beim Anlegen zeigt Hinweis und Bestätigung, danach Fortsetzen', async () => {
  const id = insert();
  const install = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(String(url));
    if (u.host === 'api.rentman.net' && u.pathname === '/projects/:createFromTemplate') {
      rentmanCalls.push({ method: 'POST', path: u.pathname });
      return json({ error: 'kaputt' }, 500);
    }
    return install(url, opts);
  };
  try {
    const { context, page } = await openDetail(1280, id);
    await waitForm(page);
    await page.check('#rmForm input[name="ort"][value="keiner"]');
    await page.click('#anlegenBtn');
    await page.waitForSelector('#rmError');
    assert.match(await page.locator('#rmError').innerText(), /Rentman hat das Anlegen nicht abgeschlossen/);
    await page.waitForSelector('#rmUnsicher');
    assert.equal(await page.locator('#anlegenBtn').textContent(), 'Fortsetzen');
    globalThis.fetch = install;
    await page.check('#rmUnsicher input[value="nicht"]');
    await page.click('#anlegenBtn');
    await page.waitForSelector('#rmResult');
    assert.equal(rowOf(id).status, 'angelegt');
    // Kunde nur einmal angelegt
    assert.equal(writes().filter(c => c.path === '/contacts').length, 1);
    await context.close();
  } finally { globalThis.fetch = install; }
});

test('Liste: Reiter, Zähler, Ablehnen und Wieder öffnen', async () => {
  for (const width of WIDTHS) {
    const id = insert();
    const { context, page } = await open(width);
    await page.waitForSelector('#list .list-row');
    const woche = (await (await realFetch(`${portal.base}/api/anfragen`, { headers: { cookie } })).json()).woche;
    assert.equal(await page.locator('#woche').textContent(), `Diese Woche: ${woche} ${woche === 1 ? 'Anfrage' : 'Anfragen'}`);
    assert.ok((await page.locator('#handBtn').textContent()).startsWith('Anfrage von Hand anlegen'));
    const row = page.locator(`#list .list-row[href="#${id}"]`);
    assert.ok((await row.innerText()).includes('Firmenfeier'));
    assert.ok((await row.innerText()).includes('150 Gäste'));
    if (width === 390) {
      await row.click();
      await page.waitForSelector('#detail .anf-sec');
      await page.click('#ablehnenBtn');
      await page.waitForSelector('#rmDone:has-text("Abgelehnt")');
      assert.equal(rowOf(id).status, 'abgelehnt');
      await page.click('#oeffnenBtn');
      await page.waitForSelector('#rmForm');
      assert.equal(rowOf(id).status, 'neu');
      await page.click('#ablehnenBtn');
      await page.waitForSelector('#oeffnenBtn');
      await page.click('#zurListe');
      await page.waitForSelector('#list');
      await page.click('.tab-btn[data-tab="erledigt"]');
      await page.waitForSelector(`#list .list-row[href="#${id}"]`);
      assert.ok((await page.locator(`#list .list-row[href="#${id}"]`).textContent()).includes('Abgelehnt'));
    }
    await context.close();
  }
});

test('Liste im Stil der Startseite: Seitenkopf, Schnellaktion, Zeilen mit Status', async () => {
  portal.db.exec('DELETE FROM anfragen');
  const a = insert();
  const b = insert({ quelle: 'hand' });
  const c = insert({ status: 'angelegt' });
  const d = insert({ status: 'abgelehnt' });
  for (const width of WIDTHS) {
    const { context, page, errors } = await open(width);
    await page.waitForSelector('#list .list-row');
    assert.equal(await page.locator('.page-head #woche.page-meta').textContent(), 'Diese Woche: 4 Anfragen');
    assert.equal(await page.locator('.page-head h2.page-title#anfTitel').textContent(), '2 neue Anfragen');
    // Schnellaktion mit goldenem Kreis und Unterzeile
    assert.equal(await page.locator('#handBtn.anf-quick .anf-quick-title').textContent(), 'Anfrage von Hand anlegen');
    assert.equal(await page.locator('#handBtn .anf-quick-sub').textContent(), 'Für Anfragen per Telefon oder E-Mail');
    // Neue Zeilen gold mit Schild Neu, von Hand bleibt dabei
    assert.ok(await page.locator(`#list .list-row.st-row-todo[href="#${a}"] .st-chip.st-todo`).count());
    assert.equal((await page.locator(`#list .list-row[href="#${a}"] .st-chip`).textContent()), 'Neu');
    assert.ok((await page.locator(`#list .list-row[href="#${b}"]`).innerText()).includes('von Hand'));
    await page.click('.tab-btn[data-tab="erledigt"]');
    await page.waitForSelector(`#list .list-row[href="#${c}"]`);
    assert.equal(await page.locator('#anfTitel').textContent(), '2 neue Anfragen');
    assert.equal(await page.locator(`#list .list-row.st-row-done[href="#${c}"] .st-chip.st-done`).textContent(), 'In Rentman angelegt');
    assert.equal(await page.locator(`#list .list-row.st-row-none[href="#${d}"] .st-chip.st-none`).textContent(), 'Abgelehnt');
    assert.deepEqual(errors, []);
    await context.close();
  }
  portal.db.prepare("UPDATE anfragen SET status = 'angelegt' WHERE id IN (?, ?)").run(a, b);
  const { context, page } = await open(390);
  await page.waitForSelector('#list .anf-empty');
  assert.equal(await page.locator('#anfTitel').textContent(), 'Alles erledigt');
  await context.close();
  portal.db.exec('DELETE FROM anfragen');
});

test('Anfrage von Hand anlegen', async () => {
  const { context, page } = await open(390);
  await page.waitForSelector('#handBtn');
  await page.click('#handBtn');
  await page.waitForSelector('#handForm');
  await page.fill('#hand-Name', 'Willy Gottbehüt');
  await page.fill('#hand-Datum', '19.12.2026');
  await page.fill('#hand-Anlass', 'Geburtstag');
  await page.click('#handSave');
  await page.waitForSelector('#detail .anf-sec');
  assert.equal(await page.locator('#detail .anf-head h2').textContent(), 'Geburtstag · 19.12.2026');
  assert.ok((await page.locator('#detail .anf-head .anf-meta').innerText()).includes('von Hand angelegt'));
  const id = Number(new URL(page.url()).hash.slice(1));
  assert.equal(rowOf(id).quelle, 'hand');
  await context.close();
});

test('bei 390 px keine waagrechte Scrollleiste', async () => {
  const id = insert();
  const { context, page } = await open(390);
  await page.waitForSelector('#list .list-row');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390);
  await page.goto(`${portal.base}/anfragen/#${id}`);
  await page.waitForSelector('#detail .anf-sec');
  await waitForm(page);
  for (const art of ['neu', 'vorhanden', 'kunde']) {
    await page.check(`#rmForm input[name="ort"][value="${art}"]`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, art);
  }
  await page.check('#rmForm input[name="art"][value="company"]');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390);
  await context.close();
});

test('Hell und Dunkel: keine festen Farbwerte in anfragen.css', async () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'modules', 'anfragen', 'web', 'anfragen.css'), 'utf8');
  const ohneVar = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/var\([^)]*\)/g, '');
  assert.equal(/#[0-9a-f]{3,6}\b/i.test(ohneVar), false, 'fester Farbwert (#...)');
  assert.equal(/rgba?\(/i.test(ohneVar), false, 'fester Farbwert (rgb)');
  const html = fs.readFileSync(path.join(__dirname, '..', 'modules', 'anfragen', 'web', 'index.html'), 'utf8');
  assert.ok(html.indexOf('/js/theme.js') > 0 && html.indexOf('/js/theme.js') < html.indexOf('/css/style.css'));
  assert.equal(/\u2014/.test(css + html + fs.readFileSync(path.join(__dirname, '..', 'modules', 'anfragen', 'web', 'anfragen.js'), 'utf8')), false, 'Gedankenstrich');
});

test('Hell und Dunkel: Bildschirmfotos', async () => {
  const id = insert();
  for (const theme of ['dark', 'light']) {
    for (const width of WIDTHS) {
      const name = `${width}-${theme === 'dark' ? 'dunkel' : 'hell'}`;
      const { context, page } = await open(width, '', theme);
      await page.waitForSelector('#list .list-row');
      assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), theme);
      await page.screenshot({ path: path.join(SCREENS, `anfragen-liste-${name}.png`), fullPage: true });
      await page.goto(`${portal.base}/anfragen/#${id}`);
      await page.waitForSelector('#detail .anf-sec');
      await waitForm(page);
      await page.screenshot({ path: path.join(SCREENS, `anfragen-detail-${name}.png`), fullPage: true });
      await context.close();
    }
  }
});

test('Testanfrage löschen: mit Rückfrage, danach zurück zur Liste und nicht mehr gezählt', async () => {
  for (const width of WIDTHS) {
    portal.db.exec('DELETE FROM anfragen');
    const keep = insert({ felder: [f('Name', 'Echte Anfrage')] });
    const id = insert({ status: 'abgelehnt' });
    const { context, page, errors } = await openDetail(width, id);
    await page.getByRole('button', { name: 'Testanfrage löschen' }).click();
    // erst nachfragen, Abbrechen lässt alles, wie es ist
    await page.getByRole('button', { name: 'Abbrechen' }).click();
    assert.equal(rowOf(id).geloescht_at, null);
    await page.getByRole('button', { name: 'Testanfrage löschen' }).click();
    await page.getByRole('button', { name: 'Endgültig löschen' }).click();
    await page.waitForSelector('#woche');
    assert.equal(await page.locator('#woche').textContent(), 'Diese Woche: 1 Anfrage');
    assert.ok(rowOf(id).geloescht_at);
    assert.equal(rowOf(keep).geloescht_at, null);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

// Privatkunden: Der Auftraggeber wird in Rentman automatisch Kontaktperson am Projekt.
test('neuer Privatkunde wird automatisch Kontaktperson', async () => {
  const id = insert({ felder: BEISPIEL.map(x => (x.label === 'Name' ? f('Name', 'Erika Beispiel') : x)) });
  const { context, page } = await openDetail(390, id);
  await waitForm(page);
  await page.waitForSelector('#rmForm input[name="kunde"][value="neu"]:checked');
  assert.equal(await page.locator('#rmForm input[name="art"][value="private"]').isChecked(), true);
  assert.match(await page.locator('#rmForm').innerText(), /auch als Kontaktperson/);
  await page.locator('#rmForm fieldset', { hasText: 'Neuen Kunden anlegen' }).screenshot({ path: path.join(SCREENS, 'anfragen-privat-neu-390-dunkel.png') });
  await page.click('#anlegenBtn');
  await page.waitForSelector('#rmResult');
  const kundeId = writes().find(c => /:setClient$/.test(c.path)).body.client;
  const person = writes().find(c => c.path === `/contacts/${kundeId}/contactpersons`);
  assert.ok(person, 'keine Kontaktperson angelegt');
  assert.deepEqual(person.body, { firstname: 'Erika', lastname: 'Beispiel', email: 'test@example.com', phone: '0171 2345678' });
  assert.equal(writes().find(c => /:setClient$/.test(c.path)).body.contact_person, 201);
  await context.close();
});

test('vorhandener Privatkunde ohne passende Person: Auftraggeber wird neue Kontaktperson', async () => {
  contacts = [{ id: 78, displayname: 'Erika Beispiel', type: 'private', firstname: 'Erika', surname: 'Beispiel', email_1: 'test@example.com' }];
  const id = insert({ felder: BEISPIEL.map(x => (x.label === 'Name' ? f('Name', 'Erika Beispiel') : x)) });
  const { context, page } = await openDetail(1280, id);
  await waitForm(page);
  await page.check('#rmForm input[name="kunde"][value="78"]');
  await page.waitForSelector('#rmForm input[name="ap"][value="neu"]:checked');
  assert.equal(await page.inputValue('#apVorname'), 'Erika');
  assert.equal(await page.inputValue('#apNachname'), 'Beispiel');
  await page.click('#anlegenBtn');
  await page.waitForSelector('#rmResult');
  const person = writes().find(c => /^\/contacts\/78\/contactpersons$/.test(c.path));
  assert.ok(person, 'keine Kontaktperson angelegt');
  assert.equal(person.body.firstname, 'Erika'); assert.equal(person.body.lastname, 'Beispiel');
  assert.equal(person.body.email, 'test@example.com');
  assert.equal(writes().find(c => /:setClient$/.test(c.path)).body.contact_person, 201);
  await context.close();
});

test('vorhandener Privatkunde mit passender Person: diese wird Kontaktperson, keine neue', async () => {
  contacts = [{ id: 79, displayname: 'Paula Planer', type: 'private', firstname: 'Paula', surname: 'Planer', email_1: 'p@example.com' }];
  const id = insert({ felder: BEISPIEL.map(x => (x.label === 'Name' ? f('Name', 'Paula Planer') : x.label === 'E-Mail' ? f('E-Mail', 'p@example.com') : x)) });
  const { context, page } = await openDetail(390, id);
  await waitForm(page);
  await page.check('#rmForm input[name="kunde"][value="79"]');
  await page.waitForSelector('#rmForm input[name="ap"][value="41"]:checked');
  await page.locator('#rmForm fieldset', { hasText: 'Kontaktperson' }).screenshot({ path: path.join(SCREENS, 'anfragen-privat-kontaktperson-390-dunkel.png') });
  await page.click('#anlegenBtn');
  await page.waitForSelector('#rmResult');
  assert.equal(writes().filter(c => /contactpersons$/.test(c.path)).length, 0);
  assert.equal(writes().find(c => /:setClient$/.test(c.path)).body.contact_person, 41);
  await context.close();
});

// Rückruf-Formular der Website
const RUECKRUF = [f('Subject', 'Rückruf · Max Beispiel · 089 1234567 · Preise'), f('Name', 'Max Beispiel'), f('Telefon', '089 1234567'),
  f('Grund', 'Preise'), f('Notiz', 'Firmenfeier im Juni, ca. 100 Gäste'), f('Seite', '/kontakt/'), f('Sprache', 'Deutsch')];
const insertRueckruf = (status = 'neu') => Number(portal.db.prepare("INSERT INTO anfragen (quelle, form_name, art, eingang_at, felder, status) VALUES ('netlify', 'rueckruf', 'rueckruf', ?, ?, ?)")
  .run(new Date().toISOString(), JSON.stringify(RUECKRUF), status).lastInsertRowid);

test('Rückruf in der Liste: Grund, Name, Telefon und Schild Rückruf', async () => {
  const id = insertRueckruf();
  const { context, page, errors } = await open(390);
  const row = page.locator(`#list a[href="#${id}"]`);
  await row.waitFor();
  assert.equal(await row.locator('.list-row-title').innerText(), 'Rückruf · Preise');
  assert.equal(await row.locator('.anf-row-sub').innerText(), 'Max Beispiel · 089 1234567');
  assert.ok((await row.locator('.anf-row-meta').textContent()).includes('Rückruf'));
  await page.screenshot({ path: path.join(SCREENS, 'rueckruf-liste-390-dunkel.png'), fullPage: true });
  assert.deepEqual(errors, []);
  await context.close();
});

test('Rückruf im Detail: Anrufen, Zurückgerufen, Wieder öffnen; in Rentman passiert nichts', async () => {
  const id = insertRueckruf();
  for (const [width, theme] of [[390, 'dark'], [1280, 'light']]) {
    const { context, page, errors } = await openDetail(width, id, theme);
    assert.equal(await page.locator('#detail .anf-head h2').textContent(), 'Rückruf · Preise');
    const info = await page.locator('#detail .anf-info').innerText();
    for (const v of ['Max Beispiel', '089 1234567', 'Preise', 'Firmenfeier im Juni, ca. 100 Gäste', '/kontakt/', 'Deutsch']) assert.ok(info.includes(v), `fehlt: ${v}`);
    assert.equal(await page.locator('#detail .anf-sec h3', { hasText: 'Weitere Angaben' }).count(), 0);
    const call = page.locator('#rmRueckruf a#anrufenBtn');
    assert.equal(await call.getAttribute('href'), 'tel:0891234567');
    assert.ok((await call.textContent()).includes('Anrufen'));
    await page.waitForSelector('#rmForm');   // ein Auftrag kann weiter in Rentman angelegt werden
    await page.screenshot({ path: path.join(SCREENS, `rueckruf-detail-${width}-${theme === 'dark' ? 'dunkel' : 'hell'}.png`), fullPage: true });
    if (width === 1280) {
      await page.click('#zurueckgerufenBtn');
      await page.waitForSelector('#rmDone');
      assert.ok((await page.locator('#rmDone').textContent()).includes('Zurückgerufen'));
      assert.ok((await page.locator('#rmDone').innerText()).includes('von Chef'));
      assert.equal(rowOf(id).status, 'zurueckgerufen');
      assert.match(await page.locator('#detail .anf-head .anf-meta').innerText(), /Zurückgerufen/);
      await page.click('#oeffnenBtn');
      await page.waitForSelector('#rmRueckruf');
      assert.equal(rowOf(id).status, 'neu');
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  assert.equal(writes().length, 0);
});

test('zurückgerufener Rückruf steht unter Erledigt mit grünem Schild', async () => {
  const id = insertRueckruf('zurueckgerufen');
  const { context, page } = await open(1280, '#erledigt');
  const row = page.locator(`#list a[href="#${id}"]`);
  await row.waitFor();
  assert.ok((await row.locator('.st-chip').textContent()).includes('Zurückgerufen'));
  assert.ok(await row.evaluate(el => el.classList.contains('st-row-done')));
  await context.close();
});

#!/usr/bin/env node
// Screenshots des Portals mit allen Programmen (Vorher/Nachher-Vergleich beim Design).
//   node design-review/screenshots.js <zielordner>        z. B. design-review/vorher
//
// Was passiert:
// - Startet das echte Portal (server.js) in diesem Prozess mit eigener Datenbank in einem Temp-Ordner
//   (PORTAL_DATA_DIR, wie test/portal-helpers.js) und füllt es über die echte API und direkt in der Datenbank
//   mit frei erfundenen Demodaten (Admin, Mitarbeiter, Dokumente, Ankündigungen, Codes, Überstunden,
//   Catering, Anfragen).
// - Startet die Buchhaltung aus dem Nachbar-Repository (BUCHHALTUNG_DIR, Standard /home/user/munichflavour-buchhaltung)
//   mit Fake-Drive, In-Memory-Datenbank und Portal-Anmeldung (dessen design-review/demo.js) und hängt sie über
//   BUCHHALTUNG_URL/BUCHHALTUNG_TOKEN hinter den echten Portal-Proxy. Ihre Bilder landen im Buchhaltungs-Repository
//   unter design-review/<gleicher Ordnername> (oder BUCHHALTUNG_ZIEL).
// - Startet den Kartengenerator (KARTEN_LOKAL=1) mit dem Python aus KARTEN_PYTHON (Standard: venv im Scratchpad).
//   Rentman ist nicht erreichbar: Projektliste und Karten-Entwurf kommen im Browser aus erfundenen Daten,
//   die Vorschau-PDFs rendert der echte Python-Generator.
// - Fotografiert jede wichtige Seite in Desktop 1440x900 und Mobil 390x844, jeweils Dunkel und Hell.
// Am Ende werden Server, Python-Prozess und Temp-Ordner beendet bzw. gelöscht.
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const { chromium } = require('playwright');
const { VIEWPORTS, THEMES, newContext, shoot, fileName, settle } = require('./kamera.js');

const REPO = path.resolve(__dirname, '..', '..');
const BUCHHALTUNG_DIR = process.env.BUCHHALTUNG_DIR || '/home/user/munichflavour-buchhaltung';
const KARTEN_PYTHON = process.env.KARTEN_PYTHON || 'python3';
const FIXED_NOW = '2026-12-07T10:00:00Z';
// Passwörter nur für die Wegwerf-Datenbank dieses Laufs, jedes Mal neu ausgewürfelt.
const ADMIN_PW = crypto.randomBytes(12).toString('hex');
const EMP_PW = crypto.randomBytes(12).toString('hex');

const log = (...a) => console.log(...a);
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  s.on('error', reject);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------------------------------------ Dateien

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Erfundenes PDF-Dokument (A4) aus einfachem HTML.
async function makePdf(browser, title, paragraphs) {
  const page = await browser.newPage();
  try {
    await page.setContent(`<!doctype html><html><body style="font:12pt/1.5 Helvetica,Arial,sans-serif;color:#111;margin:0">
      <div style="padding:22mm 20mm"><div style="font-size:9pt;letter-spacing:.2em;color:#777">MUNICH FLAVOUR · DEMO</div>
      <h1 style="font-size:22pt;margin:6mm 0 8mm">${esc(title)}</h1>
      ${paragraphs.map((p) => (Array.isArray(p) ? `<ul>${p.map((li) => `<li>${esc(li)}</li>`).join('')}</ul>` : `<p>${esc(p)}</p>`)).join('')}
      <p style="margin-top:14mm;font-size:9pt;color:#777">Beispieldokument mit erfundenem Inhalt für Screenshots.</p></div></body></html>`);
    return await page.pdf({ format: 'A4', printBackground: true });
  } finally { await page.close(); }
}

// Erfundenes Bild (z. B. Dienstplan) als PNG.
async function makePng(browser, title, rows) {
  const page = await browser.newPage({ viewport: { width: 800, height: 520 }, deviceScaleFactor: 1 });
  try {
    await page.setContent(`<!doctype html><html><body style="margin:0;font:15px Helvetica,Arial,sans-serif;background:#fff">
      <div style="padding:28px"><h2 style="margin:0 0 16px">${esc(title)}</h2>
      <table style="border-collapse:collapse;width:100%">${rows.map((r, i) => `<tr style="background:${i ? (i % 2 ? '#f4f4f5' : '#fff') : '#111'};color:${i ? '#111' : '#fff'}">${r.map((c) => `<td style="padding:8px 10px;border:1px solid #ddd">${esc(c)}</td>`).join('')}</tr>`).join('')}</table>
      <p style="color:#777;font-size:12px">Demodaten, frei erfunden.</p></div></body></html>`);
    return await page.screenshot({ type: 'png' });
  } finally { await page.close(); }
}

// ------------------------------------------------------------------------------------------------ API-Client

function client(base) {
  let cookie = '';
  const call = async (method, p, body) => {
    const headers = { origin: base, ...(cookie ? { cookie } : {}) };
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { payload = JSON.stringify(body); headers['content-type'] = 'application/json'; }
    const res = await fetch(base + p, { method, headers, body: payload, redirect: 'manual' });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* keine JSON-Antwort */ }
    if (res.status >= 400) throw new Error(`${method} ${p}: ${res.status} ${text.slice(0, 200)}`);
    return json;
  };
  return { call, login: (u, pw) => call('POST', '/api/login', { username: u, password: pw }) };
}

// ------------------------------------------------------------------------------------------------ Demodaten

async function seedPortal({ base, db, browser, bcrypt }) {
  const hash = (pw) => bcrypt.hashSync(pw, 4);
  db.prepare(`INSERT INTO users (username, password_hash, full_name, role, password_set, theme) VALUES ('admin', ?, 'Toni Demo', 'admin', 1, 'dark')`).run(hash(ADMIN_PW));
  const admin = client(base);
  await admin.login('admin', ADMIN_PW);

  // Mitarbeiter: über die echte API angelegt (Einladungslink), danach mit bekanntem Passwort versehen.
  const emp = {};
  for (const [username, full_name] of [['lena', 'Lena Beispiel'], ['jonas', 'Jonas Muster'], ['mira', 'Mira Neumann'], ['sam', 'Sam Probe']]) {
    emp[username] = await admin.call('POST', '/api/admin/employees', { username, full_name, is_new: username === 'sam' });
  }
  for (const u of ['lena', 'jonas', 'mira']) {
    db.prepare('UPDATE users SET password_hash = ?, password_set = 1 WHERE username = ?').run(hash(EMP_PW), u);
  }
  db.prepare("UPDATE users SET must_change_password = 1 WHERE username = 'mira'").run();
  db.prepare("DELETE FROM invites WHERE user_id IN (SELECT id FROM users WHERE username IN ('lena', 'jonas', 'mira'))").run();
  await admin.call('PUT', `/api/admin/employees/${emp.lena.id}/programs`, { programs: ['karten'] });
  await admin.call('PUT', `/api/admin/employees/${emp.jonas.id}/programs`, { programs: ['catering', 'karten'] });
  for (const [h, note] of [[8, 'Hochzeit am See'], [12.5, 'Firmenfeier Eventhaus Nordlicht'], [10.5, 'Abbau früher fertig']]) {
    await admin.call('PUT', `/api/admin/employees/${emp.lena.id}/overtime`, { hours: h, note });
  }
  await admin.call('PUT', `/api/admin/employees/${emp.jonas.id}/overtime`, { hours: 6, note: 'Sommerfest Tech Campus' });

  // Personalakte von Lena (erfunden): Angaben, Lohn und die Unterlagen sind da, also nichts zu tun.
  await admin.call('PUT', `/api/admin/personal/${emp.lena.id}/profile`, { employment: 'minijob', entry_date: '2025-04-01', street: 'Beispielweg 5',
    zip: '80000', city: 'Musterstadt', phone: '0170 0000000', clothing_size: 'M', license_has: true, license_classes: ['B'] });
  await admin.call('POST', `/api/admin/personal/${emp.lena.id}/wages`, { valid_from: '2026-01-01', euro: '15,00' });
  for (const [kind, extra] of [['fragebogen', {}], ['hygiene', { doc_date: '2025-04-02' }]]) {
    const form = new FormData();
    form.append('kind', kind);
    for (const [k, v] of Object.entries(extra)) form.append(k, v);
    form.append('file', new Blob([await makePdf(browser, 'Unterlage', ['Beispiel'])], { type: 'application/pdf' }), `${kind}.pdf`);
    await admin.call('POST', `/api/admin/personal/${emp.lena.id}/docs`, form);
  }
  await admin.call('PUT', `/api/admin/employees/${emp.mira.id}/overtime`, { hours: -2, note: 'früher gegangen' });

  // Ordner und Dokumente
  const folder = async (name, parent_id) => (await admin.call('POST', '/api/admin/folders', { name, parent_id })).id;
  const fAnl = await folder('Anleitungen');
  const fHyg = await folder('Hygiene und Sicherheit');
  const fRez = await folder('Rezepte');
  const fSig = await folder('Signature Drinks', fRez);
  const fVer = await folder('Verträge und Formulare');
  const upload = async (folderId, name, buffer, type, description) => {
    const form = new FormData();
    form.append('files', new Blob([buffer], { type }), name);
    if (folderId) form.append('folder_id', String(folderId));
    form.append('description', description);
    return (await admin.call('POST', '/api/admin/documents', form)).ids[0];
  };
  const docs = {};
  docs.aufbau = await upload(fAnl, 'Checkliste Aufbau mobile Bar.pdf', await makePdf(browser, 'Checkliste Aufbau mobile Bar', [
    'Vor jedem Event gemeinsam abhaken. Die Reihenfolge spart Wege beim Aufbau.',
    ['Theke ausrichten, Bremsen fest', 'Kühlanhänger anschließen und Temperatur prüfen', 'Eis in die Wannen, Deckel drauf', 'Gläser polieren, Garnituren schneiden', 'Kasse und Kartenleser testen'],
    'Beim Abbau gilt dieselbe Liste rückwärts. Leergut sortiert in die Kisten.']), 'application/pdf', 'Ablauf vor jedem Event');
  docs.kasse = await upload(fAnl, 'Kasse und Kartenleser.pdf', await makePdf(browser, 'Kasse und Kartenleser', [
    'So startest du die Kasse, buchst Getränke und schließt den Tag ab.', ['Tablet einschalten, App öffnen', 'Schicht beginnen', 'Am Ende Tagesabschluss drucken']]), 'application/pdf', 'Kurzanleitung für die Schicht');
  docs.hygiene = await upload(fHyg, 'Hygieneplan Bar.pdf', await makePdf(browser, 'Hygieneplan Bar', [
    'Gilt ab 1. Dezember 2026 für alle Einsätze.', ['Hände waschen vor Schichtbeginn und nach jeder Pause', 'Schneidebretter nach Farben trennen', 'Kühlkette dokumentieren (Liste im Anhänger)', 'Offene Säfte nach 24 Stunden entsorgen'],
    'Fragen bitte an die Schichtleitung.']), 'application/pdf', 'Neue Regeln ab Dezember');
  docs.brand = await upload(fHyg, 'Brandschutz im Lager.pdf', await makePdf(browser, 'Brandschutz im Lager', [
    'Feuerlöscher hängen am Eingang und neben dem Kühlraum. Fluchtweg frei halten.']), 'application/pdf', '');
  docs.rezepte = await upload(fSig, 'Signature Drinks Winter 2026.pdf', await makePdf(browser, 'Signature Drinks Winter 2026', [
    'Alle Mengen pro Glas.', ['Isar Mule: 4 cl Wodka, Limette, Ginger Beer, Gurke', 'Bratapfel Spritz: Apfelsaft, Zimtsirup, Sekt', 'Alpen Tonic (alkoholfrei): Holunder, Tonic, Rosmarin']]), 'application/pdf', 'Rezepte und Gläser');
  docs.klassiker = await upload(fRez, 'Klassiker Grundrezepte.pdf', await makePdf(browser, 'Klassiker Grundrezepte', [
    ['Mojito', 'Moscow Mule', 'Aperol Spritz', 'Gin Tonic', 'Hugo']]), 'application/pdf', '');
  docs.urlaub = await upload(fVer, 'Urlaubsantrag Vorlage.pdf', await makePdf(browser, 'Urlaubsantrag', [
    'Name: ____________   Zeitraum: ____________', 'Bitte zwei Wochen vorher abgeben.']), 'application/pdf', 'Zum Ausdrucken');
  docs.lager = await upload(null, 'Lageplan Lager.png', await makePng(browser, 'Lageplan Lager', [
    ['Regal', 'Inhalt', 'Hinweis'], ['A1', 'Gläser Longdrink', 'Kisten oben leicht'], ['A2', 'Gläser Tumbler', ''], ['B1', 'Sirupe und Säfte', 'Ältestes nach vorn'], ['C', 'Theken und Deko', 'Nur zu zweit tragen']]), 'image/png', 'Wo was steht');

  // Ankündigungen: eine Pflicht-Ankündigung mit Dokument, eine mit hochgeladenem Bild, eine einfache
  const ann = async (fields, files = []) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, String(v));
    for (const f of files) form.append('files', new Blob([f.buffer], { type: f.type }), f.name);
    return (await admin.call('POST', '/api/admin/announcements', form)).id;
  };
  const a1 = await ann({ title: 'Weihnachtsfeier am 19. Dezember', body: 'Wir feiern im Lager ab 18 Uhr. Für Essen und Getränke ist gesorgt, Partner sind herzlich willkommen. Bitte bis Freitag kurz zusagen.' });
  const a2 = await ann({ title: 'Dienstplan Januar ist online', body: 'Bitte prüft eure Schichten und meldet Tauschwünsche bis zum 20. Dezember.' },
    [{ name: 'Dienstplan Januar.png', type: 'image/png', buffer: await makePng(browser, 'Dienstplan Januar 2027', [
      ['Datum', 'Event', 'Team'], ['Sa 09.01.', 'Neujahrsempfang Demohausen', 'Lena, Jonas'], ['Fr 15.01.', 'Firmenevent Tech Campus', 'Mira, Sam'], ['Sa 23.01.', 'Geburtstag Familie Beispiel', 'Lena, Mira']]) }]);
  const a3 = await ann({ title: 'Neue Hygieneregeln ab Dezember', body: 'Bitte lies den Hygieneplan vor deiner nächsten Schicht und bestätige kurz, dass du ihn kennst.', requires_confirmation: 'true', document_ids: JSON.stringify([docs.hygiene]) });

  // Codes
  for (const [label, code, note] of [['WLAN Lager', 'Lager-Gast-2026', 'Netz "MF-Lager"'], ['Hintereingang Lager', '4 7 1 1', 'nach 22 Uhr Alarm beachten'],
    ['Schlüsseltresor Transporter', '2580', ''], ['Kühlanhänger Schloss', '0815', 'Zahlen nach links drehen']]) {
    await admin.call('POST', '/api/admin/access-codes', { label, code, note });
  }

  // Catering (Lieferanten, Speisen, Bestellungen über die API)
  const sup = {};
  for (const [name, contact, note] of [['Feinkost Alpenblick', 'bestellung@alpenblick.example, 089 000 111', 'Bestellung bis Mittwoch 12 Uhr'],
    ['Isarfrisch Großmarkt', 'Filiale Ost, Kundennummer 00042', ''], ['Backstube Demo', 'backstube@demo.example', 'Brot am Vortag bestellen'],
    ['Molkerei Grünwiese', '', 'Lieferung nur Di und Fr']]) {
    sup[name] = (await admin.call('POST', '/api/catering/suppliers', { name, contact, note })).id;
  }
  const dish = (body) => admin.call('POST', '/api/catering/dishes', body);
  await dish({ name: 'Couscous-Salat mit Minze', category: 'weckglas', ingredients: [{ name: 'Couscous-Salat', qtyPerPortion: '52', unit: 'g', packSize: '1000', articleNo: 'FA-210', supplierId: sup['Feinkost Alpenblick'] }],
    garnish: [{ name: 'Cherrytomate', qtyPerGlass: '1', unit: 'stk', packSize: '250', supplierId: sup['Isarfrisch Großmarkt'] }, { name: 'Minze', qtyPerGlass: '0.05', unit: 'bund', packSize: '1', supplierId: sup['Isarfrisch Großmarkt'] }] });
  await dish({ name: 'Linsensalat Orient', category: 'weckglas', note: 'Füllmenge geschätzt, bitte beim nächsten Event prüfen.', ingredients: [{ name: 'Linsensalat', qtyPerPortion: '48', unit: 'g', packSize: '1000', articleNo: 'FA-118', supplierId: sup['Feinkost Alpenblick'] }],
    garnish: [{ name: 'Petersilie', qtyPerGlass: '1', unit: 'g', packSize: '100', supplierId: sup['Isarfrisch Großmarkt'] }] });
  await dish({ name: 'Tomate Mozzarella', category: 'weckglas', ingredients: [{ name: 'Mini-Mozzarella', qtyPerPortion: '30', unit: 'g', packSize: '1000', supplierId: sup['Molkerei Grünwiese'] }, { name: 'Kirschtomaten', qtyPerPortion: '35', unit: 'g', packSize: '500', supplierId: sup['Isarfrisch Großmarkt'] }],
    garnish: [{ name: 'Basilikum', qtyPerGlass: '0.5', unit: 'g', packSize: '50', supplierId: sup['Isarfrisch Großmarkt'] }] });
  await dish({ name: 'Obatzda-Brot', category: 'brotzeit', ingredients: [{ name: 'Bauernbrot', qtyPerPortion: '1', unit: 'hscheibe', packSize: '30', supplierId: sup['Backstube Demo'] }, { name: 'Obatzda', qtyPerPortion: '40', unit: 'g', packSize: '1000', supplierId: sup['Molkerei Grünwiese'] }],
    garnish: [{ name: 'Radieschen', qtyPerGlass: '0.5', unit: 'stk', packSize: '20', supplierId: sup['Isarfrisch Großmarkt'] }, { name: 'Schnittlauch', qtyPerGlass: '0.05', unit: 'bund', packSize: '1' }] });
  await dish({ name: 'Kräuterfrischkäse-Brot', category: 'brotzeit', ingredients: [{ name: 'Bauernbrot', qtyPerPortion: '1', unit: 'hscheibe', packSize: '30', supplierId: sup['Backstube Demo'] }, { name: 'Kräuterfrischkäse', qtyPerPortion: '35', unit: 'g', packSize: '1500', supplierId: sup['Molkerei Grünwiese'] }],
    garnish: [{ name: 'Kresse', qtyPerGlass: '2', unit: 'g', packSize: '100', supplierId: sup['Isarfrisch Großmarkt'] }] });
  await dish({ name: 'Mousse au Chocolat', category: 'dessert', ingredients: [{ name: 'Schokomousse', qtyPerPortion: '60', unit: 'g', packSize: '2000', supplierId: sup['Feinkost Alpenblick'] }] });
  await admin.call('PUT', '/api/catering/settings', { glassesPerPerson: '2', brotzeitPerPerson: '2' });
  const order = (body) => admin.call('POST', '/api/catering/orders', { glassesPerPerson: '2', brotzeitPerPerson: '2', guestsSource: 'manuell eingegeben', ...body });
  const lines = (...names) => names.map((n) => ({ rentmanName: n, blockName: 'Catering' }));
  const o1 = await order({ name: 'Weihnachtsfeier Eventhaus Nordlicht', number: '2026-140', eventDate: '2026-12-12', guests: '80',
    lines: lines('Couscous-Salat mit Minze', 'Linsensalat Orient', 'Tomate Mozzarella', 'Obatzda-Brot', 'Kräuterfrischkäse-Brot') });
  const o2 = await order({ name: 'Sommerfest Tech Campus Isarblick', number: '2026-098', eventDate: '2026-07-18', guests: '120',
    lines: lines('Couscous-Salat mit Minze', 'Tomate Mozzarella', 'Obatzda-Brot') });
  await admin.call('POST', `/api/catering/orders/${o2.id}/finalize`, { rev: o2.rev });
  await order({ name: 'Geburtstag Familie Beispiel', number: '2026-151', eventDate: '2027-01-23', guests: '35',
    lines: lines('Linsensalat Orient', 'Rote-Bete-Carpaccio im Glas', 'Obatzda-Brot') });

  // Anfragen (wie vom Website-Formular): direkt in die Tabelle, Felder wie im echten Formular beschriftet
  const anf = db.prepare(`INSERT INTO anfragen (netlify_id, quelle, form_name, eingang_at, felder, status, status_by, status_at, rentman_project_number)
    VALUES (?, 'netlify', 'anfrage', ?, ?, ?, ?, ?, ?)`);
  const felder = (o) => JSON.stringify(Object.entries(o).map(([label, value]) => ({ key: label.toLowerCase(), label, value })));
  const adminId = db.prepare("SELECT id FROM users WHERE username = 'admin'").get().id;
  const anfragen = [
    ['demo-1', '2026-12-07T07:42:00.000Z', { 'Name oder Firma': 'Tech Campus Isarblick GmbH, Jana Probe', 'E-Mail': 'jana.probe@example.com', 'Telefon': '089 000 000 11', 'Datum': '15.01.2027', 'Uhrzeit': '18:00', 'Gäste': '150', 'Anlass': 'Firmenevent', 'Straße und Hausnummer': 'Demoweg 12', 'PLZ': '80000', 'Ort': 'München', 'Bar': 'Cocktailbar, Bierbar', 'Getränke': 'Cocktails, Bier, Softdrinks', 'Branding': 'Ja, Logo auf der Theke', 'Nachricht': 'Wir planen unseren Neujahrsempfang und hätten gern eine Bar mit zwei Stationen. Fingerfood wäre auch interessant.', 'Aufmerksam durch': 'Empfehlung' }, 'neu'],
    ['demo-2', '2026-12-06T16:05:00.000Z', { 'Name oder Firma': 'Paula Beispiel', 'E-Mail': 'paula@example.org', 'Telefon': '0170 0000000', 'Datum': '05.06.2027', 'Gäste': '90', 'Anlass': 'Hochzeit', 'Veranstaltungsadresse': 'Gut Demohof, Seestraße 3, 82000 Demohausen', 'Bar': 'Cocktailbar', 'Getränke': 'Cocktails, Mocktails', 'Nachricht': 'Wir heiraten im Juni und suchen eine mobile Bar für den Abend.', 'Aufmerksam durch': 'Instagram' }, 'neu'],
    ['demo-3', '2026-12-03T09:30:00.000Z', { 'Name oder Firma': 'Kunstverein Weißwurst e. V.', 'E-Mail': 'info@kunstverein.example', 'Datum': '20.03.2027', 'Gäste': '60', 'Anlass': 'Vernissage', 'Ort': 'München', 'Bar': 'Weinbar', 'Getränke': 'Wein, Sekt, Softdrinks', 'Nachricht': 'Kleine Vernissage, eher ruhig.' }, 'neu'],
    ['demo-4', '2026-11-28T11:00:00.000Z', { 'Name oder Firma': 'Stadtwerke Demohausen', 'E-Mail': 'events@stadtwerke.example', 'Datum': '12.12.2026', 'Gäste': '80', 'Anlass': 'Weihnachtsfeier', 'Bar': 'Cocktailbar', 'Getränke': 'Cocktails, Glühwein' }, 'angelegt'],
    ['demo-5', '2026-11-20T14:15:00.000Z', { 'Name oder Firma': 'Max Test', 'E-Mail': 'max@example.net', 'Datum': '24.12.2026', 'Gäste': '8', 'Anlass': 'Privat', 'Nachricht': 'Kleine Runde zuhause.' }, 'abgelehnt'],
  ];
  for (const [id, at, f, status] of anfragen) {
    anf.run(id, at, felder(f), status, status === 'neu' ? null : adminId, status === 'neu' ? null : '2026-12-01T10:00:00.000Z', status === 'angelegt' ? '2026-138' : null);
  }

  // Lesebestätigungen: Jonas hat die Pflicht-Ankündigung bestätigt, Lena und Mira noch nicht.
  const conf = db.prepare('INSERT OR REPLACE INTO announcement_reads (announcement_id, user_id, seen_at, confirmed_at) VALUES (?, ?, ?, ?)');
  conf.run(a3, emp.jonas.id, '2026-12-05 08:10:00', '2026-12-05 08:12:00');
  conf.run(a1, emp.jonas.id, '2026-12-04 19:00:00', null);
  conf.run(a2, emp.lena.id, '2026-12-03 12:00:00', null);

  const ids = { announcements: [a1, a2, a3], docs, orders: [o1.id, o2.id], invite: emp.sam.invite.token };
  normalizeTimes(db, ids);
  return ids;
}

// Eingeplante Events aus Rentman (erfunden) für Lena und Jonas: eins vorbei mit offener Abschlussliste, zwei in dieser Woche.
// Der Server rechnet für den Eventabschluss mit FIXED_NOW, damit die Bilder stabil bleiben.
function seedEvents(app, db) {
  const { applySync } = require(path.join(REPO, 'modules', 'eventabschluss', 'sync'));
  const { setMeta } = require(path.join(REPO, 'modules', 'eventabschluss', 'schema'));
  app.locals.eventabschlussNow = () => Date.parse(FIXED_NOW);
  applySync(db, {
    crew: [{ id: 'c1', name: 'Lena Beispiel', email: null }, { id: 'c2', name: 'Jonas Muster', email: null }],
    projects: [
      { id: 'p1', number: '2026-133', name: 'Firmenfeier Eventhaus Nordlicht', statusName: 'Bestätigt' },
      { id: 'p2', number: '2026-144', name: 'Glühweinabend Tech Campus', statusName: 'Bestätigt' },
      { id: 'p3', number: '2026-140', name: 'Weihnachtsfeier Eventhaus Nordlicht', statusName: 'Bestätigt' },
    ],
    assignments: [
      { projectId: 'p1', crewId: 'c1', start: '2026-12-05T16:00:00.000Z', end: '2026-12-06T00:00:00.000Z' },
      { projectId: 'p1', crewId: 'c2', start: '2026-12-05T16:00:00.000Z', end: '2026-12-05T23:30:00.000Z' },
      { projectId: 'p2', crewId: 'c1', start: '2026-12-09T15:00:00.000Z', end: '2026-12-09T21:00:00.000Z', functionName: 'Bar', remark: 'Bitte warm anziehen, die Bar steht draußen.' },
      { projectId: 'p3', crewId: 'c1', start: '2026-12-12T15:00:00.000Z', end: '2026-12-12T23:00:00.000Z', functionName: 'Service' },
      { projectId: 'p3', crewId: 'c2', start: '2026-12-12T15:00:00.000Z', end: '2026-12-12T23:00:00.000Z' },
    ],
  }, Date.parse(FIXED_NOW));
  setMeta(db, 'ab', '2026-12-01');
  // Gebuchtes Material wie aus Rentman: Cocktails gesamt, Getränke je Flasche, Kaffee pauschal
  db.prepare("UPDATE ea_events SET material = ? WHERE project_id = 'p1'").run(JSON.stringify({ groups: [
    { name: 'Cocktails und Longdrinks', kind: 'gesamt', items: [] }, { name: 'Smoothies', kind: 'gesamt', items: [] },
    { name: 'Getränke', kind: 'flaschen', items: ['Bier', 'Radler', 'Spezi', 'Wasser', 'Weißwein', 'Prosecco'] },
    { name: 'Kaffee', kind: 'pauschal', items: [] }] }));
  // Ort und Getränke für die goldene Karte „Als Nächstes“
  db.prepare(`UPDATE ea_events SET customer_name = 'Tech Campus Demohausen', location_name = 'Tech Campus, Innenhof',
    location_address = 'Beispielweg 5, 80000 München', material = ? WHERE project_id = 'p2'`).run(JSON.stringify({ groups: [
    { name: 'Heißgetränke', kind: 'gesamt', items: [] }, { name: 'Glühwein', kind: 'gesamt', items: [] }] }));
  // Kunde, Ort und Getränke für die aufgeklappte Zeile unter „Deine Events“
  db.prepare(`UPDATE ea_events SET customer_name = 'Eventhaus Nordlicht GmbH', location_name = 'Eventhaus Nordlicht',
    location_address = 'Musterstraße 12, 80000 München', material = ? WHERE project_id = 'p3'`).run(JSON.stringify({ groups: [
    { name: 'Cocktails und Longdrinks', kind: 'gesamt', items: [] }, { name: 'Getränke', kind: 'flaschen', items: ['Bier', 'Wasser'] },
    { name: 'Auftragspauschale', kind: 'pauschal', items: [] }] }));
}

// Alle Zeitstempel, die der Server mit der echten Uhr setzt, auf feste Werte rund um FIXED_NOW (stabile Bilder).
function normalizeTimes(db, ids) {
  const u = db.prepare('UPDATE users SET created_at = ?, last_login_at = ? WHERE username = ?');
  u.run('2025-02-01 09:00:00', '2026-12-07 08:55:00', 'admin');
  u.run('2025-04-14 10:00:00', '2026-12-06 18:20:00', 'lena');
  u.run('2025-06-02 10:00:00', '2026-09-21 21:40:00', 'jonas');   // länger nicht angemeldet
  u.run('2026-11-30 10:00:00', '2026-12-01 17:05:00', 'mira');
  u.run('2026-12-04 15:30:00', null, 'sam');
  const docTimes = ['2026-12-05 09:10:00', '2026-11-14 11:00:00', '2026-12-01 08:30:00', '2026-10-02 10:00:00', '2026-11-27 16:45:00', '2026-09-15 12:00:00', '2026-08-01 09:00:00', '2026-12-06 19:00:00'];
  Object.values(ids.docs).forEach((id, i) => db.prepare('UPDATE documents SET uploaded_at = ? WHERE id = ?').run(docTimes[i % docTimes.length], id));
  ['2026-12-02 17:00:00', '2026-12-04 10:15:00', '2026-12-01 08:35:00'].forEach((t, i) => db.prepare('UPDATE announcements SET created_at = ? WHERE id = ?').run(t, ids.announcements[i]));
  db.prepare("UPDATE access_codes SET created_at = '2026-10-01 09:00:00', updated_at = '2026-11-20 09:00:00'").run();
  db.prepare("UPDATE overtime_balances SET updated_at = '2026-12-06 20:00:00'").run();
  const hist = db.prepare('SELECT id FROM overtime_history ORDER BY id').all();
  hist.forEach((h, i) => db.prepare('UPDATE overtime_history SET created_at = ? WHERE id = ?').run(`2026-${i < 2 ? '10' : '11'}-${String(5 + i * 4).padStart(2, '0')} 20:00:00`, h.id));
  db.prepare("UPDATE invites SET created_at = '2026-12-04 15:30:00'").run();
  db.prepare("UPDATE catering_orders SET created_at = '2026-12-01 09:00:00', updated_at = '2026-12-05 14:20:00'").run();
  db.prepare("UPDATE catering_orders SET snapshot = json_set(snapshot, '$.finalizedAt', '2026-07-15T08:30:00.000Z') WHERE snapshot IS NOT NULL").run();
}

// ------------------------------------------------------------------------------------------------ Kartengenerator (Rentman erfunden)

const KARTEN_PROJEKTE = [
  { id: 9101, nummer: '2026-140', name: 'Weihnachtsfeier Eventhaus Nordlicht', datum: '2026-12-12' },
  { id: 9102, nummer: '2026-146', name: 'Stadtwerke Demohausen Jahresabschluss', datum: '2026-12-12' },
  { id: 9103, nummer: '2026-149', name: 'Silvester Brauhaus Phantasia', datum: '2026-12-31' },
  { id: 9104, nummer: '2026-151', name: 'Geburtstag Familie Beispiel', datum: '2026-12-19' },
];
const g = (name, zutaten, alkoholfrei = false, quelle = 'stamm') => ({ key: name.toLowerCase(), name, zutaten, alkoholfrei, quelle, aktiv: true });
const s = (name, beschreibung, allergene, ernaehrung = '') => ({ key: name.toLowerCase(), name, beschreibung, allergene, ernaehrung, quelle: 'stamm', aktiv: true });
const KARTEN_ENTWURF = {
  projekt: KARTEN_PROJEKTE[0], arten: [],
  entwuerfe: [
    { karte: 'getraenke', gruppe: 'Cocktailbar', titel: 'Cocktailbar', label: 'COCKTAILS', label2: 'MOCKTAILS', datei: 'COCKTAILS_Weihnachtsfeier_Eventhaus_Nordlicht.pdf', warnungen: [],
      items: [g('Isar Mule', 'Wodka, Limette, Ginger Beer, Gurke'), g('Bratapfel Spritz', 'Apfel, Zimt, Sekt'), g('Mojito', 'Rum, Limette, Minze, Soda'),
        g('Gin Tonic', 'Gin, Tonic, Rosmarin'), g('Winter Sour', 'Whiskey, Zitrone, Ahornsirup', false, 'rentman'),
        g('Alpen Tonic', 'Holunder, Tonic, Rosmarin', true), g('Virgin Mule', 'Limette, Ginger Beer, Gurke', true)] },
    { karte: 'essen', gruppe: 'Catering', titel: 'Catering', label: 'ESSEN', datei: 'ESSEN_Weihnachtsfeier_Eventhaus_Nordlicht.pdf',
      warnungen: ['Allergene und Ernaehrungsangaben stammen aus der Stammliste, nicht aus Rentman - bitte vor dem Druck pruefen.'],
      abschnitte: [
        { titel: 'SALATE', items: [s('Couscous-Salat', 'mit Minze und Cherrytomate', ['A'], 'VG'), s('Linsensalat Orient', 'mit Petersilie und Zitrone', [], 'VG'), s('Tomate Mozzarella', 'mit Basilikum', ['G'], 'V')] },
        { titel: 'BROTZEIT', items: [s('Obatzda-Brot', 'auf Bauernbrot mit Radieschen', ['A', 'G'], 'V'), s('Kräuterfrischkäse-Brot', 'mit Kresse', ['A', 'G'], 'V')] },
        { titel: 'DESSERT', items: [s('Mousse au Chocolat', 'im Glas', ['C', 'G'], 'V')] },
      ] },
  ],
};

async function mockKarten(page) {
  const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/karten/api/stand', (r) => json(r, { stand: Date.parse(FIXED_NOW) / 1000 - 1260, laedt: false, anzahl: 214, fehler: null }));
  await page.route('**/karten/api/anstehende', (r) => json(r, { projekte: KARTEN_PROJEKTE }));
  await page.route('**/karten/api/suche*', (r) => json(r, { projekte: KARTEN_PROJEKTE.slice(0, 1), andere: [] }));
  await page.route('**/karten/api/entwurf', (r) => json(r, KARTEN_ENTWURF));
}

// ------------------------------------------------------------------------------------------------ Seiten

const waitText = (page, sel) => page.locator(sel).first().waitFor();

function portalPages(base, ids) {
  const adminTab = (tab, ready) => ({ url: `${base}/admin.html`, ready: async (p) => { await waitText(p, '#programList .prog-card'); },
    act: async (p) => { if (tab !== 'home') await p.locator(`#nav-${tab}`).click(); if (ready) await waitText(p, ready); } });
  return {
    // Ohne Anmeldung
    anonym: [
      { name: 'login', url: `${base}/login.html`, ready: (p) => waitText(p, 'form, input[type=password]') },
      { name: 'einladung', url: `${base}/passwort.html#${ids.invite}`, ready: (p) => p.waitForFunction(() => /Sam/i.test(document.body.innerText)) },
    ],
    // Als Admin: Startseite, Verwalten, Dokumente
    admin: [
      { name: 'admin-start', ...adminTab('home', '#attentionList .att-item, #attentionList a, #attentionList button') },
      { name: 'admin-darstellung-menue', ...adminTab('home'), act2: async (p) => { await p.locator('#themeMenuBtn').click(); await waitText(p, '#themePanel:not(.hidden)'); } },
      { name: 'admin-dokumente', ...adminTab('documents', '#docTree .folder-node'),
        act2: async (p) => { await p.locator('#docTree .folder-top', { hasText: 'Rezepte' }).first().click(); await p.waitForTimeout(200); } },
      { name: 'admin-mitarbeiter', ...adminTab('employees', '#employeeList .employee-row') },
      { name: 'admin-mitarbeiter-bearbeiten', ...adminTab('employees', '#employeeList .employee-row'),
        act2: async (p) => { await p.getByRole('button', { name: 'Bearbeiten: Lena Beispiel' }).click(); await waitText(p, '#editEmpModal:not(.hidden)'); } },
      { name: 'admin-ankuendigungen', ...adminTab('announcements', '#announcementAdminList > *') },
      { name: 'admin-codes', ...adminTab('codes', '#accessCodeAdminList > *') },
      { name: 'dokument-pdf', url: `${base}/view.html?id=${ids.docs.hygiene}&name=${encodeURIComponent('Hygieneplan Bar.pdf')}`, ready: (p) => waitText(p, 'canvas.pdf-page-canvas') },
      { name: 'dokument-bild', url: `${base}/view.html?id=${ids.docs.lager}&name=${encodeURIComponent('Lageplan Lager.png')}`, ready: (p) => p.waitForFunction(() => { const i = document.querySelector('.view-media img'); return i && i.complete && i.naturalWidth > 0; }) },
    ],
    // Als Admin: Programme
    adminProgramme: [
      { name: 'catering-bestellungen', url: `${base}/catering/#/start`, ready: (p) => waitText(p, '#list .row') },
      { name: 'catering-bestellung', url: `${base}/catering/#/bestellung/${ids.orders[0]}`, ready: (p) => waitText(p, '#backlink') },
      { name: 'catering-bestellung-abgeschlossen', url: `${base}/catering/#/bestellung/${ids.orders[1]}`, ready: (p) => waitText(p, '#backlink') },
      { name: 'catering-speisen', url: `${base}/catering/#/speisen`, ready: (p) => p.waitForFunction(() => /Couscous/i.test(document.getElementById('view').innerText)) },
      { name: 'catering-lieferanten', url: `${base}/catering/#/lieferanten`, ready: (p) => p.waitForFunction(() => /Alpenblick/i.test(document.getElementById('view').innerText)) },
      { name: 'anfragen-offen', url: `${base}/anfragen/`, ready: (p) => p.waitForFunction(() => /Tech Campus/i.test(document.getElementById('view').innerText)) },
      { name: 'anfragen-erledigt', url: `${base}/anfragen/#erledigt`, ready: (p) => p.waitForFunction(() => /Stadtwerke/i.test(document.getElementById('view').innerText)) },
      { name: 'anfragen-detail', url: `${base}/anfragen/#1`, ready: (p) => p.waitForFunction(() => /jana\.probe/i.test(document.getElementById('view').innerText)) },
      { name: 'anfragen-von-hand', url: `${base}/anfragen/#von-hand`, ready: (p) => waitText(p, '#view input, #view textarea') },
      { name: 'karten-start', url: `${base}/karten/`, karten: true, ready: (p) => waitText(p, '#bald .chip') },
      { name: 'karten-entwurf', url: `${base}/karten/`, karten: true, ready: (p) => waitText(p, '#bald .chip'),
        act: async (p) => { await p.locator('#bald .chip').first().click(); await karteFertig(p); } },
      { name: 'karten-bearbeiten', url: `${base}/karten/`, karten: true, ready: (p) => waitText(p, '#bald .chip'),
        act: async (p) => {
          await p.locator('#bald .chip').first().click(); await karteFertig(p);
          await p.locator('[data-a="bearbeiten"]').first().click(); await karteFertig(p);
        } },
    ],
    mitarbeiter: [

      { name: 'a-ankuendigungen', el: '#announcementsSection', url: `${base}/employee.html`, ready: (p) => p.waitForFunction(() => /Hygieneregeln/i.test(document.body.innerText)) },
      { name: 'a-pflicht', el: '#mustSection', url: `${base}/employee.html`, ready: (p) => p.waitForFunction(() => /Hygieneregeln/i.test(document.body.innerText)) },
      { name: 'a-kopf', el: 'header', url: `${base}/employee.html`, ready: (p) => p.waitForFunction(() => /Hygieneregeln/i.test(document.body.innerText)) },
      { name: 'a-viewport', viewportOnly: true, url: `${base}/employee.html`, ready: (p) => p.waitForFunction(() => /Hygieneregeln/i.test(document.body.innerText)) },
      { name: 'a-suche', url: `${base}/employee.html`, ready: (p) => p.waitForFunction(() => /Hygieneregeln/i.test(document.body.innerText)),
        act: async (p) => { await p.fill('#searchInput', 'Bar'); await p.waitForTimeout(1200); }, viewportOnly: true },
      { name: 'a-codes', el: '#codesSection', url: `${base}/employee.html`, ready: (p) => waitText(p, '#codesToggle'),
        act: async (p) => { await p.evaluate(() => window.toggleCodes && window.toggleCodes()); await p.waitForTimeout(300); } },
      { name: 'a-programme', el: '#programsSection', url: `${base}/employee.html`, ready: (p) => waitText(p, '#programTiles > *') },
      { name: 'a-unterlagen', viewportOnly: true, url: `${base}/unterlagen.html`, ready: (p) => waitText(p, '#meHints') },
      { name: 'a-unterlagen-hochladen', el: '.mu-upload', url: `${base}/unterlagen.html`, ready: (p) => waitText(p, '#meHints'),
        act: async (p) => { await p.selectOption('#docKind', 'hygiene'); await p.fill('#docDate', '2026-12-05'); await p.evaluate(() => document.activeElement.blur()); } },
      { name: 'a-unterlagen-angaben', union: ['#secContact'], url: `${base}/unterlagen.html`, ready: (p) => waitText(p, '#meHints'),
        act: async (p) => { await p.click('#contactEdit'); await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(800); } },
      { name: 'a-kacheln', el: '#quickTiles', url: `${base}/employee.html`, ready: (p) => waitText(p, '#overtimeTile:not(.hidden)') },
      { name: 'a-neu', el: '#newSection', url: `${base}/employee.html`, ready: (p) => waitText(p, '#newList > *') },
      { name: 'a-darstellung', viewportOnly: true, url: `${base}/employee.html`, ready: (p) => waitText(p, '#themeMenuBtn'),
        act: async (p) => { await p.locator('#themeMenuBtn').click(); await waitText(p, '#themePanel:not(.hidden)'); } },
      { name: 'a-glocke', viewportOnly: true, url: `${base}/employee.html`, ready: (p) => waitText(p, '#pushMenuBtn'),
        act: async (p) => { await p.locator('#pushMenuBtn').click(); await p.waitForTimeout(400); } },
      { name: 'a-push-hinweis', el: '#pushHint', url: `${base}/employee.html`, ready: (p) => waitText(p, '#pushMenuBtn'),
        act: async (p) => { await p.evaluate(() => showPushHint('off')); await waitText(p, '#pushHint:not(.hidden)'); } },
      { name: 'a-events-offen', el: '#eaOpenSection', url: `${base}/employee.html`, ready: (p) => waitText(p, '#eaOpenList .ea-open') },
      { name: 'a-events-woche', el: '#eaWeekSection', url: `${base}/employee.html`, ready: (p) => waitText(p, '#eaWeekList details.week-row'),
        act: async (p) => { await p.evaluate(() => { for (const h of document.querySelectorAll('header')) h.style.position = 'static'; }); await p.locator('#eaWeekList details.week-row summary', { hasText: 'Weihnachtsfeier' }).click(); await p.waitForTimeout(200); } },
      { name: 'a-abschluss', el: 'section[aria-labelledby="s1"]', url: `${base}/eventabschluss.html?id=p1`, ready: (p) => waitText(p, '#n-g-cocktails-und-longdrinks'),
        act: async (p) => { await p.evaluate(() => { for (const h of document.querySelectorAll('header')) h.style.position = 'static'; }); await p.fill('#n-g-cocktails-und-longdrinks', '160'); await p.fill('#n-g-smoothies', '40'); await p.fill('#n-f-bier', '24'); await p.fill('#n-f-spezi', '18'); for (const k of ['#n-f-radler', '#n-f-wasser', '#n-f-weisswein', '#n-f-prosecco']) await p.fill(k, '0'); await p.fill('#ol-0', 'Club Mate'); await p.fill('#oq-0', '6 Flaschen'); await p.evaluate(() => document.activeElement.blur()); } },
      { name: 'a-abschluss-zeit', el: 'section[aria-labelledby="s2"]', url: `${base}/eventabschluss.html?id=p1`, ready: (p) => waitText(p, '#timeList .ea-time'),
        act: async (p) => { await p.fill('#ta-0', '16:30'); await p.fill('#tl-0', '01:00'); await p.fill('#ta-1', '16:30'); await p.evaluate(() => document.activeElement.blur()); } },
      { name: 'a-abschluss-besonders', el: 'section[aria-labelledby="s3"]', url: `${base}/eventabschluss.html?id=p1`, ready: (p) => waitText(p, '#submitBtn'),
        act: async (p) => { await p.getByLabel('Ja').check(); await p.getByLabel('Verlängerte Barzeit').check(); await p.fill('#issueText', 'Barzeit um 1 Stunde verlängert, mit dem Kunden abgesprochen.'); } },
      { name: 'a-abschluss-senden', viewportOnly: true, url: `${base}/eventabschluss.html?id=p1`, ready: (p) => waitText(p, '#submitBtn'),
        act: async (p) => { for (const el of await p.locator('[data-count]').all()) await el.fill('0'); for (const i of [0, 1]) { await p.fill(`#ta-${i}`, '16:30'); await p.fill(`#tl-${i}`, '00:30'); } await p.getByLabel('Nein').check(); await p.locator('#submitBtn').click(); await waitText(p, '#confirmModal:not(.hidden)'); } },
      { name: 'a-scan', url: `${base}/buchhaltung/scan`, ready: (p) => waitText(p, '#uploads li') },
      { name: 'a-scan-bezahlt', viewportOnly: true, url: `${base}/buchhaltung/scan`, ready: (p) => waitText(p, '#uploads li'),
        act: async (p) => { await p.evaluate(() => document.getElementById('paid-dialog').showModal()); await p.fill('#paid-note', 'Eis für die Hochzeit am Samstag'); await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(300); } },
      { name: 'a-scan-vorschau', viewportOnly: true, url: `${base}/buchhaltung/scan`, ready: (p) => waitText(p, '#uploads li'),
        act: async (p) => { const fc = p.waitForEvent('filechooser'); await p.locator('#scan-start').click(); await (await fc).setFiles(path.join(__dirname, 'beleg-foto.jpg')); await p.waitForTimeout(5000); } },
      { name: 'a-ueberstunden', union: ['#quickTiles', '#overtimePanel'], url: `${base}/employee.html`, ready: (p) => waitText(p, '#overtimeTile:not(.hidden)'),
        act: async (p) => { await p.evaluate(() => window.toggleOvertime()); await waitText(p, '#overtimePanel:not(.hidden)'); } },
      { name: 'a-uploads', el: '#uploads', url: `${base}/buchhaltung/scan`, ready: (p) => waitText(p, '#uploads li') },
      { name: 'mitarbeiter-start', url: `${base}/employee.html`, ready: (p) => p.waitForFunction(() => /Hygieneregeln/i.test(document.body.innerText)) },
      { name: 'mitarbeiter-ueberstunden', url: `${base}/employee.html`, ready: (p) => waitText(p, '#overtimeTile:not(.hidden)'),
        act: async (p) => { await p.evaluate(() => window.toggleOvertime()); await waitText(p, '#overtimePanel:not(.hidden)'); } },
      { name: 'mitarbeiter-ordner', url: `${base}/employee.html`, ready: (p) => p.waitForFunction(() => /Hygieneregeln/i.test(document.body.innerText)),
        act: async (p) => { await p.evaluate((id) => window.openFolder(id), ids.folderRezepte); await p.waitForFunction(() => /Signature Drinks/i.test(document.body.innerText)); } },
    ],
    pflichtwechsel: [
      { name: 'neues-passwort', url: `${base}/neues-passwort.html`, ready: (p) => waitText(p, 'input[type=password]') },
    ],
  };
}

// Kartengenerator: wartet, bis alle Vorschaubilder geladen sind.
async function karteFertig(p) {
  await p.locator('#ergebnis section.karte').first().waitFor();
  await p.waitForFunction(() => {
    const imgs = [...document.querySelectorAll('#ergebnis img[id^="img"]')];
    return imgs.length > 0 && imgs.every((i) => i.complete && i.naturalWidth > 0);
  }, null, { timeout: 30000 });
}

// ------------------------------------------------------------------------------------------------ Ablauf

async function main() {
  const target = process.argv[2];
  if (!target) { console.error('Aufruf: node design-review/screenshots.js <zielordner>'); process.exit(2); }
  const outDir = path.resolve(target);
  const bhOut = process.env.BUCHHALTUNG_ZIEL || path.join(BUCHHALTUNG_DIR, 'design-review', path.basename(outDir));
  const started = Date.now();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-design-review-'));
  const bhToken = crypto.randomBytes(24).toString('hex');
  const files = [];
  const skipped = [];
  let browser; let bh; let server; let db;
  const cleanup = async () => {
    if (server) await new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); });
    if (bh) await bh.close();
    if (browser) await browser.close().catch(() => {});
    try { if (db) db.close(); } catch { /* schon zu */ }
    fs.rmSync(tmp, { recursive: true, force: true });
  };
  try {
    browser = await chromium.launch({ args: ['--lang=de-DE'], env: { ...process.env, LANG: 'de_DE.UTF-8', LANGUAGE: 'de' } });

    // Buchhaltung (Nachbar-Repository) mit Demodaten
    const bhDemo = path.join(BUCHHALTUNG_DIR, 'design-review', 'demo.js');
    if (fs.existsSync(bhDemo)) {
      const { startBuchhaltungDemo } = require(bhDemo);
      bh = await startBuchhaltungDemo({ browser, token: bhToken, mount: 'root' });
      process.env.BUCHHALTUNG_URL = bh.url;
      process.env.BUCHHALTUNG_TOKEN = bhToken;
      log(`Buchhaltung läuft auf ${bh.url}`);
    } else {
      log(`Buchhaltung nicht gefunden (${bhDemo}): Buchhaltungsseiten werden übersprungen.`);
    }

    // Kartengenerator als Kindprozess des Portals (KARTEN_LOKAL=1)
    let karten = false;
    if (fs.existsSync(KARTEN_PYTHON)) {
      Object.assign(process.env, { KARTEN_LOKAL: '1', PYTHON: KARTEN_PYTHON, KARTEN_PORT: String(await freePort()),
        KARTEN_TOKEN: crypto.randomBytes(24).toString('hex'), KARTEN_DATEN: path.join(tmp, 'karten') });
      karten = true;
    } else {
      log(`Python für den Kartengenerator fehlt (${KARTEN_PYTHON}): Kartengenerator wird übersprungen.`);
    }
    delete process.env.RENTMAN_API;
    Object.assign(process.env, { PORTAL_DATA_DIR: tmp, SESSION_SECRET: crypto.randomBytes(32).toString('hex') });

    const portal = require(path.join(REPO, 'server'));
    db = portal.db;
    const bcrypt = require(path.join(REPO, 'node_modules', 'bcryptjs'));
    server = await new Promise((r) => { const s = portal.app.listen(0, '127.0.0.1', () => r(s)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    log(`Portal läuft auf ${base}`);

    if (karten) {
      const ok = await waitForKarten(Number(process.env.KARTEN_PORT), process.env.KARTEN_TOKEN);
      if (!ok) { karten = false; log('Kartengenerator antwortet nicht: wird übersprungen.'); }
    }

    const ids = await seedPortal({ base, db, browser, bcrypt });
    seedEvents(portal.app, db);
    ids.folderRezepte = db.prepare("SELECT id FROM document_folders WHERE name = 'Rezepte'").get().id;
    log('Demodaten angelegt.');

    const pages = portalPages(base, ids);
    const loginIn = async (context, username, pw) => {
      const r = await context.request.post(`${base}/api/login`, { data: { username, password: pw }, headers: { origin: base } });
      if (!r.ok()) throw new Error(`Anmeldung ${username} fehlgeschlagen (${r.status()})`);
      normalizeTimes(db, ids);
    };
    const run = async (context, list, size, theme, dir = outDir, app = 'portal') => {
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      page.on('pageerror', (e) => log(`  Fehler im Browser (${app}): ${e.message.split('\n')[0]}`));
      // DR_SEITEN=login|admin-start fotografiert nur passende Seiten (Muster auf <app>-<seite>).
      const seiten = process.env.DR_SEITEN ? new RegExp(process.env.DR_SEITEN) : null;
      for (const p of list) {
        if (seiten && !seiten.test(`${app}-${p.name}`)) continue;
        if (p.karten && !karten) { skipped.push(`${p.name} (kein Kartengenerator)`); continue; }
        try {
          if (p.karten) await mockKarten(page);
          await page.goto(p.url);
          await p.ready(page);
          await page.evaluate(() => { const b = document.getElementById('pushMenuBtn'); if (b && !b.innerHTML && window.renderPushState) { document.getElementById('pushMenu').classList.remove('hidden'); window.renderPushState(true); } }).catch(() => {});
          if (p.act) await p.act(page);
          if (p.act2) await p.act2(page);
          if (p.union) { await settle(page); const f = fileName(app, p.name, size, theme); const boxes = []; for (const sel of p.union) boxes.push(await page.locator(sel).first().boundingBox()); const sy = await page.evaluate(() => window.scrollY); const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y)) + sy; const r = Math.max(...boxes.map((b) => b.x + b.width)), btm = Math.max(...boxes.map((b) => b.y + b.height)) + sy; await page.screenshot({ path: path.join(dir, f), fullPage: true, clip: { x, y, width: r - x, height: btm - y } }); files.push(f); } else if (p.el) { await settle(page); const f = fileName(app, p.name, size, theme); fs.mkdirSync(dir,{recursive:true}); await page.locator(p.el).first().screenshot({ path: path.join(dir, f), animations: 'disabled' }); files.push(f); } else if (p.viewportOnly) { await settle(page); const f = fileName(app, p.name, size, theme); fs.mkdirSync(dir,{recursive:true}); await page.screenshot({ path: path.join(dir, f), animations: 'disabled' }); files.push(f); } else files.push(await shoot(page, dir, fileName(app, p.name, size, theme)));
        } catch (err) {
          skipped.push(`${app}-${p.name}-${size}-${theme}: ${err.message.split('\n')[0]}`);
          if (process.env.DR_DEBUG) log(await page.evaluate(() => document.body.innerText).catch(() => '?'));
          log(`  übersprungen: ${app}-${p.name} ${size} ${theme}: ${err.message.split('\n')[0]}`);
        }
        if (p.karten) await page.unrouteAll({ behavior: 'ignoreErrors' });
      }
      await page.close();
    };

    // DR_NUR=desktop:dunkel beschränkt einen Probelauf auf eine Größe und Darstellung.
    const nur = (process.env.DR_NUR || '').split(':');
    for (const size of Object.keys(VIEWPORTS).filter((v) => !nur[0] || v === nur[0])) {
      for (const theme of Object.keys(THEMES).filter((t) => !nur[1] || t === nur[1])) {
        log(`${size}, ${theme} ...`);
        // Die Darstellung steht auch im Konto (theme-menu.js übernimmt sie nach /api/me ins Cookie).
        db.prepare('UPDATE users SET theme = ?').run(THEMES[theme]);
        const ctx = () => newContext(browser, { size, theme, baseUrl: base, fixedNow: FIXED_NOW });

        const anon = await ctx();
        await run(anon, pages.anonym, size, theme);
        await anon.close();

        const admin = await ctx();
        await loginIn(admin, 'admin', ADMIN_PW);
        await run(admin, pages.admin, size, theme);
        await run(admin, pages.adminProgramme, size, theme);
        if (bh) {
          const { buchhaltungPages } = require(path.join(BUCHHALTUNG_DIR, 'design-review', 'demo.js'));
          await run(admin, buchhaltungPages(`${base}/buchhaltung`), size, theme, bhOut, 'buchhaltung');
        }
        await admin.close();

        const lena = await ctx();
        await loginIn(lena, 'lena', EMP_PW);
        await run(lena, pages.mitarbeiter, size, theme);
        await lena.close();

        const mira = await ctx();
        await loginIn(mira, 'mira', EMP_PW);
        await run(mira, pages.pflichtwechsel, size, theme);
        await mira.close();
      }
    }
  } finally {
    await cleanup();
  }
  const portalCount = files.filter((f) => f.startsWith('portal-')).length;
  log(`${portalCount} Bilder in ${outDir}`);
  log(`${files.length - portalCount} Bilder der Buchhaltung in ${bhOut}`);
  if (skipped.length) log(`Übersprungen:\n  ${skipped.join('\n  ')}`);
  log(`Dauer: ${Math.round((Date.now() - started) / 1000)} s`);
}

function waitForKarten(port, token) {
  const once = () => new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/einstellungen', headers: { 'x-karten-token': token }, timeout: 2000 },
      (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
  return (async () => {
    for (let i = 0; i < 40; i++) { if (await once()) return true; await sleep(500); }
    return false;
  })();
}

main().then(() => process.exit(0)).catch((err) => { console.error(err); process.exit(1); });

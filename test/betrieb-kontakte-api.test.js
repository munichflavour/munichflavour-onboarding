'use strict';
// Rentman-Ablösung, Phase 1: Kunden und Orte ansehen, Testkunde, Mögliche Doppelte. Nur erfundene Daten.
process.env.PORTAL_ENTWICKLER = 'entwickler';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');
const { createFakeRentman, lagerDaten, kontakteDaten } = require('./betrieb-fake-rentman');
const { runImport } = require('../modules/betrieb/import/run');
const { lager } = require('../modules/betrieb/import/lager');
const { kontakte } = require('../modules/betrieb/import/kontakte');

let P, dev, buero, max, anon;
const kid = (rentmanId) => P.db.prepare('SELECT id FROM bt_kontakte WHERE rentman_id = ?').get(rentmanId).id;
const liste = async (q) => (await dev.call('GET', `/api/betrieb/kontakte?${q}`)).json;
const ZAHLUNG = ['ustId', 'leitwegId', 'zahlungszielTage', 'rechnungsanschrift'];

test.before(async () => {
  P = await startPortal();
  P.addUser('entwickler', 'passwort-dev-1', 'admin', 'Entwickler Konto');
  P.addUser('buero', 'passwort-buero-1', 'admin', 'Buero Konto');
  P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  dev = P.client(); assert.equal((await dev.login('entwickler', 'passwort-dev-1')).status, 200);
  buero = P.client(); assert.equal((await buero.login('buero', 'passwort-buero-1')).status, 200);
  max = P.client(); assert.equal((await max.login('max', 'passwort-max-1')).status, 200);
  anon = P.client();
  const fake = createFakeRentman({ ...lagerDaten(), ...kontakteDaten() });
  const r = await runImport({ db: P.db, get: fake.get, teile: [lager, kontakte], pause: 0, jetzt: () => new Date('2026-12-13T12:00:00Z') });
  assert.equal(r.ergebnis, 'ok', r.fehler);
});
test.after(() => P.close());

async function assertInvisible(client, method, path, body) {
  const f = '/api/gibt-es-nicht-xyz';
  const ref = await client.call(method, f, body);
  const r = await client.call(method, path, body);
  assert.equal(r.status, 404, `${method} ${path}`);
  assert.equal(r.text, ref.text.split(f).join(path.split('?')[0]), `${method} ${path} verrät sich`);
}

test('Kunden und Orte sind für alle anderen unsichtbar', async () => {
  const id = kid(200);
  for (const c of [anon, max, buero]) {
    await assertInvisible(c, 'GET', '/api/betrieb/kontakte?liste=kunden');
    await assertInvisible(c, 'GET', `/api/betrieb/kontakte/${id}`);
    await assertInvisible(c, 'GET', '/api/betrieb/doppelte');
    await assertInvisible(c, 'POST', '/api/betrieb/kontakte', { name: 'X', art: 'firma', istKunde: true });
    await assertInvisible(c, 'PUT', `/api/betrieb/kontakte/${id}`, { name: 'X' });
    await assertInvisible(c, 'DELETE', `/api/betrieb/kontakte/${id}`);
  }
});

test('Liste ist Pflicht', async () => {
  const r = await dev.call('GET', '/api/betrieb/kontakte');
  assert.equal(r.status, 400);
});

test('Hotel steht in beiden Listen', async () => {
  const kunden = await liste('liste=kunden');
  assert.deepEqual(kunden.kontakte.map(k => k.name),
    ['Alte Firma KG', 'Beispiel GmbH', 'Clara Zukunft', 'Dora Storno', 'Emil Datum', 'Erika Müller', 'Hotel Seeblick', 'Interessent AG']);
  assert.equal(kunden.gesamt, 8);
  const orte = await liste('liste=orte');
  assert.deepEqual(orte.kontakte.map(k => k.name), ['Frieda Ort', 'Gartenhalle', 'Hotel Seeblick']);
  const bsp = kunden.kontakte.find(k => k.name === 'Beispiel GmbH');
  assert.deepEqual(bsp, { id: kid(200), name: 'Beispiel GmbH', art: 'firma', plz: '80331', ort: 'München', personen: 1, herkunft: 'rentman', test: false, verschwunden: false });
  const hotel = (await dev.call('GET', `/api/betrieb/kontakte/${kid(201)}`)).json;
  assert.equal(hotel.istKunde, true);
  assert.equal(hotel.istOrt, true);
});

test('Ort ohne Zahlungsfelder', async () => {
  const orte = await liste('liste=orte');
  for (const k of orte.kontakte) for (const f of ZAHLUNG) assert.ok(!(f in k), f);
  const halle = (await dev.call('GET', `/api/betrieb/kontakte/${kid(205)}`)).json;
  assert.equal(halle.istOrt, true);
  assert.equal(halle.istKunde, false);
  for (const f of ZAHLUNG) assert.ok(!(f in halle), f);
  const bsp = (await dev.call('GET', `/api/betrieb/kontakte/${kid(200)}`)).json;
  assert.equal(bsp.ustId, 'DE 123 456 789');
});

test('Details mit Ansprechpartnern und Ordner', async () => {
  const bsp = (await dev.call('GET', `/api/betrieb/kontakte/${kid(200)}`)).json;
  assert.equal(bsp.name, 'Beispiel GmbH');
  assert.equal(bsp.ordner, 'Kunden');
  assert.deepEqual(bsp.anschrift, { strasse: 'Hauptstraße', hausnummer: '1', plz: '80331', ort: 'München', land: 'de' });
  assert.deepEqual(bsp.ansprechpartner.map(p => [p.vorname, p.nachname, p.funktion, p.email, p.telefon]), [['Anna', 'Probe', 'Assistenz', 'anna@beispiel-gmbh.example', '089 1']]);
  assert.equal(bsp.rentmanUrl, null);
  process.env.RENTMAN_WEB_URL = 'https://firma.rentman.example/';
  try {
    const again = (await dev.call('GET', `/api/betrieb/kontakte/${kid(200)}`)).json;
    assert.equal(again.rentmanUrl, 'https://firma.rentman.example/#/contacts/200');
  } finally { delete process.env.RENTMAN_WEB_URL; }
  assert.equal((await dev.call('GET', '/api/betrieb/kontakte/999999')).status, 404);
});

test('Rechnungsanschrift nur, wenn abweichend', async () => {
  const bsp = (await dev.call('GET', `/api/betrieb/kontakte/${kid(200)}`)).json;
  assert.deepEqual(bsp.rechnungsanschrift, { strasse: 'Postfach', hausnummer: '12', plz: '80332', ort: 'München', land: 'de' });
  const hotel = (await dev.call('GET', `/api/betrieb/kontakte/${kid(201)}`)).json;
  assert.equal(hotel.rechnungsanschrift, null);
  P.db.prepare("UPDATE bt_kontakte SET re_strasse = strasse, re_hausnummer = hausnummer, re_plz = plz, re_ort = ort, re_land = land WHERE rentman_id = 201").run();
  const gleich = (await dev.call('GET', `/api/betrieb/kontakte/${kid(201)}`)).json;
  assert.equal(gleich.rechnungsanschrift, null);
});

test('Suche findet Müller als müller, MÜLLER und muller', async () => {
  for (const q of ['müller', 'MÜLLER', 'muller', 'Erika Müller', '80469', 'erika.mueller@example.org']) {
    const r = await liste(`liste=kunden&q=${encodeURIComponent(q)}`);
    assert.ok(r.kontakte.some(k => k.name === 'Erika Müller'), q);
  }
  const r = await liste(`liste=kunden&q=${encodeURIComponent('müller')}`);
  assert.deepEqual(r.kontakte.map(k => k.name), ['Erika Müller']);
  assert.equal((await liste(`liste=kunden&q=${encodeURIComponent('%')}`)).gesamt, 0);
});

test('Filter firma, privat und test', async () => {
  const firmen = await liste('liste=kunden&filter=firma');
  assert.ok(firmen.kontakte.every(k => k.art === 'firma'));
  assert.equal(firmen.gesamt, 4);
  const privat = await liste('liste=kunden&filter=privat');
  assert.equal(privat.gesamt, 4);
  const r = await dev.call('POST', '/api/betrieb/kontakte', { name: 'Testkunde Filter', art: 'privat', istKunde: true });
  assert.equal(r.status, 200);
  const nurTest = await liste('liste=kunden&filter=test');
  assert.deepEqual(nurTest.kontakte.map(k => [k.name, k.test, k.herkunft]), [['Testkunde Filter', true, 'app']]);
  await dev.call('DELETE', `/api/betrieb/kontakte/${r.json.id}`);
});

test('Testkunde anlegen, ändern, löschen', async () => {
  const ohne = await dev.call('POST', '/api/betrieb/kontakte', { name: 'Testkunde Muster', art: 'privat' });
  assert.equal(ohne.status, 400);
  assert.equal(ohne.json.error, 'Kunde, Ort oder beides auswählen.');
  assert.equal((await dev.call('POST', '/api/betrieb/kontakte', { name: '', art: 'privat', istKunde: true })).status, 400);
  assert.equal((await dev.call('POST', '/api/betrieb/kontakte', { name: 'X', art: 'verein', istKunde: true })).status, 400);
  assert.equal((await dev.call('POST', '/api/betrieb/kontakte', { name: 'X', art: 'privat', istKunde: true, email: 'keine-mail' })).status, 400);
  assert.equal((await dev.call('POST', '/api/betrieb/kontakte', { name: 'X', art: 'privat', istKunde: true, strasse: 'a'.repeat(201) })).status, 400);

  const r = await dev.call('POST', '/api/betrieb/kontakte', { name: 'Testkunde Muster', art: 'privat', istKunde: true, strasse: 'Probeweg', hausnummer: '1', plz: '80469', ort: 'München', email: 'test@example.org' });
  assert.equal(r.status, 200);
  const id = r.json.id;
  let k = (await dev.call('GET', `/api/betrieb/kontakte/${id}`)).json;
  assert.deepEqual([k.name, k.test, k.herkunft, k.istKunde, k.istOrt, k.anschrift.plz], ['Testkunde Muster', true, 'app', true, false, '80469']);
  assert.ok((await liste('liste=kunden&q=probe')).gesamt === 0);
  assert.ok((await liste('liste=kunden&q=muster')).kontakte.some(x => x.id === id));

  assert.equal((await dev.call('PUT', `/api/betrieb/kontakte/${id}`, { name: 'Testort Muster', art: 'firma', istOrt: true })).status, 200);
  k = (await dev.call('GET', `/api/betrieb/kontakte/${id}`)).json;
  assert.deepEqual([k.name, k.art, k.istKunde, k.istOrt], ['Testort Muster', 'firma', false, true]);
  assert.ok((await liste('liste=orte')).kontakte.some(x => x.id === id));

  assert.equal((await dev.call('DELETE', `/api/betrieb/kontakte/${id}`)).status, 200);
  assert.equal((await dev.call('GET', `/api/betrieb/kontakte/${id}`)).status, 404);
});

test('importierter Kunde ist schreibgeschützt', async () => {
  const id = kid(200);
  const put = await dev.call('PUT', `/api/betrieb/kontakte/${id}`, { name: 'Anders', art: 'firma', istKunde: true });
  assert.equal(put.status, 409);
  assert.equal(put.json.error, 'Importierte Daten sind schreibgeschützt.');
  assert.equal((await dev.call('DELETE', `/api/betrieb/kontakte/${id}`)).status, 409);
  assert.equal(P.db.prepare('SELECT name FROM bt_kontakte WHERE id = ?').get(id).name, 'Beispiel GmbH');
});

test('Mögliche Doppelte findet gleiche E-Mail mit anderer Großschreibung und gleiche USt-IdNr. mit Leerzeichen', async () => {
  const t = await dev.call('POST', '/api/betrieb/kontakte', { name: 'Beispiel GmbH.', art: 'firma', istKunde: true, email: 'erika.mueller@example.org' });
  try {
    const d = (await dev.call('GET', '/api/betrieb/doppelte')).json;
    const finde = grund => d.filter(g => g.grund === grund).map(g => g.kontakte.map(k => k.name).sort());
    assert.deepEqual(finde('E-Mail'), [['Erika Müller', 'Interessent AG']]);
    assert.deepEqual(finde('USt-IdNr.'), [['Alte Firma KG', 'Beispiel GmbH']]);
    // Testdaten zählen nicht mit
    assert.deepEqual(finde('Name'), []);
  } finally { await dev.call('DELETE', `/api/betrieb/kontakte/${t.json.id}`); }
  P.db.prepare("UPDATE bt_kontakte SET name = 'Beispiel  GmbH!' WHERE rentman_id = 209").run();
  try {
    const d = (await dev.call('GET', '/api/betrieb/doppelte')).json;
    assert.deepEqual(d.filter(g => g.grund === 'Name').map(g => g.kontakte.map(k => k.id).sort((a, b) => a - b)), [[kid(200), kid(209)].sort((a, b) => a - b)]);
  } finally { P.db.prepare("UPDATE bt_kontakte SET name = 'Alte Firma KG' WHERE rentman_id = 209").run(); }
});

test('Test-Ansprechpartner an Testkunde und an importiertem Kunden anlegen', async () => {
  const kunde = (await dev.call('POST', '/api/betrieb/kontakte', { name: 'Testkunde Ansprech', art: 'firma', istKunde: true })).json.id;
  const pfad = id => `/api/betrieb/kontakte/${id}/ansprechpartner`;
  const leer = await dev.call('POST', pfad(kunde), { vorname: ' ', nachname: '' });
  assert.equal(leer.status, 400);
  assert.equal(leer.json.error, 'Bitte Vor- oder Nachnamen angeben.');
  assert.equal((await dev.call('POST', pfad(kunde), { vorname: 'Lena', email: 'keine-mail' })).status, 400);
  assert.equal((await dev.call('POST', pfad(kunde), { vorname: 'Lena', funktion: 'a'.repeat(201) })).status, 400);
  const fehlt = await dev.call('POST', pfad(999999), { vorname: 'Lena' });
  assert.equal(fehlt.status, 404);
  assert.equal(fehlt.json.error, 'Kontakt nicht gefunden.');
  assert.equal((await dev.call('POST', '/api/betrieb/kontakte/abc/ansprechpartner', { vorname: 'Lena' })).status, 404);

  const r = await dev.call('POST', pfad(kunde), { vorname: 'Lena', nachname: 'Muster', funktion: 'Einkauf', email: 'lena@example.org', telefon: '089 2', handy: '0170 3' });
  assert.equal(r.status, 200);
  let k = (await dev.call('GET', `/api/betrieb/kontakte/${kunde}`)).json;
  assert.deepEqual(k.ansprechpartner.map(p => [p.id, p.vorname, p.nachname, p.funktion, p.email, p.telefon, p.handy, p.test]),
    [[r.json.id, 'Lena', 'Muster', 'Einkauf', 'lena@example.org', '089 2', '0170 3', true]]);

  // An einem importierten Kunden: als Testeintrag neben den Rentman-Personen, der nächste Import lässt ihn stehen.
  const rentmanVorher = P.db.prepare("SELECT COUNT(*) n FROM bt_ansprechpartner WHERE herkunft = 'rentman'").get().n;
  const tom = await dev.call('POST', pfad(kid(200)), { vorname: 'Tom', nachname: 'Probe' });
  assert.equal(tom.status, 200);
  k = (await dev.call('GET', `/api/betrieb/kontakte/${kid(200)}`)).json;
  assert.deepEqual(k.ansprechpartner.map(p => [p.vorname, p.test]), [['Anna', false], ['Tom', true]]);
  const fake = createFakeRentman({ ...lagerDaten(), ...kontakteDaten() });
  const lauf = await runImport({ db: P.db, get: fake.get, teile: [lager, kontakte], pause: 0, jetzt: () => new Date('2026-12-13T12:00:00Z') });
  assert.equal(lauf.ergebnis, 'ok', lauf.fehler);
  k = (await dev.call('GET', `/api/betrieb/kontakte/${kid(200)}`)).json;
  assert.deepEqual(k.ansprechpartner.map(p => [p.vorname, p.test]), [['Anna', false], ['Tom', true]]);
  assert.equal(P.db.prepare("SELECT COUNT(*) n FROM bt_ansprechpartner WHERE herkunft = 'rentman'").get().n, rentmanVorher);

  // Löschen des Testkunden nimmt seine Ansprechpartner mit
  assert.equal((await dev.call('DELETE', `/api/betrieb/kontakte/${kunde}`)).status, 200);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM bt_ansprechpartner WHERE id = ?').get(r.json.id).n, 0);
  P.db.prepare('DELETE FROM bt_ansprechpartner WHERE id = ?').run(tom.json.id);
});

test('Ansprechpartner anlegen ist für alle anderen unsichtbar', async () => {
  const pfad = `/api/betrieb/kontakte/${kid(200)}/ansprechpartner`;
  for (const c of [buero, max, anon]) await assertInvisible(c, 'POST', pfad, { vorname: 'Eve' });
  assert.equal(P.db.prepare("SELECT COUNT(*) n FROM bt_ansprechpartner WHERE vorname = 'Eve'").get().n, 0);
});

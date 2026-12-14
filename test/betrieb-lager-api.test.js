'use strict';
// Rentman-Ablösung, Phase 1: Lager ansehen, Art je Ordner oder Artikel einstellen, Testartikel. Nur erfundene Daten.
process.env.PORTAL_ENTWICKLER = 'entwickler';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');
const { createFakeRentman, lagerDaten } = require('./betrieb-fake-rentman');
const { runImport } = require('../modules/betrieb/import/run');
const { lager } = require('../modules/betrieb/import/lager');

let P, dev, buero, max, anon, fake;
const rid = (rentmanId) => P.db.prepare('SELECT id FROM bt_artikel WHERE rentman_id = ?').get(rentmanId).id;
const ordnerId = (rentmanId) => P.db.prepare('SELECT id FROM bt_ordner WHERE rentman_id = ?').get(rentmanId).id;
const importieren = () => runImport({ db: P.db, get: fake.get, teile: [lager], pause: 0 });

test.before(async () => {
  P = await startPortal();
  P.addUser('entwickler', 'passwort-dev-1', 'admin', 'Entwickler Konto');
  P.addUser('buero', 'passwort-buero-1', 'admin', 'Buero Konto');
  P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  dev = P.client(); assert.equal((await dev.login('entwickler', 'passwort-dev-1')).status, 200);
  buero = P.client(); assert.equal((await buero.login('buero', 'passwort-buero-1')).status, 200);
  max = P.client(); assert.equal((await max.login('max', 'passwort-max-1')).status, 200);
  anon = P.client();
  fake = createFakeRentman(lagerDaten());
  assert.equal((await importieren()).ergebnis, 'ok');
});
test.after(() => P.close());

async function assertInvisible(client, method, path, body) {
  const f = '/api/gibt-es-nicht-xyz';
  const ref = await client.call(method, f, body);
  const r = await client.call(method, path, body);
  assert.equal(r.status, 404, `${method} ${path}`);
  assert.equal(r.text, ref.text.split(f).join(path), `${method} ${path} verrät sich`);
}

test('Lager ist für alle anderen unsichtbar', async () => {
  const id = rid(101);
  for (const c of [anon, max, buero]) {
    await assertInvisible(c, 'GET', '/api/betrieb/lager/ordner');
    await assertInvisible(c, 'GET', '/api/betrieb/artikel');
    await assertInvisible(c, 'GET', `/api/betrieb/artikel/${id}`);
    await assertInvisible(c, 'GET', '/api/betrieb/art-pruefen');
    await assertInvisible(c, 'PUT', '/api/betrieb/art-regeln', { ziel: 'ordner', id: 1, art: 'leistung' });
    await assertInvisible(c, 'POST', '/api/betrieb/artikel', { name: 'X', art: 'verbrauch' });
    await assertInvisible(c, 'PUT', `/api/betrieb/artikel/${id}`, { name: 'X' });
    await assertInvisible(c, 'DELETE', `/api/betrieb/artikel/${id}`);
  }
});

test('Ordner und Artikelliste', async () => {
  const ordner = (await dev.call('GET', '/api/betrieb/lager/ordner')).json;
  assert.deepEqual(ordner.map(o => o.name).sort(), ['Bars', 'Getränke', 'Mobile Bars', 'Personal']);
  assert.equal(ordner.find(o => o.name === 'Mobile Bars').parentId, ordnerId(10));
  const liste = (await dev.call('GET', '/api/betrieb/artikel')).json;
  assert.equal(liste.gesamt, 5);
  assert.deepEqual(liste.artikel.map(a => a.name), ['Barkeeper', 'Barmodul Eiche', 'Cocktailbar 4 Stunden', 'Eiswürfel', 'Glühwein']);
  const bar = liste.artikel.find(a => a.name === 'Barmodul Eiche');
  assert.equal(bar.art, 'miete');
  assert.equal(bar.menge, 8);
  assert.equal(bar.herkunft, 'rentman');
  assert.equal((await dev.call('GET', `/api/betrieb/artikel?ordner=${ordnerId(12)}`)).json.artikel.length, 1);
});

test('Set zeigt seinen Inhalt', async () => {
  const set = (await dev.call('GET', `/api/betrieb/artikel/${rid(104)}`)).json;
  assert.equal(set.istSet, true);
  assert.deepEqual(set.inhalt.map(i => [i.name, i.menge]), [['Barmodul Eiche', 1], ['Barkeeper', 4]]);
  assert.equal(set.bemerkung, 'Paket');
  assert.equal(set.steuer, '19%');
});

test('Art: Miete fest, Regel am Ordner erbt nach unten, Regel am Artikel gewinnt, sonst Grundregel', async (t) => {
  t.after(() => P.db.prepare('DELETE FROM bt_art_regeln').run());
  const art = async (rentmanId) => (await dev.call('GET', `/api/betrieb/artikel/${rid(rentmanId)}`)).json;
  assert.deepEqual([(await art(102)).art, (await art(102)).artQuelle], ['verbrauch', 'grundregel']);
  let r = await dev.call('PUT', '/api/betrieb/art-regeln', { ziel: 'ordner', id: ordnerId(13), art: 'leistung' });
  assert.equal(r.status, 200);
  assert.deepEqual([(await art(102)).art, (await art(102)).artQuelle], ['leistung', 'ordner']);
  // Untergruppe erbt: Regel an „Bars“ gilt für das Set darin und für Artikel in „Mobile Bars“ (Miete bleibt Miete)
  await dev.call('PUT', '/api/betrieb/art-regeln', { ziel: 'ordner', id: ordnerId(10), art: 'leistung' });
  assert.equal((await art(104)).art, 'leistung');
  assert.equal((await art(100)).art, 'miete');
  r = await dev.call('PUT', '/api/betrieb/art-regeln', { ziel: 'artikel', id: rid(104), art: 'verbrauch' });
  assert.equal(r.status, 200);
  assert.deepEqual([(await art(104)).art, (await art(104)).artQuelle], ['verbrauch', 'artikel']);
  r = await dev.call('PUT', '/api/betrieb/art-regeln', { ziel: 'artikel', id: rid(104), art: null });
  assert.equal((await art(104)).artQuelle, 'ordner');
  // Phase 2a: Rentman-Mietartikel lassen sich je Artikel auf Verbrauch oder Leistung stellen
  r = await dev.call('PUT', '/api/betrieb/art-regeln', { ziel: 'artikel', id: rid(100), art: 'leistung' });
  assert.equal(r.status, 200);
  assert.deepEqual([(await art(100)).art, (await art(100)).artQuelle], ['leistung', 'artikel']);
  await dev.call('PUT', '/api/betrieb/art-regeln', { ziel: 'artikel', id: rid(100), art: null });
  assert.equal((await art(100)).art, 'miete');
  r = await dev.call('PUT', '/api/betrieb/art-regeln', { ziel: 'ordner', id: ordnerId(13), art: 'miete' });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'Mietmaterial lässt sich nur je Artikel einstellen.');
  r = await dev.call('PUT', '/api/betrieb/art-regeln', { ziel: 'ordner', id: 99999, art: 'leistung' });
  assert.equal(r.status, 404);
});

test('Art prüfen listet nur Verkaufsartikel nach Grundregel', async (t) => {
  t.after(() => P.db.prepare('DELETE FROM bt_art_regeln').run());
  let liste = (await dev.call('GET', '/api/betrieb/art-pruefen')).json;
  assert.deepEqual(liste.map(a => a.name).sort(), ['Barkeeper', 'Cocktailbar 4 Stunden', 'Eiswürfel', 'Glühwein']);
  await dev.call('PUT', '/api/betrieb/art-regeln', { ziel: 'ordner', id: ordnerId(13), art: 'leistung' });
  liste = (await dev.call('GET', '/api/betrieb/art-pruefen')).json;
  assert.ok(!liste.some(a => a.name === 'Barkeeper'));
});

test('Testartikel anlegen, ändern, löschen', async () => {
  let r = await dev.call('POST', '/api/betrieb/artikel', { name: 'Testartikel Sirup', art: 'verbrauch', preisCent: 450, menge: 3, einheit: 'Flasche', ordnerId: ordnerId(12) });
  assert.equal(r.status, 200);
  const id = r.json.id;
  let a = (await dev.call('GET', `/api/betrieb/artikel/${id}`)).json;
  assert.equal(a.test, true);
  assert.equal(a.herkunft, 'app');
  assert.equal(a.menge, null);
  assert.equal(a.art, 'verbrauch');
  assert.equal(a.artQuelle, 'test');
  r = await dev.call('PUT', `/api/betrieb/artikel/${id}`, { name: 'Testartikel Stehtisch', art: 'miete', preisCent: 2000, menge: 12 });
  assert.equal(r.status, 200);
  a = (await dev.call('GET', `/api/betrieb/artikel/${id}`)).json;
  assert.deepEqual([a.name, a.art, a.menge, a.preisCent], ['Testartikel Stehtisch', 'miete', 12, 2000]);
  assert.equal((await dev.call('GET', '/api/betrieb/artikel?filter=test')).json.artikel.length, 1);
  r = await dev.call('DELETE', `/api/betrieb/artikel/${id}`);
  assert.equal(r.status, 200);
  assert.equal((await dev.call('GET', `/api/betrieb/artikel/${id}`)).status, 404);
});

test('Eingaben für Testartikel werden geprüft', async () => {
  const bad = [
    [{ art: 'verbrauch' }, 'Bitte einen Namen angeben.'],
    [{ name: 'x'.repeat(201), art: 'verbrauch' }, 'Der Name ist zu lang.'],
    [{ name: 'A', art: 'irgendwas' }, 'Bitte eine Art wählen.'],
    [{ name: 'A', art: 'verbrauch', preisCent: -1 }, 'Der Preis muss eine ganze Zahl ab 0 sein.'],
    [{ name: 'A', art: 'miete', menge: 1.5 }, 'Die Menge muss eine ganze Zahl ab 0 sein.'],
    [{ name: 'A', art: 'verbrauch', ordnerId: 99999 }, 'Ordner nicht gefunden.'],
    [{ name: 'A', art: 'verbrauch', steuerklasseId: 99999 }, 'Steuerklasse nicht gefunden.'],
  ];
  for (const [body, msg] of bad) {
    const r = await dev.call('POST', '/api/betrieb/artikel', body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.json.error, msg);
  }
});

test('importierter Artikel ist schreibgeschützt', async () => {
  for (const [method, body] of [['PUT', { name: 'Neu', art: 'verbrauch' }], ['DELETE', undefined]]) {
    const r = await dev.call(method, `/api/betrieb/artikel/${rid(101)}`, body);
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'Importierte Daten sind schreibgeschützt.');
  }
  assert.equal(P.db.prepare('SELECT name FROM bt_artikel WHERE rentman_id = 101').get().name, 'Glühwein');
});

test('Testartikel überlebt den nächsten Import', async () => {
  const r = await dev.call('POST', '/api/betrieb/artikel', { name: 'Testartikel Limette', art: 'verbrauch', preisCent: 30 });
  const vorher = P.db.prepare('SELECT * FROM bt_artikel WHERE id = ?').get(r.json.id);
  assert.equal((await importieren()).ergebnis, 'ok');
  assert.deepEqual(P.db.prepare('SELECT * FROM bt_artikel WHERE id = ?').get(r.json.id), vorher);
});

test('Suche findet Umlaute', async () => {
  for (const q of ['gluhwein', 'GLÜH', 'Glühwein', 'g1']) {
    const names = (await dev.call('GET', `/api/betrieb/artikel?q=${encodeURIComponent(q)}`)).json.artikel.map(a => a.name);
    assert.deepEqual(names, ['Glühwein'], q);
  }
});

test('rentmanUrl nur mit RENTMAN_WEB_URL', async (t) => {
  const before = process.env.RENTMAN_WEB_URL;
  t.after(() => { if (before === undefined) delete process.env.RENTMAN_WEB_URL; else process.env.RENTMAN_WEB_URL = before; });
  delete process.env.RENTMAN_WEB_URL;
  assert.equal((await dev.call('GET', `/api/betrieb/artikel/${rid(101)}`)).json.rentmanUrl, null);
  process.env.RENTMAN_WEB_URL = 'https://beispiel.rentmanapp.com/';
  assert.equal((await dev.call('GET', `/api/betrieb/artikel/${rid(101)}`)).json.rentmanUrl, 'https://beispiel.rentmanapp.com/#/equipment/101');
});

test('verschwundene und archivierte Artikel nur mit archiv=1', async (t) => {
  fake.data['/equipment'].find(a => a.id === 103).in_archive = true;
  t.after(() => { fake.data['/equipment'].find(a => a.id === 103).in_archive = false; });
  await importieren();
  const ohne = (await dev.call('GET', '/api/betrieb/artikel')).json.artikel.map(a => a.name);
  assert.ok(!ohne.includes('Eiswürfel'));
  const mit = (await dev.call('GET', '/api/betrieb/artikel?archiv=1')).json.artikel.find(a => a.name === 'Eiswürfel');
  assert.equal(mit.archiviert, true);
});

test('Art prüfen sieht auch Artikel nach den ersten 300', () => {
  const ins = P.db.prepare("INSERT INTO bt_artikel (rentman_id, herkunft, name, rentman_art, archiviert, suchtext) VALUES (?, 'rentman', ?, ?, 0, '')");
  P.db.transaction(() => {
    for (let i = 0; i < 320; i++) ins.run(90000 + i, `Aaa Miete ${String(i).padStart(3, '0')}`, 'Rental');
    ins.run(90999, 'Zzz Verkauf spät', 'Sale');
  })();
  try {
    const { artPruefen } = require('../modules/betrieb/lager');
    assert.ok(artPruefen(P.db).some(a => a.name === 'Zzz Verkauf spät'));
  } finally { P.db.prepare('DELETE FROM bt_artikel WHERE rentman_id >= 90000 AND rentman_id < 91000').run(); }
});

test('Testartikel löschen räumt Positionen in Testprojekten auf', async () => {
  const art = (await dev.call('POST', '/api/betrieb/artikel', { name: 'Testartikel Gurke', art: 'verbrauch' })).json.id;
  const pid = (await dev.call('POST', '/api/betrieb/projekte', { name: 'Testfeier Gurke', aufbauVon: '2027-03-01T13:00:00.000Z',
    serviceVon: '2027-03-01T17:00:00.000Z', serviceBis: '2027-03-01T22:00:00.000Z', abbauBis: '2027-03-02T00:00:00.000Z' })).json.id;
  const gid = (await dev.call('POST', `/api/betrieb/projekte/${pid}/gruppen`, { name: 'Bar' })).json.id;
  assert.equal((await dev.call('POST', `/api/betrieb/projekt-gruppen/${gid}/material`, { artikelId: art, menge: 3 })).status, 200);
  assert.equal((await dev.call('POST', `/api/betrieb/projekt-gruppen/${gid}/material`, { artikelId: rid(101), menge: 1 })).status, 200);
  assert.equal((await dev.call('DELETE', `/api/betrieb/artikel/${art}`)).status, 200);
  const rest = P.db.prepare('SELECT artikel_id FROM bt_projekt_material WHERE projekt_id = ?').all(pid).map(r => r.artikel_id);
  assert.deepEqual(rest, [rid(101)]);
});

test('Anzahl im Lager: Routen unsichtbar für alle anderen', async () => {
  for (const c of [anon, max, buero]) {
    await assertInvisible(c, 'PUT', `/api/betrieb/artikel/${rid(100)}/anzahl`, { anzahl: 3 });
    await assertInvisible(c, 'GET', '/api/betrieb/ohne-anzahl');
    await assertInvisible(c, 'GET', '/api/betrieb/ueberbuchungen');
  }
});

test('Anzahl setzen und löschen, nur bei Mietmaterial', async (t) => {
  t.after(() => P.db.prepare('DELETE FROM bt_art_regeln').run());
  let d = (await dev.call('GET', `/api/betrieb/artikel/${rid(100)}`)).json;
  assert.deepEqual(d.anzahl, { wert: 8, quelle: 'rentman', appWert: null });
  assert.equal((await dev.call('PUT', `/api/betrieb/artikel/${rid(100)}/anzahl`, { anzahl: 3 })).status, 200);
  d = (await dev.call('GET', `/api/betrieb/artikel/${rid(100)}`)).json;
  assert.deepEqual(d.anzahl, { wert: 3, quelle: 'app', appWert: 3 });
  // Die Liste zeigt dieselbe Anzahl, die für Überbuchungen zählt
  const inListe = (await dev.call('GET', '/api/betrieb/artikel?q=Barmodul')).json.artikel.find(a => a.id === rid(100));
  assert.deepEqual(inListe.anzahl, { wert: 3, quelle: 'app' });
  assert.equal((await dev.call('PUT', `/api/betrieb/artikel/${rid(100)}/anzahl`, { anzahl: null })).status, 200);
  d = (await dev.call('GET', `/api/betrieb/artikel/${rid(100)}`)).json;
  assert.deepEqual(d.anzahl, { wert: 8, quelle: 'rentman', appWert: null });
  for (const anzahl of [-1, 1.5, 'drei']) {
    const r = await dev.call('PUT', `/api/betrieb/artikel/${rid(100)}/anzahl`, { anzahl });
    assert.equal(r.status, 400, String(anzahl));
  }
  let r = await dev.call('PUT', `/api/betrieb/artikel/${rid(101)}/anzahl`, { anzahl: 3 });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'Eine Anzahl gibt es nur für Mietmaterial.');
  assert.equal((await dev.call('PUT', `/api/betrieb/artikel/999999/anzahl`, { anzahl: 3 })).status, 404);
  // Glühwein (Verkauf) als Mietmaterial einstellen, dann bekommt er eine Anzahl
  r = await dev.call('PUT', '/api/betrieb/art-regeln', { ziel: 'artikel', id: rid(101), art: 'miete' });
  assert.equal(r.status, 200);
  d = (await dev.call('GET', `/api/betrieb/artikel/${rid(101)}`)).json;
  assert.equal(d.art, 'miete');
  assert.equal((await dev.call('PUT', `/api/betrieb/artikel/${rid(101)}/anzahl`, { anzahl: 4 })).status, 200);
  const ohne = (await dev.call('GET', '/api/betrieb/ohne-anzahl')).json;
  assert.ok(Array.isArray(ohne));
  assert.ok(!ohne.some(a => a.id === rid(101) || a.id === rid(100)));
  await dev.call('PUT', `/api/betrieb/artikel/${rid(101)}/anzahl`, { anzahl: null });
  const ohne2 = (await dev.call('GET', '/api/betrieb/ohne-anzahl')).json;
  assert.ok(ohne2.some(a => a.id === rid(101) && a.name === 'Glühwein'));
});

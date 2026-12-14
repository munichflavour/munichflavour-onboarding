'use strict';
// Rentman-Ablösung, Phase 1: Abgleich der Anzahlen, Stichprobe, Testprotokoll, nächtlicher Lauf. Nur erfundene Daten.
process.env.PORTAL_ENTWICKLER = 'entwickler';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');
const { createFakeRentman, lagerDaten, kontakteDaten, projekteDaten, STATUS, ref } = require('./betrieb-fake-rentman');
const { runImport } = require('../modules/betrieb/import/run');
const { lager } = require('../modules/betrieb/import/lager');
const { kontakte } = require('../modules/betrieb/import/kontakte');
const { projekte } = require('../modules/betrieb/import/projekte');
const { istFaellig } = require('../modules/betrieb/import/nachts');
const { abgleich, TESTPROTOKOLL_1, TESTPROTOKOLL_2A } = require('../modules/betrieb/abgleich');

let P, dev, buero, max, anon, fake;
const JETZT = () => new Date('2026-12-13T12:00:00Z');
const daten = () => {
  const d = { ...lagerDaten(), ...kontakteDaten() };
  // Zweiter Privatkontakt ohne jedes Projekt: wird nicht übernommen
  d['/contacts'].push({ id: 211, type: 'private', displayname: 'Gustav Ohne', name: '', firstname: 'Gustav', surname: 'Ohne', code: 'K211', folder: ref('folders', 33), country: 'de', email_1: '', phone_1: '', VAT_code: '' });
  return d;
};
const importieren = () => runImport({ db: P.db, get: fake.get, teile: [lager, kontakte], pause: 0, jetzt: JETZT });

test.before(async () => {
  P = await startPortal();
  P.addUser('entwickler', 'passwort-dev-1', 'admin', 'Entwickler Konto');
  P.addUser('buero', 'passwort-buero-1', 'admin', 'Buero Konto');
  P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  dev = P.client(); assert.equal((await dev.login('entwickler', 'passwort-dev-1')).status, 200);
  buero = P.client(); assert.equal((await buero.login('buero', 'passwort-buero-1')).status, 200);
  max = P.client(); assert.equal((await max.login('max', 'passwort-max-1')).status, 200);
  anon = P.client();
  P.app.locals.betriebImportPause = 0;
});
test.after(() => P.close());

async function assertInvisible(client, method, path, body) {
  const f = '/api/gibt-es-nicht-xyz';
  const r0 = await client.call(method, f, body);
  const r = await client.call(method, path, body);
  assert.equal(r.status, 404, `${method} ${path}`);
  assert.equal(r.text, r0.text.split(f).join(path), `${method} ${path} verrät sich`);
}

function withRentman(t, get) {
  const before = process.env.RENTMAN_API;
  process.env.RENTMAN_API = 'geheim-token-789';
  P.app.locals.betriebRentmanGet = get;
  t.after(() => { delete P.app.locals.betriebRentmanGet; if (before === undefined) delete process.env.RENTMAN_API; else process.env.RENTMAN_API = before; });
}

test('alle neuen Routen sind für alle anderen unsichtbar', async () => {
  for (const c of [anon, max, buero]) {
    await assertInvisible(c, 'GET', '/api/betrieb/abgleich');
    await assertInvisible(c, 'POST', '/api/betrieb/abgleich/stichprobe', {});
    await assertInvisible(c, 'GET', '/api/betrieb/testprotokoll/1');
    await assertInvisible(c, 'PUT', '/api/betrieb/testprotokoll/1', { key: 'anzahlen', erledigt: true });
  }
});

test('Abgleich ohne Lauf', async () => {
  const r = await dev.call('GET', '/api/betrieb/abgleich');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { lauf: null, listen: [] });
});

test('Abgleich nach einem Lauf ist erklärt', async () => {
  fake = createFakeRentman(daten());
  const lauf = await importieren();
  assert.equal(lauf.ergebnis, 'ok', lauf.fehler);
  const r = (await dev.call('GET', '/api/betrieb/abgleich')).json;
  assert.equal(r.lauf.id, lauf.id);
  assert.ok(r.lauf.beendetAm);
  assert.deepEqual(r.listen.map(l => l.liste), ['steuerklassen', 'ordner', 'artikel', 'set_inhalt', 'kontakte', 'ansprechpartner']);
  const k = r.listen.find(l => l.liste === 'kontakte');
  assert.deepEqual(k, { liste: 'kontakte', rentman: 12, app: 10, nichtUebernommen: { 'privat, ohne Projekt in 3 Jahren': 2 }, differenz: 0, erklaert: true });
  const a = r.listen.find(l => l.liste === 'ansprechpartner');
  assert.deepEqual([a.rentman, a.app, a.differenz, a.erklaert], [6, 3, 0, true]);
  assert.ok(r.listen.every(l => l.erklaert), JSON.stringify(r.listen));
  assert.ok(!JSON.stringify(r).includes('Müller'));
});

test('ungeklärte Differenz', async () => {
  P.db.prepare("UPDATE bt_artikel SET verschwunden_am = '2026-12-13' WHERE rentman_id = 101").run();
  try {
    const l = abgleich(P.db).listen.find(x => x.liste === 'artikel');
    assert.deepEqual([l.differenz, l.erklaert], [1, false]);
  } finally { P.db.prepare('UPDATE bt_artikel SET verschwunden_am = NULL WHERE rentman_id = 101').run(); }
});

test('Testdaten zählen im Abgleich nicht', async () => {
  const vorher = abgleich(P.db);
  const k = await dev.call('POST', '/api/betrieb/kontakte', { name: 'Testkunde Abgleich', art: 'privat', istKunde: true });
  const a = await dev.call('POST', '/api/betrieb/artikel', { name: 'Testartikel Abgleich', art: 'verbrauch' });
  assert.equal(k.status, 200);
  assert.equal(a.status, 200);
  assert.deepEqual(abgleich(P.db), vorher);
  await dev.call('DELETE', `/api/betrieb/kontakte/${k.json.id}`);
  await dev.call('DELETE', `/api/betrieb/artikel/${a.json.id}`);
});

test('Stichprobe ohne Rentman 503, während eines Imports 409', async (t) => {
  const before = process.env.RENTMAN_API;
  delete process.env.RENTMAN_API;
  const r = await dev.call('POST', '/api/betrieb/abgleich/stichprobe', {});
  if (before !== undefined) process.env.RENTMAN_API = before;
  assert.equal(r.status, 503);
  let release;
  const gate = new Promise(res => { release = res; });
  withRentman(t, async (...args) => { await gate; return fake.get(...args); });
  assert.equal((await dev.call('POST', '/api/betrieb/import', {})).status, 202);
  const busy = await dev.call('POST', '/api/betrieb/abgleich/stichprobe', {});
  assert.equal(busy.status, 409);
  release();
  for (let i = 0; i < 200 && (await dev.call('GET', '/api/betrieb/import')).json.laeuft; i++) await new Promise(res => setTimeout(res, 25));
});

test('Stichprobe findet einen geänderten Preis und einen in Rentman gelöschten Kontakt', async (t) => {
  const geaendert = createFakeRentman(daten());
  geaendert.data['/equipment'].find(e => e.id === 101).price = 13;
  geaendert.data['/contacts'] = geaendert.data['/contacts'].filter(c => c.id !== 200);
  withRentman(t, geaendert.get);
  const r = await dev.call('POST', '/api/betrieb/abgleich/stichprobe', {});
  assert.equal(r.status, 200, r.text);
  const art = r.json.find(l => l.liste === 'artikel');
  assert.equal(art.geprueft, 5);
  assert.deepEqual(art.unterschiede.map(u => [u.name, u.feld, u.app, u.rentman]), [['Glühwein', 'preis_cent', 1250, 1300]]);
  const kon = r.json.find(l => l.liste === 'kontakte');
  assert.equal(kon.geprueft, 10);
  assert.deepEqual(kon.unterschiede.map(u => [u.name, u.feld]), [['Beispiel GmbH', 'vorhanden']]);
  const per = r.json.find(l => l.liste === 'ansprechpartner');
  assert.deepEqual([per.geprueft, per.unterschiede.length], [3, 0]);
  assert.ok(geaendert.calls.length > 0);
  // Nur einzelne Datensätze; Projekte (aus dem Lauf oben) mit ihrem Material
  assert.ok(geaendert.calls.every(c => /^\/(contacts|contactpersons|equipment|projects)\/\d+$|^\/projects\/\d+\/projectequipment$/.test(c.path)), JSON.stringify(geaendert.calls.map(c => c.path)));
});

test('Stichprobe meldet Rentman-Ausfall mit eigenem Text', async (t) => {
  withRentman(t, async () => { throw Object.assign(new Error('geheim-token-789 kaputt'), { status: 500 }); });
  const r = await dev.call('POST', '/api/betrieb/abgleich/stichprobe', {});
  assert.equal(r.status, 502);
  assert.equal(r.json.error, 'Rentman antwortet gerade nicht. Bitte später erneut versuchen.');
  assert.ok(!r.text.includes('geheim'));
});

test('Testprotokoll speichern und zurücknehmen', async () => {
  let r = (await dev.call('GET', '/api/betrieb/testprotokoll/1')).json;
  assert.equal(r.punkte.length, 8);
  assert.deepEqual(r.punkte.map(p => p.key), TESTPROTOKOLL_1.map(p => p.key));
  assert.equal(r.punkte.find(p => p.key === 'zweiter_lauf').text, 'Zweiter Lauf ändert nichts');
  assert.ok(r.punkte.every(p => p.erledigtAm === null));
  assert.equal(r.vollstaendig, false);
  assert.equal((await dev.call('PUT', '/api/betrieb/testprotokoll/1', { key: 'gibt-es-nicht', erledigt: true })).status, 400);
  assert.equal((await dev.call('PUT', '/api/betrieb/testprotokoll/1', { key: 'anzahlen', erledigt: 'ja' })).status, 400);
  assert.equal((await dev.call('PUT', '/api/betrieb/testprotokoll/1', { key: 'anzahlen', erledigt: true })).status, 200);
  r = (await dev.call('GET', '/api/betrieb/testprotokoll/1')).json;
  assert.match(r.punkte.find(p => p.key === 'anzahlen').erledigtAm, /^\d{4}-\d{2}-\d{2}$/);
  for (const p of TESTPROTOKOLL_1) await dev.call('PUT', '/api/betrieb/testprotokoll/1', { key: p.key, erledigt: true });
  assert.equal((await dev.call('GET', '/api/betrieb/testprotokoll/1')).json.vollstaendig, true);
  await dev.call('PUT', '/api/betrieb/testprotokoll/1', { key: 'anzahlen', erledigt: false });
  r = (await dev.call('GET', '/api/betrieb/testprotokoll/1')).json;
  assert.equal(r.punkte.find(p => p.key === 'anzahlen').erledigtAm, null);
  assert.equal(r.vollstaendig, false);
});

test('istFaellig: nachts zwischen 3 und 6 Uhr Berliner Zeit, einmal je Nacht', () => {
  assert.equal(istFaellig(null, new Date('2026-12-14T02:10:00Z')), true);
  assert.equal(istFaellig('2026-12-13T02:05:00.000Z', new Date('2026-12-14T02:10:00Z')), true);
  assert.equal(istFaellig('2026-12-14T02:00:00.000Z', new Date('2026-12-14T02:10:00Z')), false);
  // Lauf von Hand kurz vor 3 Uhr zählt nicht als nächtlicher Lauf
  assert.equal(istFaellig('2026-12-14T01:30:00.000Z', new Date('2026-12-14T02:10:00Z')), true);
  assert.equal(istFaellig(null, new Date('2026-12-14T01:50:00Z')), false);
  assert.equal(istFaellig(null, new Date('2026-12-14T05:00:00Z')), false);
  assert.equal(istFaellig(null, new Date('2026-07-01T01:10:00Z')), true);
  assert.equal(istFaellig(null, new Date('2026-07-01T02:10:00Z')), true);
  assert.equal(istFaellig(null, new Date('2026-07-01T04:10:00Z')), false);
});

test('nachtsPruefen startet den Import nur, wenn er fällig ist', async (t) => {
  const { createImporter } = require('../modules/betrieb/import/importer');
  withRentman(t, fake.get);
  const importer = createImporter({ db: P.db, app: P.app, teile: [] });
  assert.equal(importer.nachtsPruefen(new Date('2030-01-10T12:00:00Z')), false);
  assert.equal(importer.nachtsPruefen(new Date('2030-01-10T02:10:00Z')), true);
  assert.equal(importer.nachtsPruefen(new Date('2030-01-10T02:20:00Z')), false, 'läuft schon');
  for (let i = 0; i < 200 && importer.zustand.laeuft; i++) await new Promise(res => setTimeout(res, 10));
});

test('Fehler beim nächtlichen Prüfen bringt den Server nicht zum Absturz', () => {
  const { createImporter } = require('../modules/betrieb/import/importer');
  const kaputt = { prepare() { throw new Error('Datenbank kaputt'); } };
  const importer = createImporter({ db: kaputt, app: P.app, teile: [] });
  const orig = console.error;
  const logs = [];
  console.error = (...a) => logs.push(a.join(' '));
  try { assert.equal(importer.nachtsTick(new Date('2030-01-10T02:10:00Z')), false); } finally { console.error = orig; }
  assert.deepEqual(logs, ['Nächtlicher Import: Prüfen fehlgeschlagen.']);
});

// ---- Phase 2a: Projekte und Material. Diese Tests laufen zuletzt, sie lesen Projekte mit ein. ----
const daten2a = () => ({ ...lagerDaten(), ...kontakteDaten(), ...projekteDaten() });
const mitProjekten = d => runImport({ db: P.db, get: (fake = createFakeRentman(d)).get, teile: [lager, kontakte, projekte], pause: 0, jetzt: JETZT });
// Projekt 1 liegt ab diesem Tag in der Zukunft
const VOR_SOMMER = new Date('2026-05-01T00:00:00Z');

test('Abgleich zählt Projekte und erklärt die älteren', async () => {
  const lauf = await mitProjekten(daten2a());
  assert.equal(lauf.ergebnis, 'ok', lauf.fehler);
  const r = (await dev.call('GET', '/api/betrieb/abgleich')).json;
  const p = r.listen.find(l => l.liste === 'projekte');
  assert.deepEqual(p, { liste: 'projekte', rentman: 6, app: 5, nichtUebernommen: { 'älter als 3 Jahre': 1 }, differenz: 0, erklaert: true });
  assert.deepEqual(r.listen.filter(l => ['status', 'projektarten'].includes(l.liste)).map(l => [l.liste, l.rentman, l.app, l.erklaert]),
    [['status', 11, 11, true], ['projektarten', 2, 2, true]]);
  assert.deepEqual(r.material, { positionen: 7, gelesen: 5, uebersprungen: 0 });
  assert.ok(!JSON.stringify(r).includes('Pia Planer'));
});

test('Auffällig nennt Unterprojekte, fehlenden Kunden und Mietmaterial ohne Anzahl', async (t) => {
  const nach = (r, nr) => (r.auffaellig.find(a => a.nummer === String(nr)) || { gruende: [] }).gruende;
  let r = abgleich(P.db, VOR_SOMMER);
  assert.deepEqual(nach(r, 1004), ['mehrere Unterprojekte']);
  assert.deepEqual(nach(r, 1005), ['Kunde fehlt']);
  assert.deepEqual(nach(r, 1001), [], 'Barmodul Eiche hat eine Anzahl aus Rentman');
  // Glühwein als Mietmaterial ohne Anzahl: das kommende Projekt 1 bucht ihn
  t.after(() => P.db.prepare('DELETE FROM bt_art_regeln').run());
  assert.equal((await dev.call('PUT', '/api/betrieb/art-regeln', { ziel: 'artikel', id: P.db.prepare('SELECT id FROM bt_artikel WHERE rentman_id = 101').get().id, art: 'miete' })).status, 200);
  r = abgleich(P.db, VOR_SOMMER);
  assert.deepEqual(nach(r, 1001), ['Mietmaterial ohne Anzahl']);
  const eins = r.auffaellig.find(a => a.nummer === '1001');
  assert.equal(eins.projektId, P.db.prepare('SELECT id FROM bt_projekte WHERE rentman_id = 1').get().id);
  assert.equal(eins.name, 'Sommerfest Beispiel GmbH');
  // Projekt 1 ist am 13.12.2026 vorbei, dann zählt es nicht mehr
  assert.deepEqual(nach(abgleich(P.db, JETZT()), 1001), []);
});

test('Auffällig: Datum vor 2022 und weit in der Zukunft', async () => {
  const d = daten2a();
  const kopf = { ...d['/projects'][5] };
  d['/projects'].push(
    { ...kopf, id: 7, number: 1007, name: 'Tippfehler im Jahr', planperiod_start: '1999-07-10T18:00:00+02:00', planperiod_end: '1999-07-10T23:00:00+02:00', created: '2026-01-10T10:00:00+01:00' },
    { ...kopf, id: 8, number: 1008, name: 'Weit voraus', planperiod_start: '2030-07-10T18:00:00+02:00', planperiod_end: '2030-07-10T23:00:00+02:00' });
  d['/subprojects'].push({ id: 70, project: ref('projects', 7), status: ref('statuses', STATUS['Bestätigt']), order: 1 },
    { id: 80, project: ref('projects', 8), status: ref('statuses', STATUS['Bestätigt']), order: 1 });
  const lauf = await mitProjekten(d);
  assert.equal(lauf.ergebnis, 'ok', lauf.fehler);
  const r = abgleich(P.db, JETZT());
  assert.deepEqual(r.auffaellig.find(a => a.nummer === '1007').gruende, ['Datum vor 2022']);
  assert.deepEqual(r.auffaellig.find(a => a.nummer === '1008').gruende, ['Datum mehr als 2 Jahre in der Zukunft']);
  assert.ok(!r.auffaellig.some(a => a.nummer === '1006'), 'Juli 2027 ist nicht weit voraus');
  // zurück auf den normalen Stand
  assert.equal((await mitProjekten(daten2a())).ergebnis, 'ok');
});

test('Hinweise gefüllt: n von m', async () => {
  assert.deepEqual(abgleich(P.db, JETZT()).hinweise, { gefuellt: 1, von: 5 });
  // Ein Testprojekt mit Hinweisen zählt nicht mit
  const t = await dev.call('POST', '/api/betrieb/projekte', { name: 'Test Hinweise', hinweise: 'nur Test',
    aufbauVon: '2027-01-10T10:00:00.000Z', serviceVon: '2027-01-10T12:00:00.000Z', serviceBis: '2027-01-10T20:00:00.000Z', abbauBis: '2027-01-10T22:00:00.000Z' });
  assert.equal(t.status, 200, t.text);
  assert.deepEqual(abgleich(P.db, JETZT()).hinweise, { gefuellt: 1, von: 5 });
  await dev.call('DELETE', `/api/betrieb/projekte/${t.json.id}`);
});

test('Stichprobe Projekte ohne Unterschied, dann mit geänderter Menge', async (t) => {
  withRentman(t, fake.get);
  const vorher = fake.calls.length;
  let r = await dev.call('POST', '/api/betrieb/abgleich/stichprobe', {});
  assert.equal(r.status, 200, r.text);
  let pr = r.json.find(l => l.liste === 'projekte');
  assert.equal(pr.geprueft, 5);
  assert.deepEqual(pr.unterschiede, [], JSON.stringify(pr.unterschiede));
  fake.data['/projects/1/projectequipment'][1].quantity_total = 9;
  fake.data['/projects/1/projectequipment'] = fake.data['/projects/1/projectequipment'].filter(x => x.id !== 904);
  fake.data['/projects'].find(x => x.id === 2).name = 'Projekt 2 neu';
  r = await dev.call('POST', '/api/betrieb/abgleich/stichprobe', {});
  pr = r.json.find(l => l.liste === 'projekte');
  const u = pr.unterschiede.map(x => [x.feld, x.app, x.rentman]);
  assert.deepEqual(u.filter(x => x[0] === 'menge_gesamt'), [['menge_gesamt', 2, 9]]);
  assert.deepEqual(u.filter(x => x[0] === 'vorhanden'), [['vorhanden', 'ja', 'nein']]);
  assert.deepEqual(u.filter(x => x[0] === 'name'), [['name', 'Projekt 2', 'Projekt 2 neu']]);
  assert.match(pr.unterschiede.find(x => x.feld === 'menge_gesamt').name, /Sommerfest Beispiel GmbH.*Barmodul Eiche/);
  const stich = fake.calls.slice(vorher).map(c => c.path).filter(x => x.startsWith('/projects'));
  assert.ok(stich.length && stich.every(x => /^\/projects\/\d+(\/projectequipment)?$/.test(x)), JSON.stringify(stich));
});

test('Testprotokoll 2a getrennt von Phase 1', async () => {
  const eins = (await dev.call('GET', '/api/betrieb/testprotokoll/1')).json;
  let r = (await dev.call('GET', '/api/betrieb/testprotokoll/2a')).json;
  assert.deepEqual(r.punkte.map(p => p.key), ['import_knopf', 'zweiter_lauf', 'anzahlen', 'stichprobe', 'hand_events', 'anzahl_ueberbuchung', 'testprojekte', 'unsichtbar']);
  assert.deepEqual(r.punkte.map(p => p.key), TESTPROTOKOLL_2A.map(p => p.key));
  assert.equal(r.punkte.find(p => p.key === 'stichprobe').text, 'Stichprobe ohne Unterschied.');
  assert.ok(r.punkte.every(p => p.erledigtAm === null));
  assert.equal((await dev.call('PUT', '/api/betrieb/testprotokoll/2a', { key: 'anzahl_ueberbuchung', erledigt: true })).status, 200);
  assert.equal((await dev.call('PUT', '/api/betrieb/testprotokoll/2a', { key: 'hand_kunden', erledigt: true })).status, 400, 'Punkt aus Phase 1');
  r = (await dev.call('GET', '/api/betrieb/testprotokoll/2a')).json;
  assert.match(r.punkte.find(p => p.key === 'anzahl_ueberbuchung').erledigtAm, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual((await dev.call('GET', '/api/betrieb/testprotokoll/1')).json, eins);
  for (const m of ['GET', 'PUT']) {
    const x = await dev.call(m, '/api/betrieb/testprotokoll/3', m === 'PUT' ? { key: 'anzahlen', erledigt: true } : undefined);
    assert.equal(x.status, 404);
    assert.deepEqual(x.json, { error: 'Unbekanntes Testprotokoll.' });
  }
});

test('neue Abgleich-Routen sind für alle anderen unsichtbar', async () => {
  for (const c of [anon, max, buero]) {
    await assertInvisible(c, 'GET', '/api/betrieb/testprotokoll/2a');
    await assertInvisible(c, 'PUT', '/api/betrieb/testprotokoll/2a', { key: 'anzahlen', erledigt: true });
    await assertInvisible(c, 'GET', '/api/betrieb/testprotokoll/3');
  }
});

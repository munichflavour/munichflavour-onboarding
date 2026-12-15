'use strict';
// Rentman-Ablösung, Phase 2a: Projekte ansehen, Testprojekte, Belegung über die API. Nur erfundene Daten.
process.env.PORTAL_ENTWICKLER = 'entwickler';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');
const { createFakeRentman, lagerDaten, kontakteDaten, projekteDaten } = require('./betrieb-fake-rentman');
const { runImport } = require('../modules/betrieb/import/run');
const { lager } = require('../modules/betrieb/import/lager');
const { kontakte } = require('../modules/betrieb/import/kontakte');
const { projekte } = require('../modules/betrieb/import/projekte');

const JETZT = new Date('2026-12-13T12:00:00Z');
let P, dev, buero, max, anon, fake;
const pid = rid => P.db.prepare('SELECT id FROM bt_projekte WHERE rentman_id = ?').get(rid).id;
const kid = rid => P.db.prepare('SELECT id FROM bt_kontakte WHERE rentman_id = ?').get(rid).id;
const aid = rid => P.db.prepare('SELECT id FROM bt_artikel WHERE rentman_id = ?').get(rid).id;
const importieren = (jetzt = JETZT) => runImport({ db: P.db, get: fake.get, teile: [lager, kontakte, projekte], pause: 0, jetzt: () => jetzt });

test.before(async () => {
  P = await startPortal();
  P.addUser('entwickler', 'passwort-dev-1', 'admin', 'Entwickler Konto');
  P.addUser('buero', 'passwort-buero-1', 'admin', 'Buero Konto');
  P.addUser('max', 'passwort-max-1', 'employee', 'Max Beispiel');
  dev = P.client(); assert.equal((await dev.login('entwickler', 'passwort-dev-1')).status, 200);
  buero = P.client(); assert.equal((await buero.login('buero', 'passwort-buero-1')).status, 200);
  max = P.client(); assert.equal((await max.login('max', 'passwort-max-1')).status, 200);
  anon = P.client();
  fake = createFakeRentman({ ...lagerDaten(), ...kontakteDaten(), ...projekteDaten() });
  assert.equal((await importieren()).ergebnis, 'ok');
  P.app.locals.betriebJetzt = JETZT;
});
test.after(() => P.close());

async function assertInvisible(client, method, path, body) {
  const f = '/api/gibt-es-nicht-xyz';
  const ref = await client.call(method, f, body);
  const r = await client.call(method, path, body);
  assert.equal(r.status, 404, `${method} ${path}`);
  assert.equal(r.text, ref.text.split(f).join(path), `${method} ${path} verrät sich`);
}

test('Projekte sind für alle anderen unsichtbar', async () => {
  for (const c of [anon, max, buero]) {
    await assertInvisible(c, 'GET', '/api/betrieb/projekte');
    await assertInvisible(c, 'GET', '/api/betrieb/projekte/listen');
    await assertInvisible(c, 'GET', `/api/betrieb/projekte/${pid(1)}`);
  }
});

test('Liste kommend, vergangen, alle, Suche über Ort', async () => {
  let r = (await dev.call('GET', '/api/betrieb/projekte?filter=kommend')).json;
  assert.deepEqual(r.projekte.map(p => p.nummer), ['1006']);
  r = (await dev.call('GET', '/api/betrieb/projekte?filter=vergangen')).json;
  assert.deepEqual(r.projekte.map(p => p.nummer), ['1001', '1002', '1005', '1004']);
  assert.equal(r.projekte[0].status, 'Bestätigt');
  assert.equal(r.projekte[0].ort, 'Gartenhalle');
  r = (await dev.call('GET', `/api/betrieb/projekte?filter=alle&q=${encodeURIComponent('seeblick')}`)).json;
  assert.ok(r.projekte.length >= 1);
  assert.ok(r.projekte.every(p => ['1002', '1006'].includes(p.nummer)));
  r = (await dev.call('GET', '/api/betrieb/projekte?filter=alle&q=1004')).json;
  assert.deepEqual(r.projekte.map(p => p.nummer), ['1004']);
  const listen = (await dev.call('GET', '/api/betrieb/projekte/listen')).json;
  const bestaetigt = listen.status.find(s => s.name === 'Bestätigt').id;
  r = (await dev.call('GET', `/api/betrieb/projekte?filter=alle&status=${bestaetigt}`)).json;
  assert.deepEqual(r.projekte.map(p => p.nummer).sort(), ['1001', '1005', '1006']);
  assert.ok(listen.arten.some(a => a.name === 'Cocktailbar'));
});

test('Detail mit Zeitplan, Hinweisen und Material ohne Preise', async () => {
  const r = await dev.call('GET', `/api/betrieb/projekte/${pid(1)}`);
  assert.equal(r.status, 200);
  const d = r.json;
  assert.deepEqual(d.zeitplan.map(z => z.abschnitt), ['Aufbau', 'Service', 'Abbau']);
  assert.equal(d.zeitplan[0].von, '2026-06-01T14:00:00+02:00');
  assert.equal(d.zeitplan[0].bis, '2026-06-01T18:00:00+02:00');
  assert.equal(d.hinweise, 'ca. 120 Gäste, Firmenfeier');
  assert.equal(d.kunde.name, 'Beispiel GmbH');
  assert.equal(d.kundeAp.name, 'Anna Probe');
  assert.equal(d.ort.name, 'Gartenhalle');
  assert.equal(d.status.name, 'Bestätigt');
  assert.equal(d.art.name, 'Cocktailbar');
  assert.equal(d.test, false);
  assert.deepEqual(d.gruppen.map(g => g.name), ['Bar', 'Drinks']);
  const set = d.gruppen[0].positionen[0];
  assert.equal(set.name, 'Cocktailbar 4 Stunden');
  assert.deepEqual(set.kinder.map(k => k.menge), [2, 8]);
  assert.equal(d.gruppen[1].bemerkung, 'Abnahme 400 bis 1600');
  assert.ok(d.gruppen[1].positionen.some(p => p.name === 'Eiswürfel'));
  // Stückpreis nur zur Ansicht an den obersten Positionen (Leistungen); Rabatt, Faktor und Summen bleiben Phase 4.
  assert.equal(set.preisCent, 1000);
  assert.ok(set.kinder.every(k => k.preisCent === null));
  const text = JSON.stringify(d);
  assert.ok(!text.includes('preis_cent'));
  assert.ok(!text.includes('rabatt'));
  assert.ok(!text.includes('faktor'));
});

test('Zeitplan ohne Aufbau und Abbau, wenn Planung gleich Nutzung', async () => {
  const d = (await dev.call('GET', `/api/betrieb/projekte/${pid(6)}`)).json;
  assert.deepEqual(d.zeitplan.map(z => z.abschnitt), ['Service']);
});

test('unbekanntes Projekt ergibt 404 mit Text', async () => {
  const r = await dev.call('GET', '/api/betrieb/projekte/999999');
  assert.equal(r.status, 404);
  assert.equal(r.json.error, 'Projekt nicht gefunden.');
});

// ---- Task 4: Testprojekte ----
const ZEITEN = { aufbauVon: '2027-03-01T13:00:00.000Z', serviceVon: '2027-03-01T17:00:00.000Z', serviceBis: '2027-03-01T22:00:00.000Z', abbauBis: '2027-03-02T00:00:00.000Z' };
const neuesProjekt = async (extra = {}) => (await dev.call('POST', '/api/betrieb/projekte', { name: 'Testfeier', ...ZEITEN, ...extra })).json.id;

test('Testprojekt-Routen sind für alle anderen unsichtbar', async () => {
  const id = await neuesProjekt();
  const gid = (await dev.call('POST', `/api/betrieb/projekte/${id}/gruppen`, { name: 'Bar' })).json.id;
  const mid = (await dev.call('POST', `/api/betrieb/projekt-gruppen/${gid}/material`, { artikelId: aid(100), menge: 1 })).json.id;
  for (const c of [anon, max, buero]) {
    await assertInvisible(c, 'POST', '/api/betrieb/projekte', { name: 'x', ...ZEITEN });
    await assertInvisible(c, 'PUT', `/api/betrieb/projekte/${id}`, { name: 'x', ...ZEITEN });
    await assertInvisible(c, 'DELETE', `/api/betrieb/projekte/${id}`);
    await assertInvisible(c, 'POST', `/api/betrieb/projekte/${id}/kopie`);
    await assertInvisible(c, 'POST', `/api/betrieb/projekte/${id}/gruppen`, { name: 'x' });
    await assertInvisible(c, 'PUT', `/api/betrieb/projekt-gruppen/${gid}`, { name: 'x' });
    await assertInvisible(c, 'DELETE', `/api/betrieb/projekt-gruppen/${gid}`);
    await assertInvisible(c, 'POST', `/api/betrieb/projekt-gruppen/${gid}/material`, { artikelId: aid(100), menge: 1 });
    await assertInvisible(c, 'PUT', `/api/betrieb/projekt-material/${mid}`, { menge: 2 });
    await assertInvisible(c, 'DELETE', `/api/betrieb/projekt-material/${mid}`);
  }
  assert.equal((await dev.call('DELETE', `/api/betrieb/projekte/${id}`)).status, 200);
});

test('Testprojekt anlegen, ändern, löschen', async () => {
  const body = { name: 'Testfeier', kundeId: kid(200), ortId: kid(205), ...ZEITEN, gaeste: 80, anlass: 'Jubiläum' };
  const { id } = (await dev.call('POST', '/api/betrieb/projekte', body)).json;
  let d = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json;
  assert.equal(d.test, true);
  assert.equal(d.gaeste, 80);
  assert.equal(d.kunde.name, 'Beispiel GmbH');
  assert.deepEqual(d.zeitplan.map(z => z.abschnitt), ['Aufbau', 'Service', 'Abbau']);
  assert.equal((await dev.call('PUT', `/api/betrieb/projekte/${id}`, { ...body, name: 'Testfeier 2' })).status, 200);
  d = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json;
  assert.equal(d.name, 'Testfeier 2');
  const liste = (await dev.call('GET', '/api/betrieb/projekte?filter=test')).json;
  assert.ok(liste.projekte.some(p => p.id === id && p.test));
  const gid = (await dev.call('POST', `/api/betrieb/projekte/${id}/gruppen`, { name: 'Bar' })).json.id;
  await dev.call('POST', `/api/betrieb/projekt-gruppen/${gid}/material`, { artikelId: aid(104), menge: 1 });
  assert.equal((await dev.call('DELETE', `/api/betrieb/projekte/${id}`)).status, 200);
  assert.equal((await dev.call('GET', `/api/betrieb/projekte/${id}`)).status, 404);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM bt_projekt_material WHERE projekt_id = ?').get(id).n, 0);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM bt_projekt_gruppen WHERE projekt_id = ?').get(id).n, 0);
});

test('Prüfung: Name, Zeitplan in falscher Reihenfolge, Ansprechpartner fremd, Gäste', async () => {
  const fehler = async (extra) => {
    const r = await dev.call('POST', '/api/betrieb/projekte', { name: 'Testfeier', ...ZEITEN, ...extra });
    assert.equal(r.status, 400, JSON.stringify(extra));
    return r.json.error;
  };
  assert.equal(await fehler({ name: '  ' }), 'Bitte einen Namen angeben.');
  assert.equal(await fehler({ name: 'x'.repeat(201) }), 'Der Name ist zu lang.');
  assert.equal(await fehler({ serviceVon: '2027-03-01T12:00:00.000Z' }), 'Bitte den Zeitplan vollständig und in der richtigen Reihenfolge angeben.');
  assert.equal(await fehler({ serviceBis: ZEITEN.serviceVon }), 'Bitte den Zeitplan vollständig und in der richtigen Reihenfolge angeben.');
  assert.equal(await fehler({ abbauBis: '' }), 'Bitte den Zeitplan vollständig und in der richtigen Reihenfolge angeben.');
  assert.equal(await fehler({ abbauBis: 'morgen' }), 'Bitte den Zeitplan vollständig und in der richtigen Reihenfolge angeben.');
  assert.equal(await fehler({ kundeId: 999999 }), 'Kunde nicht gefunden.');
  assert.equal(await fehler({ ortId: 999999 }), 'Ort nicht gefunden.');
  const fremd = P.db.prepare('SELECT id FROM bt_ansprechpartner WHERE rentman_id = 301').get().id;
  assert.equal(await fehler({ kundeId: kid(200), kundeApId: fremd }), 'Der Ansprechpartner gehört nicht zum Kunden.');
  assert.equal(await fehler({ ortId: kid(205), ortApId: fremd }), 'Der Ansprechpartner gehört nicht zum Ort.');
  assert.match(await fehler({ gaeste: -1 }), /Gäste/);
  assert.match(await fehler({ gaeste: 2.5 }), /Gäste/);
  assert.equal(await fehler({ anlass: 'x'.repeat(201) }), 'Der Anlass ist zu lang.');
  assert.equal(await fehler({ hinweise: 'x'.repeat(4001) }), 'Die Hinweise sind zu lang.');
  assert.equal(await fehler({ statusId: 999999 }), 'Status nicht gefunden.');
  // Gleiche Zeiten für Aufbau und Service sind erlaubt (ohne Aufbau)
  const id = await neuesProjekt({ serviceVon: ZEITEN.aufbauVon, abbauBis: ZEITEN.serviceBis });
  const d = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json;
  assert.deepEqual(d.zeitplan.map(z => z.abschnitt), ['Service']);
  await dev.call('DELETE', `/api/betrieb/projekte/${id}`);
});

test('importiertes Projekt ist schreibgeschützt', async () => {
  const gid = P.db.prepare('SELECT id FROM bt_projekt_gruppen WHERE projekt_id = ? ORDER BY id').get(pid(1)).id;
  const mid = P.db.prepare('SELECT id FROM bt_projekt_material WHERE projekt_id = ? ORDER BY id').get(pid(1)).id;
  for (const [m, url, body] of [
    ['PUT', `/api/betrieb/projekte/${pid(1)}`, { name: 'x', ...ZEITEN }],
    ['DELETE', `/api/betrieb/projekte/${pid(1)}`],
    ['POST', `/api/betrieb/projekte/${pid(1)}/gruppen`, { name: 'x' }],
    ['PUT', `/api/betrieb/projekt-gruppen/${gid}`, { name: 'x' }],
    ['DELETE', `/api/betrieb/projekt-gruppen/${gid}`],
    ['POST', `/api/betrieb/projekt-gruppen/${gid}/material`, { artikelId: aid(100), menge: 1 }],
    ['PUT', `/api/betrieb/projekt-material/${mid}`, { menge: 3 }],
    ['DELETE', `/api/betrieb/projekt-material/${mid}`],
  ]) {
    const r = await dev.call(m, url, body);
    assert.equal(r.status, 409, `${m} ${url}`);
    assert.equal(r.json.error, 'Importierte Daten sind schreibgeschützt.');
  }
});

test('Kopie übernimmt Kopf und Material, merkt sich das Original', async () => {
  const r = await dev.call('POST', `/api/betrieb/projekte/${pid(1)}/kopie`);
  assert.equal(r.status, 200);
  const k = (await dev.call('GET', `/api/betrieb/projekte/${r.json.id}`)).json;
  assert.equal(k.test, true);
  assert.equal(k.kopieVon, pid(1));
  assert.equal(k.rentmanUrl, null);
  assert.equal(k.kunde.name, 'Beispiel GmbH');
  assert.deepEqual(k.zeitplan.map(z => z.abschnitt), ['Aufbau', 'Service', 'Abbau']);
  assert.deepEqual(k.gruppen.map(g => g.name), ['Bar', 'Drinks']);
  const set = k.gruppen[0].positionen[0];
  assert.equal(set.name, 'Cocktailbar 4 Stunden');
  assert.deepEqual(set.kinder.map(x => x.menge), [2, 8]);
  const o = (await dev.call('GET', `/api/betrieb/projekte/${pid(1)}`)).json;
  const form = d => d.gruppen.map(g => [g.name, g.bemerkung, g.positionen.map(x => [x.name, x.menge, x.von, x.bis, x.kinder.map(c => [c.name, c.menge])])]);
  assert.deepEqual(form(k), form(o));
  assert.equal(k.ohneGruppe.length, o.ohneGruppe.length);
  const zeilen = P.db.prepare('SELECT preis_cent, rabatt, faktor, rentman_id FROM bt_projekt_material WHERE projekt_id = ?').all(r.json.id);
  assert.ok(zeilen.length > 0);
  assert.ok(zeilen.every(z => z.preis_cent === null && z.rentman_id === null));
  const kopf = P.db.prepare('SELECT herkunft, rentman_id, pruefwert, rentman_geaendert, material_gelesen_am FROM bt_projekte WHERE id = ?').get(r.json.id);
  assert.deepEqual({ ...kopf }, { herkunft: 'app', rentman_id: null, pruefwert: null, rentman_geaendert: null, material_gelesen_am: null });
  // Kopie einer Kopie zeigt weiter auf das importierte Original
  const k2 = (await dev.call('POST', `/api/betrieb/projekte/${r.json.id}/kopie`)).json.id;
  assert.equal((await dev.call('GET', `/api/betrieb/projekte/${k2}`)).json.kopieVon, pid(1));
  for (const id of [r.json.id, k2]) await dev.call('DELETE', `/api/betrieb/projekte/${id}`);
});

test('Set hinzufügen bringt den Inhalt mit, Menge ändern rechnet die Kinder um', async () => {
  const id = await neuesProjekt();
  const gid = (await dev.call('POST', `/api/betrieb/projekte/${id}/gruppen`, { name: 'Bar' })).json.id;
  const leer = await dev.call('POST', `/api/betrieb/projekt-gruppen/${gid}/material`, { artikelId: aid(104), menge: 0 });
  assert.equal(leer.status, 400);
  assert.equal(leer.json.error, 'Die Menge muss größer als 0 sein.');
  assert.equal((await dev.call('POST', `/api/betrieb/projekt-gruppen/${gid}/material`, { artikelId: 999999, menge: 1 })).status, 400);
  const mid = (await dev.call('POST', `/api/betrieb/projekt-gruppen/${gid}/material`, { artikelId: aid(104), menge: 2 })).json.id;
  let set = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json.gruppen[0].positionen[0];
  assert.equal(set.menge, 2);
  assert.deepEqual(set.kinder.map(k => [k.artikelId, k.menge]), [[aid(100), 2], [aid(102), 8]]);
  assert.equal((await dev.call('PUT', `/api/betrieb/projekt-material/${mid}`, { menge: 1 })).status, 200);
  set = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json.gruppen[0].positionen[0];
  assert.deepEqual(set.kinder.map(k => k.menge), [1, 4]);
  assert.equal((await dev.call('PUT', `/api/betrieb/projekt-material/${mid}`, { menge: -1 })).status, 400);
  assert.equal((await dev.call('DELETE', `/api/betrieb/projekt-material/${mid}`)).status, 200);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM bt_projekt_material WHERE projekt_id = ?').get(id).n, 0);
  await dev.call('DELETE', `/api/betrieb/projekte/${id}`);
});

test('Gruppe umbenennen und löschen entfernt ihre Positionen samt Kindern', async () => {
  const id = await neuesProjekt();
  const g1 = (await dev.call('POST', `/api/betrieb/projekte/${id}/gruppen`, { name: 'Bar' })).json.id;
  const g2 = (await dev.call('POST', `/api/betrieb/projekte/${id}/gruppen`, { name: 'Drinks' })).json.id;
  assert.equal((await dev.call('POST', `/api/betrieb/projekte/${id}/gruppen`, { name: ' ' })).status, 400);
  await dev.call('POST', `/api/betrieb/projekt-gruppen/${g1}/material`, { artikelId: aid(104), menge: 1 });
  await dev.call('POST', `/api/betrieb/projekt-gruppen/${g2}/material`, { artikelId: aid(101), menge: 5 });
  assert.equal((await dev.call('PUT', `/api/betrieb/projekt-gruppen/${g2}`, { name: 'Getränke' })).status, 200);
  assert.equal((await dev.call('DELETE', `/api/betrieb/projekt-gruppen/${g1}`)).status, 200);
  const d = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json;
  assert.deepEqual(d.gruppen.map(g => g.name), ['Getränke']);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM bt_projekt_material WHERE projekt_id = ?').get(id).n, 1);
  await dev.call('DELETE', `/api/betrieb/projekte/${id}`);
});

test('Detail sagt, ob der Status Material belegt', async (t) => {
  const listen = (await dev.call('GET', '/api/betrieb/projekte/listen')).json;
  const sid = name => listen.status.find(s => s.name === name).id;
  const id = await neuesProjekt();
  t.after(() => dev.call('DELETE', `/api/betrieb/projekte/${id}`));
  const belegt = async () => (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json.belegtMaterial;
  assert.equal(await belegt(), false, 'ohne Status');
  for (const [name, erwartet] of [['Anfrage', false], ['Option', true], ['Bestätigt', true], ['Annulliert', false]]) {
    const p = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json;
    const r = await dev.call('PUT', `/api/betrieb/projekte/${id}`, { name: p.name, ...ZEITEN, statusId: sid(name) });
    assert.equal(r.status, 200, r.text);
    assert.equal(await belegt(), erwartet, name);
  }
});

test('Überbuchung im Testprojekt bauen und erkennen', async (t) => {
  P.app.locals.betriebJetzt = new Date('2026-05-01T00:00:00Z');
  const listen = (await dev.call('GET', '/api/betrieb/projekte/listen')).json;
  const bestaetigt = listen.status.find(s => s.name === 'Bestätigt').id;
  const id = await neuesProjekt({ statusId: bestaetigt, aufbauVon: '2026-06-01T16:00:00.000Z', serviceVon: '2026-06-01T17:00:00.000Z',
    serviceBis: '2026-06-01T21:00:00.000Z', abbauBis: '2026-06-01T22:00:00.000Z' });
  t.after(async () => {
    await dev.call('DELETE', `/api/betrieb/projekte/${id}`);
    await dev.call('PUT', `/api/betrieb/artikel/${aid(100)}/anzahl`, { anzahl: null });
    P.app.locals.betriebJetzt = JETZT;
  });
  const gid = (await dev.call('POST', `/api/betrieb/projekte/${id}/gruppen`, { name: 'Bar' })).json.id;
  await dev.call('POST', `/api/betrieb/projekt-gruppen/${gid}/material`, { artikelId: aid(100), menge: 1 });
  assert.equal((await dev.call('PUT', `/api/betrieb/artikel/${aid(100)}/anzahl`, { anzahl: 1 })).status, 200);
  let d = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json;
  assert.equal(d.belegung[0].artikelId, aid(100));
  assert.equal(d.belegung[0].stufe, 'ueberbucht');
  let u = (await dev.call('GET', '/api/betrieb/ueberbuchungen')).json;
  assert.ok(u.some(x => x.projekte.some(p => p.id === pid(1))));
  assert.ok(u.every(x => x.projekte.every(p => p.id !== id && !p.test)));
  const liste = (await dev.call('GET', '/api/betrieb/projekte?filter=kommend')).json;
  assert.deepEqual(liste.projekte.find(p => p.id === pid(1)).warnung, { ueberbucht: 1, knapp: 0 });
  assert.ok(!('warnung' in (await dev.call('GET', '/api/betrieb/projekte?filter=test')).json.projekte[0]));
  assert.equal((await dev.call('GET', `/api/betrieb/projekte/${pid(1)}`)).json.belegung[0].stufe, 'ueberbucht');
  assert.equal((await dev.call('PUT', `/api/betrieb/artikel/${aid(100)}/anzahl`, { anzahl: 3 })).status, 200);
  u = (await dev.call('GET', '/api/betrieb/ueberbuchungen')).json;
  assert.deepEqual(u, []);
  d = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json;
  assert.equal(d.belegung[0].stufe, 'ueberbucht');
  assert.equal(d.belegung[0].fest, 4);
});

// Muss am Ende stehen: importiert mit einem späteren Datum, Projekt 2 fällt danach heraus.
test('Kopie überlebt das Löschen des Originals', async () => {
  const original = pid(2);
  const kopie = (await dev.call('POST', `/api/betrieb/projekte/${original}/kopie`)).json.id;
  assert.equal((await importieren(new Date('2029-06-01T12:00:00Z'))).ergebnis, 'ok');
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM bt_projekte WHERE id = ?').get(original).n, 0);
  const r = await dev.call('GET', `/api/betrieb/projekte/${kopie}`);
  assert.equal(r.status, 200);
  assert.equal(r.json.kopieVon, original);
  assert.equal((await dev.call('PUT', `/api/betrieb/projekte/${kopie}`, { name: 'Kopie bleibt', ...ZEITEN })).status, 200);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM bt_projekt_material WHERE projekt_id = ?').get(kopie).n, 1);
});

test('Verlauf: anlegen, ändern, Material, Kopie, Löschen', async () => {
  const id = await neuesProjekt({ name: 'Alt' });
  let d = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json;
  assert.deepEqual(d.verlauf.map(v => v.text), ['Testprojekt angelegt']);
  assert.equal(d.verlauf[0].wer, 'Entwickler Konto');
  assert.ok(d.verlauf[0].wann);
  assert.equal(d.angelegt.wer, 'Entwickler Konto');
  assert.equal(d.importiertAm, null);

  const body = { name: 'Neu', ...ZEITEN, gaeste: 80 };
  assert.equal((await dev.call('PUT', `/api/betrieb/projekte/${id}`, body)).status, 200);
  assert.equal((await dev.call('PUT', `/api/betrieb/projekte/${id}`, body)).status, 200); // ohne Änderung: kein Eintrag
  d = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json;
  assert.deepEqual(d.verlauf.map(v => v.text), ['Name: Alt → Neu', 'Gäste: leer → 80', 'Testprojekt angelegt']);

  await dev.call('PUT', `/api/betrieb/projekte/${id}`, { ...body, serviceBis: '2027-03-01T22:30:00.000Z', hinweise: 'Bitte klingeln' });
  d = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json;
  assert.deepEqual(d.verlauf.slice(0, 2).map(v => v.text), ['Ende Service: 01.03.2027 23:00 → 01.03.2027 23:30', 'Hinweise geändert']);

  const gid = (await dev.call('POST', `/api/betrieb/projekte/${id}/gruppen`, { name: 'Bar' })).json.id;
  await dev.call('PUT', `/api/betrieb/projekt-gruppen/${gid}`, { name: 'Theke' });
  const mid = (await dev.call('POST', `/api/betrieb/projekt-gruppen/${gid}/material`, { artikelId: aid(104), menge: 2 })).json.id;
  await dev.call('PUT', `/api/betrieb/projekt-material/${mid}`, { menge: 3 });
  await dev.call('DELETE', `/api/betrieb/projekt-material/${mid}`);
  await dev.call('DELETE', `/api/betrieb/projekt-gruppen/${gid}`);
  const name = P.db.prepare('SELECT name FROM bt_artikel WHERE id = ?').get(aid(104)).name;
  d = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json;
  assert.deepEqual(d.verlauf.slice(0, 6).map(v => v.text), [
    'Gruppe „Theke“ gelöscht', `${name} entfernt`, `Menge ${name}: 2 → 3`, `${name} hinzugefügt (Menge 2)`,
    'Gruppe „Bar“ in „Theke“ umbenannt', 'Gruppe „Bar“ hinzugefügt']);
  assert.ok(!JSON.stringify(d.verlauf).includes('€'));

  const kopie = (await dev.call('POST', `/api/betrieb/projekte/${id}/kopie`)).json.id;
  const k = (await dev.call('GET', `/api/betrieb/projekte/${kopie}`)).json;
  assert.deepEqual(k.verlauf.map(v => v.text), ['Als Kopie von „Neu“ angelegt']);
  const orig = (await dev.call('POST', `/api/betrieb/projekte/${pid(1)}/kopie`)).json.id;
  assert.deepEqual((await dev.call('GET', `/api/betrieb/projekte/${orig}`)).json.verlauf.map(v => v.text), ['Als Kopie von Nr. 1001 angelegt']);

  for (const x of [id, kopie, orig]) {
    await dev.call('DELETE', `/api/betrieb/projekte/${x}`);
    assert.equal(P.db.prepare('SELECT COUNT(*) n FROM bt_projekt_verlauf WHERE projekt_id = ?').get(x).n, 0);
  }
  const imp = (await dev.call('GET', `/api/betrieb/projekte/${pid(1)}`)).json;
  assert.deepEqual(imp.verlauf, []);
  assert.equal(imp.angelegt, null);
  assert.ok(imp.importiertAm);
});

test('Zumietung ist vorgesehen und wird mitkopiert', async () => {
  const cols = P.db.prepare('PRAGMA table_info(bt_projekt_material)').all().map(c => c.name);
  assert.ok(cols.includes('zugemietet') && cols.includes('lieferant'));
  const id = await neuesProjekt();
  const gid = (await dev.call('POST', `/api/betrieb/projekte/${id}/gruppen`, { name: 'Bar' })).json.id;
  const mid = (await dev.call('POST', `/api/betrieb/projekt-gruppen/${gid}/material`, { artikelId: aid(100), menge: 1 })).json.id;
  P.db.prepare("UPDATE bt_projekt_material SET zugemietet = 1, lieferant = 'Verleih Beispiel' WHERE id = ?").run(mid);
  const kopie = (await dev.call('POST', `/api/betrieb/projekte/${id}/kopie`)).json.id;
  const z = P.db.prepare('SELECT zugemietet, lieferant FROM bt_projekt_material WHERE projekt_id = ?').get(kopie);
  assert.deepEqual({ ...z }, { zugemietet: 1, lieferant: 'Verleih Beispiel' });
  for (const x of [id, kopie]) await dev.call('DELETE', `/api/betrieb/projekte/${x}`);
});

test('Was fehlt noch und Menge fehlt', async () => {
  const id = await neuesProjekt();
  let d = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json;
  assert.deepEqual(d.offen, [{ stufe: 'todo', text: 'Kunde fehlt' }, { stufe: 'todo', text: 'Ort fehlt' }, { stufe: 'todo', text: 'Kein Material' }]);
  assert.equal(d.verlauf.length, 1);

  const gid = (await dev.call('POST', `/api/betrieb/projekte/${id}/gruppen`, { name: 'Bar' })).json.id;
  const mid = (await dev.call('POST', `/api/betrieb/projekt-gruppen/${gid}/material`, { artikelId: aid(104), menge: 2 })).json.id;
  const kinder = P.db.prepare('SELECT id FROM bt_projekt_material WHERE eltern_id = ? ORDER BY id').all(mid).map(r => r.id);
  P.db.prepare('UPDATE bt_projekt_material SET menge = 0, menge_gesamt = 0 WHERE id = ?').run(kinder[0]);
  d = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json;
  let set = d.gruppen[0].positionen[0];
  assert.equal(set.mengeFehlt, false);
  assert.deepEqual(set.kinder.map(k => k.mengeFehlt), [true, false]);
  assert.ok(d.offen.some(o => o.text === '1 Position ohne Menge'));
  assert.ok(!d.offen.some(o => o.text === 'Kein Material'));

  // Set selbst ohne Menge: nur das Set trägt das Schild, nicht jede Zutat.
  P.db.prepare('UPDATE bt_projekt_material SET menge = 0, menge_gesamt = 0 WHERE id = ? OR eltern_id = ?').run(mid, mid);
  d = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json;
  set = d.gruppen[0].positionen[0];
  assert.equal(set.mengeFehlt, true);
  assert.deepEqual(set.kinder.map(k => k.mengeFehlt), [false, false]);
  assert.ok(d.offen.some(o => o.text === '1 Position ohne Menge'));
  await dev.call('DELETE', `/api/betrieb/projekte/${id}`);

  const imp = (await dev.call('GET', `/api/betrieb/projekte/${pid(1)}`)).json;
  assert.ok(!imp.offen.some(o => ['Kunde fehlt', 'Ort fehlt', 'Kein Material', 'Zeitplan unvollständig'].includes(o.text)));
});

test('offenePunkte: Reihenfolge, Zeitplan, knapp und überbucht', () => {
  const { offenePunkte } = require('../modules/betrieb/projekte');
  const p = { kunde: null, ort: { id: 1 }, planVon: 'x', nutzungVon: null, nutzungBis: 'x', planBis: 'x', gruppen: [], ohneGruppe: [{ menge: 1, kinder: [] }] };
  const belegung = [
    { artikelId: 1, stufe: 'knapp' }, { artikelId: 2, stufe: 'ueberbucht' }, { artikelId: 2, stufe: 'knapp' },
    { artikelId: 3, stufe: 'ueberbucht' }, { artikelId: 3, stufe: 'ueberbucht' },
  ];
  assert.deepEqual(offenePunkte(p, belegung), [
    { stufe: 'open', text: '2 Artikel überbucht' }, { stufe: 'todo', text: 'Kunde fehlt' },
    { stufe: 'todo', text: 'Zeitplan unvollständig' }, { stufe: 'todo', text: '1 Artikel knapp' },
  ]);
});

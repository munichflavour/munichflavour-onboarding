const test = require('node:test');
const assert = require('node:assert/strict');
const { setup: baseSetup } = require('./helpers');
const { extractCateringBlocks } = require('../modules/catering/rentman');
const { normName, suggest, similarity } = require('../modules/catering/match');

// Jede Zutat und Garnitur braucht einen Lieferanten: setup() legt "Testlieferant" mit der ID 1 an
const setup = async () => { const t = await baseSetup(); await t.admin('POST', '/api/catering/suppliers', { name: 'Testlieferant' }); return t; };
const zutat = (qty, step = '100', name = 'Schweizer Wurstsalat') => [{ name, qtyPerPortion: qty, unit: 'g', packSize: step, supplierId: 1 }];
const dish = (over = {}) => ({ name: 'Schweizer Wurstsalat', ingredients: zutat('40'), garnish: [{ name: 'Radieschen', qtyPerGlass: '0,5', unit: 'stk', supplierId: 1 }], ...over });

test('Berechtigungen: Speisen und Bestellungen nur für Admins', async () => {
  const t = await setup();
  try {
    for (const p of ['/api/catering/dishes', '/api/catering/orders']) {
      assert.equal((await t.anon('GET', p)).status, 403, p);
      assert.equal((await t.employee('GET', p)).status, 403, p);
      assert.equal((await t.admin('GET', p)).status, 200, p);
    }
    assert.equal((await t.employee('POST', '/api/catering/orders', { name: 'x' })).status, 403);
    assert.equal((await t.employee('POST', '/api/catering/dishes/import-example')).status, 403);
    const o = (await t.admin('POST', '/api/catering/orders', { name: 'Test' })).json;
    assert.equal((await t.employee('GET', `/api/catering/orders/${o.id}/pdf`)).status, 403);
    assert.equal((await t.anon('GET', `/api/catering/orders/${o.id}/pdf`)).status, 403);
  } finally { t.close(); }
});

test('Speisen: anlegen, Duplikat, Prüfungen, Konflikt bei paralleler Bearbeitung', async () => {
  const t = await setup();
  try {
    const d = await t.admin('POST', '/api/catering/dishes', dish());
    assert.equal(d.status, 200);
    assert.equal(d.json.garnish[0].qtyPerGlass, '0.5');                       // Komma wird normalisiert
    assert.equal((await t.admin('POST', '/api/catering/dishes', dish({ name: 'schweizer wurstsalat' }))).status, 409);
    assert.equal((await t.admin('POST', '/api/catering/dishes', dish({ name: 'X', ingredients: zutat('0') }))).status, 400);
    assert.equal((await t.admin('POST', '/api/catering/dishes', dish({ name: 'X', ingredients: zutat('abc') }))).status, 400);
    assert.equal((await t.admin('POST', '/api/catering/dishes', dish({ name: 'X', ingredients: [] }))).status, 400);      // mindestens eine Zutat
    assert.equal((await t.admin('POST', '/api/catering/dishes', dish({ name: 'X', category: 'pizza' }))).status, 400);
    assert.equal((await t.admin('POST', '/api/catering/dishes', dish({ name: 'X', garnish: [{ name: '', unit: 'stk' }] }))).status, 400);
    const a = await t.admin('PUT', `/api/catering/dishes/${d.json.id}`, { ...dish({ ingredients: zutat('45') }), rev: d.json.rev });
    assert.equal(a.status, 200);
    const stale = await t.admin('PUT', `/api/catering/dishes/${d.json.id}`, { ...dish({ ingredients: zutat('99') }), rev: d.json.rev });
    assert.equal(stale.status, 409);
    assert.equal((await t.admin('GET', `/api/catering/dishes/${d.json.id}`)).json.ingredients[0].qtyPerPortion, '45');
  } finally { t.close(); }
});

test('Beispielkatalog (Kugler) wird nur auf Knopfdruck und nur einmal angelegt', async () => {
  const t = await setup();
  try {
    assert.equal((await t.admin('GET', '/api/catering/dishes')).json.length, 0);       // nichts vorbelegt
    const first = await t.admin('POST', '/api/catering/dishes/import-example');
    assert.equal(first.json.created.length, 5);
    assert.equal((await t.admin('POST', '/api/catering/dishes/import-example')).json.created.length, 0);
    const dishes = (await t.admin('GET', '/api/catering/dishes')).json;
    const penne = dishes.find(d => d.name === 'Penne "Rucola"');
    assert.equal(penne.ingredients.length, 1);
    assert.equal(penne.ingredients[0].qtyPerPortion, '58');
    assert.equal(penne.ingredients[0].packSize, '1000');
    assert.equal(penne.ingredients[0].articleNo, '360');
    assert.equal(penne.ingredients[0].supplierName, 'Kugler');
    assert.equal(penne.missingSupplier, true);                                           // Garnitur (Rucola, Tomate) hat noch keinen Lieferanten
    assert.equal(penne.garnish.find(g => g.name === 'Rucola').qtyPerGlass, null);      // unbekannte Menge bleibt offen
  } finally { t.close(); }
});

test('Mit dem Kugler-Katalog ergeben sich genau die Mengen der Bestellübersicht vom 20.10.', async () => {
  const t = await setup();
  try {
    await t.admin('POST', '/api/catering/dishes/import-example');
    const dishes = (await t.admin('GET', '/api/catering/dishes')).json;
    const byName = n => dishes.find(d => d.name === n).id;
    const plan = [['Wurstsalat "Schweizer Art"', 22, 900], ['Pikanter Couscous-Salat', 19, 1000], ['Gambas "Coco-Ginger"', 26, 1000],
      ['Penne "Rucola"', 34, 2000], ['Kartoffel-Gurken-Salat', 29, 1500]];
    const o = (await t.admin('POST', '/api/catering/orders', { name: 'Hausbau (Testdaten)', guests: 50, glassesPerPerson: '2,6' })).json;
    const saved = (await t.admin('PUT', `/api/catering/orders/${o.id}`, { name: o.name, guests: '50', glassesPerPerson: '2.6', rev: o.rev,
      lines: plan.map(([n, g]) => ({ rentmanName: n, dishId: byName(n), glasses: String(g) })) })).json;
    assert.deepEqual(plan.map(p => Number(saved.computed.shopping.find(s => s.name === p[0]).qty)), plan.map(p => p[2]));
    assert.equal(saved.computed.totalGlasses, '130');
    assert.equal(saved.computed.warnings.filter(w => w.code === 'summe').length, 0);
    // Rucola und Dill sind offen: Bestellung bleibt unvollständig, Artikelnummern stehen in der Einkaufsliste
    assert.equal(saved.computed.complete, false);
    assert.equal(saved.computed.shopping.find(s => s.name === 'Penne "Rucola"').articleNo, '360');
    assert.equal(saved.computed.shopping.find(s => s.name === 'Radieschen').qty, '11');
    assert.equal(saved.computed.shopping.find(s => s.name === 'Mini-Fleischpflanzerl am Spieß').qty, '29');   // 1 pro Glas, 29 Gläser
  } finally { t.close(); }
});

test('Bestellung: Rechnung, Persistenz und bestätigte Zuordnung für künftige Importe', async () => {
  const t = await setup();
  try {
    const wurst = (await t.admin('POST', '/api/catering/dishes', dish())).json;
    const created = await t.admin('POST', '/api/catering/orders', { name: 'Hausbau (Testdaten)', rentmanProjectId: '3013', guests: 50, guestsSource: 'Block "Speisen im Weckglas" (Menge 50)',
      glassesPerPerson: '2,6', lines: [{ rentmanRowId: '1', rentmanName: 'Wurstsalat "Schweizer Art"', blockName: 'Speisen im Weckglas' }] });
    assert.equal(created.status, 200);
    let o = created.json;
    assert.equal(o.lines[0].dishId, null);                                            // noch nichts bestätigt
    assert.equal(o.computed.complete, false);
    assert.equal(o.lines[0].suggestion.dishId, wurst.id);                             // nur ein Vorschlag
    // Benutzer ordnet zu und gibt 22 Gläser an
    const saved = await t.admin('PUT', `/api/catering/orders/${o.id}`, { name: o.name, guests: '50', guestsSource: o.guestsSource, glassesPerPerson: '2.6', rev: o.rev,
      lines: [{ rentmanRowId: '1', rentmanName: 'Wurstsalat "Schweizer Art"', blockName: 'Speisen im Weckglas', dishId: wurst.id, glasses: '22' }] });
    assert.equal(saved.status, 200);
    o = saved.json;
    assert.equal(o.computed.shopping.find(s => s.kind === 'zutat').qty, '900');
    assert.equal(o.computed.shopping.find(s => s.name === 'Radieschen').qty, '11');
    // Persistenz: erneutes Laden liefert denselben Stand
    const again = (await t.admin('GET', `/api/catering/orders/${o.id}`)).json;
    assert.equal(again.lines[0].glasses, '22');
    assert.equal(again.computed.shopping.find(s => s.kind === 'zutat').qty, '900');
    // zweite Bestellung mit derselben Rentman-Zeile: bestätigte Zuordnung greift automatisch
    const next = (await t.admin('POST', '/api/catering/orders', { name: 'Anderes Projekt', lines: [{ rentmanName: 'Wurstsalat "Schweizer Art"' }] })).json;
    assert.equal(next.lines[0].dishId, wurst.id);
  } finally { t.close(); }
});

test('Bestellung: veralteter Stand wird nicht überschrieben, Eingaben werden geprüft', async () => {
  const t = await setup();
  try {
    const o = (await t.admin('POST', '/api/catering/orders', { name: 'Test', guests: 10, glassesPerPerson: 2 })).json;
    const body = { name: 'Test', guests: '10', glassesPerPerson: '2', rev: o.rev, lines: [] };
    assert.equal((await t.admin('PUT', `/api/catering/orders/${o.id}`, body)).status, 200);
    assert.equal((await t.admin('PUT', `/api/catering/orders/${o.id}`, { ...body, guests: '99' })).status, 409);   // gleicher alter rev
    const fresh = (await t.admin('GET', `/api/catering/orders/${o.id}`)).json;
    const base = { ...body, rev: fresh.rev };
    assert.equal((await t.admin('PUT', `/api/catering/orders/${o.id}`, { ...base, guests: '12,5' })).status, 400);
    assert.equal((await t.admin('PUT', `/api/catering/orders/${o.id}`, { ...base, glassesPerPerson: '0' })).status, 400);
    assert.equal((await t.admin('PUT', `/api/catering/orders/${o.id}`, { ...base, lines: [{ glasses: '2,5' }] })).status, 400);
    assert.equal((await t.admin('PUT', `/api/catering/orders/${o.id}`, { ...base, lines: [{ glasses: '3', dishId: 999 }] })).status, 400);
    assert.equal((await t.admin('POST', '/api/catering/orders', { name: '' })).status, 400);
  } finally { t.close(); }
});

test('Doppelte offene Bestellung für dasselbe Rentman-Projekt wird verhindert', async () => {
  const t = await setup();
  try {
    const a = await t.admin('POST', '/api/catering/orders', { name: 'A', rentmanProjectId: '42' });
    const b = await t.admin('POST', '/api/catering/orders', { name: 'B', rentmanProjectId: '42' });
    assert.equal(a.status, 200);
    assert.equal(b.status, 409);
    assert.equal(b.json.openOrderId, a.json.id);
  } finally { t.close(); }
});

test('Abschließen nur vollständig; danach eingefroren und gegen Änderungen an Speisen geschützt', async () => {
  const t = await setup();
  try {
    const d = (await t.admin('POST', '/api/catering/dishes', dish({ garnish: [] }))).json;
    const o = (await t.admin('POST', '/api/catering/orders', { name: 'Final', guests: 10, glassesPerPerson: 2 })).json;
    const put = lines => t.admin('PUT', `/api/catering/orders/${o.id}`, { name: 'Final', guests: '10', glassesPerPerson: '2', rev: o.rev, lines });
    const incomplete = await t.admin('POST', `/api/catering/orders/${o.id}/finalize`, { rev: o.rev });
    assert.equal(incomplete.status, 400);                                               // keine Zeilen = unvollständig
    const saved = (await put([{ rentmanName: 'Wurstsalat', dishId: d.id, glasses: '20' }])).json;
    const fin = await t.admin('POST', `/api/catering/orders/${o.id}/finalize`, { rev: saved.rev });
    assert.equal(fin.status, 200);
    assert.equal(fin.json.status, 'abgeschlossen');
    assert.equal(fin.json.computed.shopping.find(x => x.kind === 'zutat').qty, '800');
    // Speise wird später geändert: abgeschlossene Bestellung bleibt unverändert
    await t.admin('PUT', `/api/catering/dishes/${d.id}`, { ...dish({ garnish: [], ingredients: zutat('100') }), rev: d.rev });
    assert.equal((await t.admin('GET', `/api/catering/orders/${o.id}`)).json.computed.shopping.find(x => x.kind === 'zutat').qty, '800');
    // keine Änderung und kein Löschen im abgeschlossenen Zustand
    assert.equal((await t.admin('PUT', `/api/catering/orders/${o.id}`, { name: 'x', guests: '1', glassesPerPerson: '1', rev: fin.json.rev, lines: [] })).status, 409);
    assert.equal((await t.admin('DELETE', `/api/catering/orders/${o.id}`)).status, 409);
    const reopened = await t.admin('POST', `/api/catering/orders/${o.id}/reopen`);
    assert.equal(reopened.json.status, 'entwurf');
    assert.equal(reopened.json.computed.shopping.find(x => x.kind === 'zutat').qty, '2000');                   // wieder live mit neuer Füllmenge
  } finally { t.close(); }
});

test('PDF: Bestellübersicht und Einkaufsliste, mehrseitig, unvollständig gekennzeichnet', async () => {
  const t = await setup();
  try {
    // 60 verschiedene Speisen, damit die Liste über mehrere Seiten läuft (gleiche Artikel würden zusammengefasst)
    const lines = [];
    for (let i = 1; i <= 60; i++) {
      const d = (await t.admin('POST', '/api/catering/dishes', dish({ name: `Speise Nummer ${i} mit längerem Namen`, ingredients: zutat('40', '100', `Zutat Nummer ${i} mit längerem Namen`),
        garnish: [{ name: `Garnitur Nummer ${i}`, qtyPerGlass: '1', unit: 'stk', supplierId: 1 }] }))).json;
      lines.push({ rentmanName: `Speise Nummer ${i} mit längerem Namen`, dishId: d.id, glasses: String(i) });
    }
    const o = (await t.admin('POST', '/api/catering/orders', { name: 'Großes Projekt (Testdaten)', guests: 100, glassesPerPerson: 2.6, number: '9999' })).json;
    await t.admin('PUT', `/api/catering/orders/${o.id}`, { name: o.name, number: '9999', guests: '100', glassesPerPerson: '2.6', rev: o.rev, lines });
    for (const q of ['', '?type=einkauf', '?type=bestellung']) {          // es gibt nur noch die eine Einkaufsliste, der alte Parameter ist ohne Wirkung
      const res = await t.admin('GET', `/api/catering/orders/${o.id}/pdf${q}`, undefined, true);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /application\/pdf/);
      assert.match(res.headers.get('content-disposition'), /Einkaufsliste_/);
      assert.equal(res.buffer.subarray(0, 5).toString(), '%PDF-');
      const pages = (res.buffer.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
      assert.ok(pages >= 2, `60 Zeilen müssen auf mehrere Seiten umbrechen (Seiten: ${pages})`);
    }
    // leere Bestellung (unvollständig) liefert trotzdem ein PDF, das als unvollständig gekennzeichnet ist
    const empty = (await t.admin('POST', '/api/catering/orders', { name: 'Leer' })).json;
    assert.equal((await t.admin('GET', `/api/catering/orders/${empty.id}/pdf`, undefined, true)).status, 200);
    assert.equal((await t.admin('GET', '/api/catering/orders/99999/pdf', undefined, true)).status, 404);
  } finally { t.close(); }
});

test('Ohne Rentman-Token meldet die API das verständlich', async () => {
  const t = await setup();
  const saved = { a: process.env.RENTMAN_API, b: process.env.rentman_api };
  delete process.env.RENTMAN_API; delete process.env.rentman_api;
  try {
    const res = await t.admin('GET', '/api/catering/orders/rentman/3013');
    assert.equal(res.status, 503);
    assert.match(res.json.error, /nicht angebunden/);
  } finally { if (saved.a) process.env.RENTMAN_API = saved.a; if (saved.b) process.env.rentman_api = saved.b; t.close(); }
});

// ---- Rentman-Struktur (synthetisches Beispiel, kein echter Kundendatensatz) ----
const GROUPS = [{ id: 1, name: 'Auftragspauschale' }, { id: 2, name: 'Catering' }];
const ROW = (id, parent, group, quantity, name, remark = '') => ({ id, parent: parent ? `/projectequipment/${parent}` : null,
  equipment_group: `/projectequipmentgroup/${group}`, quantity, name, external_remark: remark, equipment: `/equipment/${id}` });
const ROWS = [
  ROW(10, null, 1, 1, 'Pauschale Service'),
  ROW(11, 10, 1, 1, 'Mülleimer'),
  ROW(20, null, 2, 50, 'Speisen im Weckglas:', '<p>Pauschale pro&nbsp;Person</p>'),
  ROW(21, 20, 2, 0, '- Beispielsalat A'),
  ROW(22, 21, 2, 0, 'Brot'),
  ROW(23, 20, 2, 0, 'Beispielsalat "B"'),
  ROW(30, null, 2, 50, 'Brotzeit Spezialitäten'),
  ROW(31, 30, 2, 0, 'Beispielbrot'),
  ROW(40, null, 2, 0, 'Leerer Block ohne Menge'),
];

test('Rentman: Blöcke mit Menge und Speisen direkt darunter, Bestandteile und Nicht-Essen bleiben draußen', () => {
  const blocks = extractCateringBlocks(ROWS, GROUPS);
  assert.deepEqual(blocks.map(b => [b.name, b.quantity, b.dishes.length]), [['Speisen im Weckglas:', '50', 2], ['Brotzeit Spezialitäten', '50', 1]]);
  assert.equal(blocks[0].remark, 'Pauschale pro Person');                              // HTML entfernt
  assert.deepEqual(blocks[0].dishes.map(d => d.name), ['- Beispielsalat A', 'Beispielsalat "B"']);
  assert.ok(!blocks.some(b => b.name.includes('Mülleimer')));
});

test('Namensabgleich: nur Vorschläge, Normalisierung ohne Anführungszeichen und Strich', () => {
  assert.equal(normName('- Wurstsalat "Schweizer Art"'), 'wurstsalat schweizer art');
  assert.equal(normName('  Gambas „Coco-Ginger“ '), 'gambas coco ginger');
  const dishes = [{ id: 1, name: 'Schweizer Wurstsalat' }, { id: 2, name: 'Garnelen Coco Ginger' }, { id: 3, name: 'Penne Rucola' }];
  assert.equal(suggest('Wurstsalat "Schweizer Art"', dishes).dishId, 1);
  assert.equal(suggest('Gambas "Coco-Ginger"', dishes).dishId, 2);
  assert.equal(suggest('Völlig anderes Gericht', dishes), null);
  assert.ok(similarity('Penne Rucola', 'Penne "Rucola"') > 0.9);
});

// ---- Manuelle Garnitur-Menge (API) ----
async function orderWithDill(t) {
  await t.admin('POST', '/api/catering/dishes/import-example');
  const dishes = (await t.admin('GET', '/api/catering/dishes')).json;
  let gambas = dishes.find(d => d.name === 'Gambas "Coco-Ginger"');
  // Der Beispielkatalog legt die Garnitur ohne Lieferant an; ohne Lieferant wäre die Bestellung nicht vollständig
  const kugler = gambas.ingredients[0].supplierId;
  gambas = (await t.admin('PUT', `/api/catering/dishes/${gambas.id}`, { ...gambas, garnish: gambas.garnish.map(g => ({ ...g, supplierId: kugler })) })).json;
  const o = (await t.admin('POST', '/api/catering/orders', { name: 'Garnitur (Testdaten)', guests: 10, glassesPerPerson: 2 })).json;
  const saved = (await t.admin('PUT', `/api/catering/orders/${o.id}`, { name: o.name, guests: '10', glassesPerPerson: '2', rev: o.rev,
    lines: [{ rentmanName: 'Gambas', dishId: gambas.id, glasses: '20' }] })).json;
  return { gambas, order: saved };
}

test('Garnitur-Menge manuell festlegen: wirkt im Ergebnis, bleibt gespeichert und macht die Bestellung vollständig', async () => {
  const t = await setup();
  try {
    const { order } = await orderWithDill(t);
    assert.equal(order.computed.complete, false);                                     // Dill offen
    const key = order.computed.shopping.find(s => s.name === 'Dill').key;
    const r = await t.admin('POST', `/api/catering/orders/${order.id}/garnish-override`, { rev: order.rev, key, qty: '1,5', unit: 'stk', note: '1 Bund' });
    assert.equal(r.status, 200);
    const dill = r.json.computed.shopping.find(s => s.name === 'Dill');
    assert.equal(dill.qty, '1.5');
    assert.equal(dill.overridden, true);
    assert.equal(r.json.computed.complete, true);
    // Persistenz
    const again = (await t.admin('GET', `/api/catering/orders/${order.id}`)).json;
    assert.equal(again.garnishOverrides.length, 1);
    assert.equal(again.computed.shopping.find(s => s.name === 'Dill').overrideNote, '1 Bund');
    // Abschließen und Wieder öffnen behalten die Überschreibung
    const fin = await t.admin('POST', `/api/catering/orders/${order.id}/finalize`, { rev: again.rev });
    assert.equal(fin.status, 200);
    assert.equal(fin.json.computed.shopping.find(s => s.name === 'Dill').qty, '1.5');
    const re = await t.admin('POST', `/api/catering/orders/${order.id}/reopen`);
    assert.equal(re.json.computed.shopping.find(s => s.name === 'Dill').qty, '1.5');
    // Zurücksetzen: Menge ist wieder offen
    const reset = await t.admin('POST', `/api/catering/orders/${order.id}/garnish-override`, { rev: re.json.rev, key, qty: null });
    assert.equal(reset.json.computed.shopping.find(s => s.name === 'Dill').qty, null);
    assert.equal(reset.json.computed.complete, false);
    // Protokoll
    const log = (await t.admin('GET', `/api/catering/audit?entity=bestellung&id=${order.id}`)).json;
    assert.ok(log.some(l => l.action === 'Garnitur-Menge manuell festgelegt'));
  } finally { t.close(); }
});

test('Garnitur-Menge: Rechte, Prüfungen, Konflikt und gesperrter Zustand', async () => {
  const t = await setup();
  try {
    const { order } = await orderWithDill(t);
    const key = order.computed.shopping.find(s => s.name === 'Dill').key;
    const url = `/api/catering/orders/${order.id}/garnish-override`;
    assert.equal((await t.employee('POST', url, { rev: order.rev, key, qty: '1', unit: 'stk' })).status, 403);
    assert.equal((await t.anon('POST', url, { rev: order.rev, key, qty: '1', unit: 'stk' })).status, 403);
    assert.equal((await t.admin('POST', url, { rev: order.rev, key, qty: '0', unit: 'stk' })).status, 400);
    assert.equal((await t.admin('POST', url, { rev: order.rev, key, qty: '-2', unit: 'stk' })).status, 400);
    assert.equal((await t.admin('POST', url, { rev: order.rev, key, qty: 'viel', unit: 'stk' })).status, 400);
    assert.equal((await t.admin('POST', url, { rev: order.rev, key, qty: '1', unit: 'eimer' })).status, 400);
    assert.equal((await t.admin('POST', url, { rev: order.rev, key: 'gibtsnicht|g', qty: '1', unit: 'g' })).status, 400);
    const ok = await t.admin('POST', url, { rev: order.rev, key, qty: '1', unit: 'stk' });
    assert.equal(ok.status, 200);
    assert.equal((await t.admin('POST', url, { rev: order.rev, key, qty: '2', unit: 'stk' })).status, 409);   // veralteter Stand
    const fin = await t.admin('POST', `/api/catering/orders/${order.id}/finalize`, { rev: ok.json.rev });
    assert.equal((await t.admin('POST', url, { rev: fin.json.rev, key, qty: '3', unit: 'stk' })).status, 409);   // abgeschlossen
  } finally { t.close(); }
});

test('PDF mit manueller Garnitur-Menge: kein "offen" mehr, Hinweis "manuell festgelegt"', async () => {
  const t = await setup();
  try {
    const { order } = await orderWithDill(t);
    const key = order.computed.shopping.find(s => s.name === 'Dill').key;
    const r = await t.admin('POST', `/api/catering/orders/${order.id}/garnish-override`, { rev: order.rev, key, qty: '1', unit: 'stk', note: '1 Bund' });
    const res = await t.admin('GET', `/api/catering/orders/${order.id}/pdf`, undefined, true);
    assert.equal(res.status, 200);
    assert.equal(res.buffer.subarray(0, 5).toString(), '%PDF-');
    assert.equal(r.json.computed.warnings.filter(w => w.code === 'garnitur').length, 0);
  } finally { t.close(); }
});

test('Rentman-Token wird unabhängig von der Schreibweise des Variablennamens erkannt', () => {
  const rentman = require('../modules/catering/rentman');
  const saved = {};
  for (const k of Object.keys(process.env)) if (k.toUpperCase() === 'RENTMAN_API') { saved[k] = process.env[k]; delete process.env[k]; }
  try {
    assert.equal(rentman.isConfigured(), false);
    for (const name of ['RENTMAN_API', 'rentman_api', 'Rentman_api', 'Rentman_Api']) {
      process.env[name] = 'geheim';
      assert.equal(rentman.isConfigured(), true, name);
      delete process.env[name];
    }
    assert.equal(rentman.isConfigured(), false);
  } finally { Object.assign(process.env, saved); }
});

// ---- Automatische Zuordnung der Rentman-Speisen ----
const { autoMatch } = require('../modules/catering/match');

test('autoMatch: gleicher Name oder eindeutig vorangestellter Katalogname, sonst nichts', () => {
  const dishes = [{ id: 1, name: 'Wurstsalat "Schweizer Art"' }, { id: 2, name: 'Penne "Rucola"' }, { id: 3, name: 'Kartoffel-Gurken-Salat' }, { id: 4, name: 'Penne' }];
  assert.equal(autoMatch('Wurstsalat "Schweizer Art"', dishes).id, 1);
  assert.equal(autoMatch('- Penne "Rucola"', dishes).id, 2);                       // führender Strich und Anführungszeichen egal
  assert.equal(autoMatch('- Kartoffel-Gurken-Salat mit Fleischpflanzerl', dishes).id, 3);   // Katalogname steht vorn
  assert.equal(autoMatch('Penne "Rucola" XL', dishes), null);                      // "Penne" und "Penne Rucola" passen: uneindeutig
  assert.equal(autoMatch('Gambas "Coco-Ginger"', dishes), null);                   // nicht im Katalog
  assert.equal(autoMatch('', dishes), null);
  assert.equal(autoMatch('Pennetta', [{ id: 4, name: 'Penne' }]), null);           // nur ganze Wörter zählen
  assert.equal(autoMatch('Salat', [{ id: 1, name: 'Salat A' }, { id: 2, name: 'Salat A' }]), null);
});

const RENTMAN_LINES = ['Wurstsalat "Schweizer Art"', '- Penne "Rucola"', '- Kartoffel-Gurken-Salat mit Fleischpflanzerl', '- Pikanter Couscous-Salat', '- Gambas "Coco-Ginger"', '- Völlig unbekanntes Gericht']
  .map((n, i) => ({ rentmanRowId: String(i + 1), rentmanName: n, blockName: 'Speisen im Weckglas:' }));

test('Neue Bestellung aus Rentman: Speisen werden direkt zugeordnet, Unbekanntes bleibt offen', async () => {
  const t = await setup();
  try {
    await t.admin('POST', '/api/catering/dishes/import-example');
    const o = (await t.admin('POST', '/api/catering/orders', { name: 'Auto (Testdaten)', guests: 50, glassesPerPerson: '2,6', lines: RENTMAN_LINES })).json;
    assert.deepEqual(o.lines.map(l => l.dish && l.dish.name), ['Wurstsalat "Schweizer Art"', 'Penne "Rucola"', 'Kartoffel-Gurken-Salat', 'Pikanter Couscous-Salat', 'Gambas "Coco-Ginger"', null]);
    assert.equal(o.lines[5].dishId, null);                                           // unbekannte Speise nicht erraten
    assert.equal(o.lines[5].suggestion, null);
    // die Zuordnung ist gespeichert (bestätigter Name) und gilt auch für die nächste Bestellung
    const next = (await t.admin('POST', '/api/catering/orders', { name: 'Zweite', lines: [RENTMAN_LINES[2]] })).json;
    assert.equal(next.lines[0].dish.name, 'Kartoffel-Gurken-Salat');
  } finally { t.close(); }
});

test('Bestellung ohne Zuordnung (älterer Stand): eindeutige Treffer sind als auto gekennzeichnet, unklare nur als Vorschlag', async () => {
  const t = await setup();
  try {
    // Bestellung entsteht, bevor der Katalog existiert: nichts zuordenbar
    const o = (await t.admin('POST', '/api/catering/orders', { name: 'Alt', lines: RENTMAN_LINES.slice(0, 2) })).json;
    assert.equal(o.lines[0].dishId, null);
    await t.admin('POST', '/api/catering/dishes/import-example');
    const again = (await t.admin('GET', `/api/catering/orders/${o.id}`)).json;
    assert.equal(again.lines[0].suggestion.auto, true);
    assert.equal(again.lines[0].suggestion.name, 'Wurstsalat "Schweizer Art"');
    // Der Benutzer (bzw. die Oberfläche) übernimmt: speichern ordnet zu
    const put = await t.admin('PUT', `/api/catering/orders/${o.id}`, { name: o.name, rev: again.rev,
      lines: again.lines.map(l => ({ rentmanName: l.rentmanName, rentmanRowId: l.rentmanRowId, blockName: l.blockName, dishId: l.suggestion.dishId, glasses: '10' })) });
    assert.equal(put.status, 200);
    assert.ok(put.json.lines.every(l => l.dish));
  } finally { t.close(); }
});

test('Änderung der Auswahl durch den Benutzer überschreibt die automatische Zuordnung', async () => {
  const t = await setup();
  try {
    await t.admin('POST', '/api/catering/dishes/import-example');
    const dishes = (await t.admin('GET', '/api/catering/dishes')).json;
    const penne = dishes.find(d => d.name === 'Penne "Rucola"');
    const couscous = dishes.find(d => d.name === 'Pikanter Couscous-Salat');
    const o = (await t.admin('POST', '/api/catering/orders', { name: 'Wechsel', lines: [RENTMAN_LINES[1]] })).json;
    assert.equal(o.lines[0].dishId, penne.id);
    const put = (await t.admin('PUT', `/api/catering/orders/${o.id}`, { name: o.name, rev: o.rev,
      lines: [{ rentmanName: RENTMAN_LINES[1].rentmanName, rentmanRowId: '2', blockName: 'x', dishId: couscous.id, glasses: '5' }] })).json;
    assert.equal(put.lines[0].dishId, couscous.id);
    const next = (await t.admin('POST', '/api/catering/orders', { name: 'Danach', lines: [RENTMAN_LINES[1]] })).json;
    assert.equal(next.lines[0].dishId, couscous.id);                                 // die letzte Entscheidung des Benutzers gilt
  } finally { t.close(); }
});

// ---- Einkaufsliste nach Lieferanten ----
test('Garnitur mit Lieferant: Lieferant wird gespeichert und die Einkaufsliste danach aufgeteilt', async () => {
  const t = await setup();
  try {
    const eigener = (await t.admin('POST', '/api/catering/suppliers', { name: 'Testlieferant' })).json;
    const markt = (await t.admin('POST', '/api/catering/suppliers', { name: 'Großmarkt' })).json;
    const body = { name: 'Wurstsalat', ingredients: [{ name: 'Wurstsalat', qtyPerPortion: '40', unit: 'g', packSize: '900', articleNo: '3271', supplierId: eigener.id }],
      garnish: [{ name: 'Radieschen', qtyPerGlass: '0,5', unit: 'stk', supplierId: markt.id }, { name: 'Dill', qtyPerGlass: '2', unit: 'g', supplierId: eigener.id }] };
    // Der Lieferant ist freiwillig, ein unbekannter Lieferant aber nicht erlaubt
    assert.equal((await t.admin('POST', '/api/catering/dishes', { ...body, garnish: [{ name: 'Dill', unit: 'g', supplierId: 9999 }] })).status, 400);
    const frei = await t.admin('POST', '/api/catering/dishes', { ...body, name: 'Ohne Lieferant', garnish: [{ name: 'Dill', qtyPerGlass: '2', unit: 'g' }] });
    assert.equal(frei.status, 200);
    assert.equal(frei.json.garnish[0].supplierId, null);
    assert.equal(frei.json.missingSupplier, true);
    const d = (await t.admin('POST', '/api/catering/dishes', body)).json;
    assert.equal(d.garnish[0].supplierId, markt.id);
    assert.equal(d.garnish[0].supplierName, 'Großmarkt');
    assert.equal(d.ingredients[0].supplierName, 'Testlieferant');
    assert.equal(d.missingSupplier, false);
    const o = (await t.admin('POST', '/api/catering/orders', { name: 'Aufgeteilt', guests: 10, glassesPerPerson: 2 })).json;
    const saved = (await t.admin('PUT', `/api/catering/orders/${o.id}`, { name: o.name, guests: '10', glassesPerPerson: '2', rev: o.rev,
      lines: [{ rentmanName: 'Wurstsalat', dishId: d.id, glasses: '20' }] })).json;
    const by = n => saved.computed.shopping.find(s => s.name === n);
    assert.equal(by('Wurstsalat').supplier, 'Testlieferant');
    assert.equal(by('Radieschen').supplier, 'Großmarkt');
    assert.equal(by('Dill').supplier, 'Testlieferant');
    assert.equal(saved.computed.complete, true);
    // eine Seite je Lieferant: Großmarkt, Testlieferant
    const res = await t.admin('GET', `/api/catering/orders/${o.id}/pdf`, undefined, true);
    const pages = (res.buffer.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
    assert.equal(pages, 2);
  } finally { t.close(); }
});

// ---- Zutaten, Brotzeit und automatische Verteilung ----
test('Älterer Aufruf mit Füllmenge, Gebinde und Lieferant der Speise wird zur einzigen Zutat', async () => {
  const t = await setup();
  try {
    const d = await t.admin('POST', '/api/catering/dishes', { name: 'Alt', fillGrams: '40', stepGrams: '900', articleNo: '1', supplierId: 1 });
    assert.equal(d.status, 200);
    assert.deepEqual(d.json.ingredients.map(i => [i.name, i.qtyPerPortion, i.unit, i.packSize, i.supplierName]), [['Alt', '40', 'g', '900', 'Testlieferant']]);
    assert.equal((await t.admin('POST', '/api/catering/dishes', { name: 'Alt ohne Lieferant', fillGrams: '40' })).status, 200);      // Lieferant ist freiwillig
  } finally { t.close(); }
});

test('Bestehende Speisen werden bei der Migration zur ersten Zutat', async () => {
  const Database = require('better-sqlite3');
  const { migrate, MIGRATIONS } = require('../modules/catering/schema');
  const db = new Database(':memory:');
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY)');
  // Stand vor der Umstellung: Schema 1 bis 5
  db.exec('CREATE TABLE catering_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  for (let i = 0; i < 5; i++) db.exec(MIGRATIONS[i]);
  db.prepare("INSERT INTO catering_meta VALUES ('schema_version', '5')").run();
  db.exec("INSERT INTO catering_suppliers (name) VALUES ('Testlieferant')");
  db.exec("INSERT INTO catering_dishes (name, supplier_id, article_no, fill_grams, step_grams) VALUES ('Penne', 1, '360', '58', '1000'), ('Ohne Menge', NULL, NULL, NULL, NULL)");
  db.exec("INSERT INTO catering_orders (name, guests, glasses_per_person) VALUES ('Alt', '50', '2.6')");
  assert.equal(migrate(db), MIGRATIONS.length);
  const rows = db.prepare('SELECT dish_id, name, qty_per_portion, unit, pack_size, article_no, supplier_id FROM catering_dish_ingredients ORDER BY dish_id').all();
  assert.deepEqual(rows.map(r => [r.name, r.qty_per_portion, r.unit, r.pack_size, r.article_no, r.supplier_id]),
    [['Penne', '58', 'g', '1000', '360', 1], ['Ohne Menge', null, 'g', null, null, null]]);
  const o = db.prepare('SELECT auto_split, brotzeit_per_person FROM catering_orders').get();
  assert.equal(o.auto_split, 0);                           // bestehende Bestellungen behalten ihre Mengen
  assert.equal(o.brotzeit_per_person, null);
  db.close();
});

async function brotzeitCatalog(t) {
  const sup = (await t.admin('POST', '/api/catering/suppliers', { name: 'Bäcker' })).json;
  const mk = (name, category, zutaten) => t.admin('POST', '/api/catering/dishes', { name, category, ingredients: zutaten, garnish: [] }).then(r => r.json);
  const frisch = { name: 'Frischkäse', qtyPerPortion: '15', unit: 'g', packSize: '200', supplierId: sup.id };
  const brot = { name: 'Holzofenbrot', qtyPerPortion: '1', unit: 'stk', packSize: '10', supplierId: sup.id };
  return {
    salat: await mk('Salat A', 'weckglas', zutat('40')),
    b1: await mk('Radiserl Frischkäse', 'brotzeit', [brot, frisch]),
    b2: await mk('Trüffel Frischkäse', 'brotzeit', [brot, frisch]),
    b3: await mk('Lachs-Meerrettich', 'brotzeit', [brot]),
  };
}

test('Neue Bestellung: Portionen werden automatisch gleichmäßig verteilt, getrennt nach Gläsern und Broten', async () => {
  const t = await setup();
  try {
    const c = await brotzeitCatalog(t);
    const lines = ['Salat A', 'Radiserl Frischkäse', 'Trüffel Frischkäse', 'Lachs-Meerrettich'].map(n => ({ rentmanName: n }));
    const o = (await t.admin('POST', '/api/catering/orders', { name: 'Mix', guests: 22, glassesPerPerson: '3', brotzeitPerPerson: '2', lines })).json;
    assert.equal(o.autoSplit, true);
    assert.deepEqual(o.lines.map(l => l.dishId), [c.salat.id, c.b1.id, c.b2.id, c.b3.id]);       // eindeutige Namen werden automatisch zugeordnet
    assert.deepEqual(o.lines.map(l => l.glasses), ['66', '15', '15', '14']);                      // 22 x 3 und 22 x 2 = 44 auf drei Brote
    assert.deepEqual(o.computed.categories.map(x => [x.category, x.target, x.total]), [['weckglas', '66', '66'], ['brotzeit', '44', '44']]);
    assert.equal(o.computed.shopping.find(s => s.name === 'Holzofenbrot').qty, '50');             // 44 Stück, Gebinde 10
    assert.equal(o.computed.shopping.find(s => s.name === 'Frischkäse').qty, '600');             // (15 + 15) x 15 g = 450 g, Gebinde 200 g
    // Gäste ändern: Verteilung rechnet automatisch neu
    const body = { name: o.name, guests: '30', glassesPerPerson: '3', brotzeitPerPerson: '2', autoSplit: true, rev: o.rev,
      lines: o.lines.map(l => ({ rentmanName: l.rentmanName, dishId: l.dishId, glasses: l.glasses })) };
    const again = (await t.admin('PUT', `/api/catering/orders/${o.id}`, body)).json;
    assert.deepEqual(again.lines.map(l => l.glasses), ['90', '20', '20', '20']);
    // Von Hand geändert (autoSplit aus): Zahlen bleiben stehen, auch wenn sich die Gäste ändern
    const manual = (await t.admin('PUT', `/api/catering/orders/${o.id}`, { ...body, autoSplit: false, rev: again.rev,
      lines: again.lines.map((l, i) => ({ rentmanName: l.rentmanName, dishId: l.dishId, glasses: i === 1 ? '25' : l.glasses })) })).json;
    assert.equal(manual.autoSplit, false);
    assert.equal(manual.lines[1].glasses, '25');
    const stays = (await t.admin('PUT', `/api/catering/orders/${o.id}`, { ...body, guests: '40', autoSplit: false, rev: manual.rev,
      lines: manual.lines.map(l => ({ rentmanName: l.rentmanName, dishId: l.dishId, glasses: l.glasses })) })).json;
    assert.deepEqual(stays.lines.map(l => l.glasses), ['90', '25', '20', '20']);
    assert.ok(stays.computed.warnings.some(w => w.code === 'summe'));                             // Abweichung vom Soll wird gemeldet
  } finally { t.close(); }
});

test('Automatische Verteilung rät nichts: ohne Portionen pro Person bleiben die Zeilen leer', async () => {
  const t = await setup();
  try {
    await brotzeitCatalog(t);
    const o = (await t.admin('POST', '/api/catering/orders', { name: 'Offen', guests: 22, glassesPerPerson: '3', lines: [{ rentmanName: 'Salat A' }, { rentmanName: 'Lachs-Meerrettich' }] })).json;
    assert.deepEqual(o.lines.map(l => l.glasses), ['66', null]);
    assert.equal(o.computed.complete, false);
    assert.ok(o.computed.warnings.some(w => w.code === 'bpp'));
  } finally { t.close(); }
});

test('Brotzeit Hausbau: Katalog nur auf Knopfdruck, und die Rückrechnung ergibt genau den Einkauf für 50 Gäste', async () => {
  const t = await setup();
  try {
    assert.equal((await t.employee('POST', '/api/catering/dishes/import-brotzeit')).status, 403);
    const first = await t.admin('POST', '/api/catering/dishes/import-brotzeit');
    assert.equal(first.json.created.length, 6);
    assert.equal((await t.admin('POST', '/api/catering/dishes/import-brotzeit')).json.created.length, 0);
    const plan = [['Rucola-Parmaschinken', 25], ['Chicken Curry', 20], ['Radiserl Frischkäse', 25], ['Trüffel Frischkäse', 25], ['Lachs-Meerrettich', 30], ['Basilikum-Avocado', 30]];
    const o = (await t.admin('POST', '/api/catering/orders', { name: 'Hausbau Brotzeit (Testdaten)', guests: 50, brotzeitPerPerson: '3.1', lines: plan.map(([n]) => ({ rentmanName: n })) })).json;
    assert.deepEqual(o.lines.map(l => l.dishId !== null), plan.map(() => true));                       // Namen werden automatisch zugeordnet
    assert.deepEqual(o.lines.map(l => l.glasses), ['26', '26', '26', '26', '26', '25']);               // gleichmäßig: 155 halbe Scheiben
    const saved = (await t.admin('PUT', `/api/catering/orders/${o.id}`, { name: o.name, guests: '50', brotzeitPerPerson: '3.1', autoSplit: false, rev: o.rev,
      lines: o.lines.map((l, i) => ({ rentmanName: l.rentmanName, dishId: l.dishId, glasses: String(plan[i][1]) })) })).json;
    const c = saved.computed;
    assert.equal(c.complete, true);
    assert.equal(c.warnings.length, 0);
    const buy = Object.fromEntries(c.shopping.map(s => [s.name, [s.qty, s.unit, s.packs]]));
    assert.deepEqual(buy['Schwabinger Doppelkruste'], ['155', 'hscheibe', '5']);                        // 5 ganze Brote
    assert.deepEqual(buy['Rucolafrischkäsezubereitung'], ['1000', 'g', '1']);
    assert.deepEqual(buy['Parmaschinken'], ['200', 'g', '1']);
    assert.deepEqual(buy['Rucola'], ['150', 'g', '1']);
    assert.deepEqual(buy['Porree-Sprossen'], ['100', 'g', '1']);                                        // 2 Brote zusammengezählt: 50 + 50 g
    assert.deepEqual(buy['Rote-Bete-Sprossen'], ['100', 'g', '1']);                                     // Chicken 50 g + Basilikum 48 g
    assert.deepEqual(buy['DeliSpread Chicken-Curry'], ['1000', 'g', '1']);
    assert.deepEqual(buy['Radieschen'], ['1', 'bund', '1']);
    assert.deepEqual(buy['Radieschen-Microgreens'], ['100', 'g', '1']);
    assert.deepEqual(buy['Trüffel (Scheiben)'], ['100', 'g', '1']);
    assert.deepEqual(buy['Lachsfrischkäsezubereitung'], ['1000', 'g', '1']);                            // 30 x 33,3 g = 999 g
    assert.deepEqual(buy['Frischer Lachs'], ['300', 'g', '2']);
    assert.deepEqual(buy['Dill'], ['200', 'g', '1']);                                                   // 30 x 2 g = 60 g, Packung 200 g
    assert.deepEqual(buy['DeliSpread Basilikum'], ['500', 'g', '1']);                                   // 30 x 16,6 g = 498 g, keine zweite Packung
    assert.equal(buy['Avocado'][0], '6');
    // Lieferanten stehen bei den Artikeln
    assert.equal(c.shopping.find(s => s.name === 'Dill').supplier, 'METRO');
    assert.equal(c.shopping.find(s => s.name === 'Rucolafrischkäsezubereitung').articleNo, '3080');
    const res = await t.admin('GET', `/api/catering/orders/${o.id}/pdf`, undefined, true);
    assert.equal(res.status, 200);
  } finally { t.close(); }
});

// Q10: „Automatisch verteilen“ betrifft nur Gläser und Brote. Dessert-Zeilen und Zeilen ohne Speise behalten ihre Zahl;
// betroffene Zeilen ohne Portionen pro Person werden weiter geleert (nichts raten, keine alten Zahlen stehen lassen).
test('Automatisch verteilen: Dessert und Zeilen ohne Speise behalten ihre Zahl von Hand', async () => {
  const t = await setup();
  try {
    const c = await brotzeitCatalog(t);
    const dessert = (await t.admin('POST', '/api/catering/dishes', { name: 'Testdessert', category: 'dessert', ingredients: zutat('30', '100', 'Creme'), garnish: [] })).json;
    const o = (await t.admin('POST', '/api/catering/orders', { name: 'Mit Dessert', guests: 20, glassesPerPerson: '2', brotzeitPerPerson: '1',
      lines: [{ rentmanName: 'Salat A' }, { rentmanName: 'Lachs-Meerrettich' }, { rentmanName: 'Testdessert' }, { rentmanName: 'Unbekannte Speise' }] })).json;
    assert.deepEqual(o.lines.map(l => l.dishId), [c.salat.id, c.b3.id, dessert.id, null]);
    const body = { name: o.name, guests: '25', glassesPerPerson: '2', brotzeitPerPerson: '1', autoSplit: true, rev: o.rev,
      lines: o.lines.map((l, i) => ({ rentmanName: l.rentmanName, dishId: l.dishId, glasses: ['1', '1', '33', '12'][i] })) };
    const again = (await t.admin('PUT', `/api/catering/orders/${o.id}`, body)).json;
    assert.deepEqual(again.lines.map(l => l.glasses), ['50', '25', '33', '12']);
    // Ohne Brote pro Person: die Brotzeile wird geleert, Dessert und Zeile ohne Speise bleiben
    const ohne = (await t.admin('PUT', `/api/catering/orders/${o.id}`, { ...body, brotzeitPerPerson: '', rev: again.rev,
      lines: again.lines.map(l => ({ rentmanName: l.rentmanName, dishId: l.dishId, glasses: l.glasses })) })).json;
    assert.deepEqual(ohne.lines.map(l => l.glasses), ['50', null, '33', '12']);
  } finally { t.close(); }
});

// Q11: Zwei Personen starten gleichzeitig die Kalkulation für dasselbe Projekt: die zweite bekommt einen Hinweis (409).
test('Gleichzeitiges Anlegen derselben Kalkulation: 409 mit Verweis auf die offene Bestellung', async () => {
  const rentman = require('../modules/catering/rentman');
  const realFetch = rentman.fetchProjectCatering;
  const saved = process.env.RENTMAN_API;
  process.env.RENTMAN_API = 'test-token';
  rentman.fetchProjectCatering = async id => {
    await new Promise(r => setTimeout(r, 50));          // beide Anfragen warten gleichzeitig auf Rentman
    return { project: { id: String(id), name: 'Testprojekt', number: '1', start: '2027-06-12' },
      blocks: [{ name: 'Catering', quantity: 20, dishes: [{ rowId: '1', name: 'Testsalat' }] }] };
  };
  const t = await setup();
  try {
    const [a, b] = await Promise.all([t.admin('POST', '/api/catering/orders/from-rentman/4711'), t.admin('POST', '/api/catering/orders/from-rentman/4711')]);
    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [200, 409]);
    const ok = a.status === 200 ? a : b, conflict = a.status === 409 ? a : b;
    assert.match(conflict.json.error, /bereits eine offene Bestellung/);
    assert.equal(conflict.json.openOrderId, ok.json.id);
  } finally {
    rentman.fetchProjectCatering = realFetch;
    if (saved === undefined) delete process.env.RENTMAN_API; else process.env.RENTMAN_API = saved;
    t.close();
  }
});

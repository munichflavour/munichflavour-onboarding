'use strict';
// Rentman-Ablösung, Phase 0: Bestandsaufnahme der Rentman-Daten (modules/betrieb/bestand.js). Der Bericht zeigt, was
// gefüllt ist, aber keine Namen und keine Beträge. Alle Daten hier sind erfunden.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ENDPOINTS, profile, runBestand, reportText } = require('../modules/betrieb/bestand');

const field = (p, name) => p.fields.find(f => f.name === name);
const httpError = status => Object.assign(new Error(`Rentman antwortet mit Fehler ${status}`), { status });
const page = n => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `Erika Beispiel ${i}` }));

test('profile zählt Füllgrad und erkennt Arten', () => {
  const p = profile([
    { x: 'a', ref: '/contacts/5', when: '2025-03-01T10:00:00+01:00', n: 3, ok: true, tags: ['a'], o: { a: 1 } },
    { x: 'b', ref: '/contacts/6', when: '2026-11-02', n: 0, ok: false, tags: [], o: {} },
    { x: '', ref: null, when: null, n: null, ok: null, tags: null, o: null },
    { x: 'c' },
  ]);
  assert.equal(p.count, 4);
  assert.deepEqual({ filled: field(p, 'x').filled, pct: field(p, 'x').pct, kind: field(p, 'x').kind }, { filled: 3, pct: 75, kind: 'text' });
  assert.equal(field(p, 'ref').kind, 'verweis');
  assert.equal(field(p, 'when').kind, 'datum');
  assert.deepEqual(field(p, 'when').range, ['2025-03', '2026-11']);
  assert.deepEqual({ kind: field(p, 'n').kind, filled: field(p, 'n').filled }, { kind: 'zahl', filled: 2 });
  assert.deepEqual({ kind: field(p, 'ok').kind, filled: field(p, 'ok').filled }, { kind: 'ja/nein', filled: 2 });
  assert.deepEqual({ kind: field(p, 'tags').kind, filled: field(p, 'tags').filled }, { kind: 'liste', filled: 1 });
  assert.deepEqual({ kind: field(p, 'o').kind, filled: field(p, 'o').filled }, { kind: 'objekt', filled: 1 });
  assert.equal(field(p, 'x').values, undefined);
  assert.equal(field(p, 'x').range, undefined);
});

test('profile: leere Liste, nie gefüllte und gemischte Felder', () => {
  assert.deepEqual(profile([]), { count: 0, fields: [] });
  const p = profile([{ a: null, b: 1 }, { a: '', b: 'zwei' }]);
  assert.deepEqual({ filled: field(p, 'a').filled, pct: field(p, 'a').pct, kind: field(p, 'a').kind }, { filled: 0, pct: 0, kind: 'leer' });
  assert.equal(field(p, 'b').kind, 'gemischt');
});

test('profile zeigt Werte nur für freigegebene Felder', () => {
  const rows = [
    { name: 'Erika Beispiel', email: 'erika@example.com', price: 1234.5, type: 'company' },
    { name: 'Max Muster', email: 'max@example.com', price: 99.9, type: 'company' },
    { name: 'Lisa Probe', email: null, price: 5, type: 'private' },
  ];
  const p = profile(rows, { values: ['type'], minCount: 1 });
  assert.deepEqual(field(p, 'type').values, [{ wert: 'company', anzahl: 2 }, { wert: 'private', anzahl: 1 }]);
  const text = JSON.stringify(p);
  for (const secret of ['Erika', 'Muster', 'Probe', 'example.com', '1234', '99.9']) assert.ok(!text.includes(secret), secret);
});

test('profile kürzt lange Werte, begrenzt die Liste und blendet E-Mail-Adressen aus', () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ name: `Gruppe ${String(i).padStart(2, '0')}` }));
  rows.push({ name: 'x'.repeat(60) }, { name: 'kontakt@example.com' }, { name: 'Gruppe 00' });
  const f = field(profile(rows, { values: ['name'], minCount: 1 }), 'name');
  assert.equal(f.values.length, 30);
  assert.deepEqual(f.values[0], { wert: 'Gruppe 00', anzahl: 2 });
  assert.equal(f.verschiedene, 42);
  assert.ok(f.values.every(v => v.wert.length <= 40));
  assert.ok(!JSON.stringify(f).includes('example.com'));
});

test('profile zeigt Nummern nur als Muster', () => {
  const p = profile([{ number: '2026-0042' }, { number: '2026-0043' }, { number: 'R123' }, { number: 77 }], { pattern: ['number'] });
  assert.deepEqual(field(p, 'number').patterns, [{ muster: '9999-9999', anzahl: 2 }, { muster: '99', anzahl: 1 }, { muster: 'A999', anzahl: 1 }]);
  assert.ok(!JSON.stringify(p).includes('0042'));
  assert.equal(field(p, 'number').values, undefined);
});

// Die Freigaben sind das Einzige, was Namen und Beträge aus dem Bericht hält. Deshalb steht die Liste hier noch
// einmal: Wer ein Feld freigibt, muss es an beiden Stellen bewusst tun.
test('ENDPOINTS: genau diese Listen und Freigaben', () => {
  assert.deepEqual(ENDPOINTS, [
    { path: '/contacts', values: ['type', 'country'], personen: true },
    { path: '/contactpersons', personen: true },
    { path: '/equipment', values: ['type', 'rental_sales', 'unit'] },
    { path: '/equipmentsetscontent' },
    { path: '/projects', pattern: ['number'] },
    { path: '/subprojects' },
    { path: '/statuses', values: ['name'], minCount: 1 },
    { path: '/projecttypes', values: ['name'], minCount: 1 },
    { path: '/projectequipmentgroup' },
    { path: '/projectequipment' },
    { path: '/projectfunctions', values: ['name'] },
    { path: '/projectcrew' },
    { path: '/crew', personen: true },
    { path: '/timeregistration' },
    { path: '/crewavailability' },
    { path: '/quotes', pattern: ['number'] },
    { path: '/invoices', pattern: ['number'] },
    { path: '/invoicelines' },
    { path: '/taxclasses', values: ['name'], minCount: 1 },
    { path: '/folders' },
    { path: '/stockmovements' },
    { path: '/serialnumbers' },
    { path: '/vehicles' },
    { path: '/projectvehicles' },
  ]);
  for (const e of ENDPOINTS) assert.match(e.path, /^\/[a-z]+$/);
});

test('profile zeigt freie Texte erst, wenn sie mindestens 3-mal vorkommen', () => {
  const rows = [
    ...Array.from({ length: 40 }, () => ({ name: 'Barkeeper' })),
    ...Array.from({ length: 3 }, () => ({ name: 'Service' })),
    { name: 'Fahrer Max Mustermann' }, { name: 'Fahrer Max Mustermann' },
    { name: 'Barkeeper (Erika Beispiel, 0171 2345678)' },
    { name: 'Aufbau, Rechnung an Lisa Probe 450,00' },
  ];
  const p = profile(rows, { values: ['name'] });
  const f = field(p, 'name');
  assert.deepEqual(f.values, [{ wert: 'Barkeeper', anzahl: 40 }, { wert: 'Service', anzahl: 3 }]);
  assert.equal(f.verschiedene, 5);
  const text = JSON.stringify(p) + reportText({ at: '2026-12-13T10:00:00.000Z', endpoints: [{ path: '/projectfunctions', status: 'ok', ...p }] });
  for (const secret of ['Mustermann', 'Erika', 'Probe', '2345678', '450']) assert.ok(!text.includes(secret), secret);
  assert.match(text, /Werte: Barkeeper \(40\), Service \(3\), und 3 weitere/);
});

test('profile ersetzt längere Ziffernfolgen in Werten (Telefonnummern, Beträge)', () => {
  const rows = ['Tel 0171 2345678', 'Pauschale 450,00', 'Flasche 0,7 l', '19 %', 'Kiste 12 x 0,33']
    .flatMap(name => [{ name }, { name }, { name }]);
  const f = field(profile(rows, { values: ['name'] }), 'name');
  assert.deepEqual(f.values.map(v => v.wert).sort(), ['19 %', 'Flasche 0,7 l', 'Kiste 12 x 0,33', 'Pauschale 999,99', 'Tel 9999 9999999']);
});

test('Zeiträume: bei Personenlisten nur für Anlage und Änderung', () => {
  const rows = [
    { birthdate: '1961-04-12', created: '2020-01-05T10:00:00+01:00', modified: '2026-03-01T08:00:00+01:00' },
    { birthdate: '2004-11-30', created: '2026-02-01T10:00:00+01:00', modified: '2026-11-01T08:00:00+01:00' },
  ];
  const p = profile(rows, { personen: true });
  assert.equal(field(p, 'birthdate').kind, 'datum');
  assert.equal(field(p, 'birthdate').range, undefined);
  assert.deepEqual(field(p, 'created').range, ['2020-01', '2026-02']);
  assert.deepEqual(field(p, 'modified').range, ['2026-03', '2026-11']);
  assert.ok(!JSON.stringify(p).includes('1961'));
  // Andere Listen (Projekte, Rechnungen) behalten ihre Zeiträume
  assert.deepEqual(field(profile(rows), 'birthdate').range, ['1961-04', '2004-11']);
});

test('nur echte Datumsangaben zählen als Datum', () => {
  const p = profile([{ phone: '0891-23-45' }, { phone: '0171-99-88' }, { phone: '2026-13-01' }]);
  assert.equal(field(p, 'phone').kind, 'text');
  assert.equal(field(p, 'phone').range, undefined);
});

test('Zusatzfelder (custom) werden einzeln gezählt, immer ohne Werte und ohne Zeitraum', () => {
  const p = profile([
    { custom: { custom_1: null, custom_2: null } },
    { custom: { custom_1: 'Max Muster', custom_2: null } },
    { custom: {} },
    { custom: { custom_1: 'Erika Beispiel', custom_3: '2026-05-01' } },
  ], { values: ['custom', 'custom.custom_1'], pattern: ['custom.custom_1'] });
  const short = name => { const f = field(p, name); return { filled: f.filled, pct: f.pct, kind: f.kind }; };
  assert.deepEqual(short('custom'), { filled: 2, pct: 50, kind: 'objekt' });
  assert.deepEqual(short('custom.custom_1'), { filled: 2, pct: 50, kind: 'text' });
  assert.deepEqual(short('custom.custom_2'), { filled: 0, pct: 0, kind: 'leer' });
  assert.deepEqual(short('custom.custom_3'), { filled: 1, pct: 25, kind: 'datum' });
  for (const name of ['custom.custom_1', 'custom.custom_3']) {
    assert.equal(field(p, name).values, undefined);
    assert.equal(field(p, name).patterns, undefined);
    assert.equal(field(p, name).range, undefined);
  }
  for (const secret of ['Max', 'Erika', '2026-05']) assert.ok(!JSON.stringify(p).includes(secret), secret);
});

test('runBestand: 404 heißt nicht verfügbar, andere Fehler stehen im Bericht, der Rest läuft weiter', async () => {
  const get = async (path, params) => {
    if (path === '/vehicles') throw httpError(404);
    if (path === '/crew') throw httpError(500);
    return { data: params.offset === 0 ? page(2) : [] };
  };
  const r = await runBestand({ get, now: () => '2026-12-13T10:00:00.000Z' });
  assert.equal(r.at, '2026-12-13T10:00:00.000Z');
  assert.equal(r.endpoints.length, ENDPOINTS.length);
  const of = p => r.endpoints.find(e => e.path === p);
  assert.deepEqual(of('/vehicles'), { path: '/vehicles', status: 'nicht verfügbar' });
  assert.deepEqual(of('/crew'), { path: '/crew', status: 'fehler', fehler: 'Fehler 500' });
  assert.equal(of('/contacts').status, 'ok');
  assert.equal(of('/contacts').count, 2);
});

test('runBestand: 401 und 403 brechen ab', async () => {
  for (const status of [401, 403]) {
    await assert.rejects(runBestand({ get: async () => { throw httpError(status); } }), { message: 'Rentman hat den Zugang abgelehnt.' });
  }
});

test('runBestand: 403 bei einer späteren Liste betrifft nur diese Liste', async () => {
  const eps = ['/a', '/b', '/c', '/d'].map(path => ({ path }));
  const r = await runBestand({ endpoints: eps, get: async (path) => {
    if (path === '/b' || path === '/c' || path === '/d') throw httpError(403);
    return { data: [{ id: 1 }] };
  } });
  assert.deepEqual(r.endpoints.map(e => [e.path, e.status, e.fehler]), [['/a', 'ok', undefined], ['/b', 'fehler', 'Fehler 403'], ['/c', 'fehler', 'Fehler 403'], ['/d', 'fehler', 'Fehler 403']]);
  // 401 heißt immer: der Schlüssel gilt nicht (mehr)
  await assert.rejects(runBestand({ endpoints: eps, get: async (path) => { if (path === '/c') throw httpError(401); return { data: [{ id: 1 }] }; } }),
    { message: 'Rentman hat den Zugang abgelehnt.' });
  // 403 schon bei der ersten Liste (oder bevor irgendetwas gelesen wurde): Abbruch
  await assert.rejects(runBestand({ endpoints: eps, get: async (path) => { if (path === '/a') throw httpError(403); return { data: [{ id: 1 }] }; } }),
    { message: 'Rentman hat den Zugang abgelehnt.' });
});

test('runBestand: Seiten und Obergrenze', async () => {
  const sizes = [300, 300, 10];
  const calls = [];
  const get = async (path, params) => {
    calls.push({ path, ...params });
    return { data: page(sizes[params.offset / 300] || 0) };
  };
  const one = [{ path: '/contacts' }];
  let r = await runBestand({ get, endpoints: one });
  assert.deepEqual(calls.map(c => [c.limit, c.offset]), [[300, 0], [300, 300], [300, 600]]);
  assert.equal(r.endpoints[0].count, 610);
  assert.equal(r.endpoints[0].abgeschnitten, undefined);
  r = await runBestand({ get, endpoints: one, max: 300 });
  assert.equal(r.endpoints[0].count, 300);
  assert.equal(r.endpoints[0].abgeschnitten, true);
  r = await runBestand({ get, endpoints: one, max: 450 });
  assert.equal(r.endpoints[0].count, 450);
  assert.equal(r.endpoints[0].abgeschnitten, true);
  // Genau so viele Zeilen wie die Obergrenze: nichts abgeschnitten
  sizes.splice(0, sizes.length, 300, 0);
  r = await runBestand({ get, endpoints: one, max: 300 });
  assert.equal(r.endpoints[0].count, 300);
  assert.equal(r.endpoints[0].abgeschnitten, undefined);
});

test('runBestand meldet den Fortschritt und reicht nie Rohdaten durch', async () => {
  const seen = [];
  const r = await runBestand({ get: async (path, params) => ({ data: params.offset === 0 ? page(3) : [] }), endpoints: [{ path: '/contacts' }, { path: '/crew' }], onProgress: p => seen.push(p) });
  assert.deepEqual(seen, ['/contacts', '/crew']);
  assert.ok(!JSON.stringify(r).includes('Erika'));
});

test('runBestand bricht ab, wenn Rentman nicht antwortet', async () => {
  const eps = ['/a', '/b', '/c', '/d', '/e', '/f'].map(path => ({ path }));
  const ok = { data: [{ id: 1 }] };
  // Schon die erste Liste kommt nicht: sofort Schluss (sonst wartet man bei einem Ausfall über eine Stunde)
  for (const err of [httpError(502), httpError(429), new Error('keine Verbindung')]) {
    let calls = 0;
    await assert.rejects(runBestand({ get: async () => { calls += 1; throw err; }, endpoints: eps }),
      { message: 'Rentman antwortet gerade nicht. Bitte später erneut versuchen.' });
    assert.equal(calls, 1);
  }
  // Nach einem guten Anfang: drei Ausfälle in Folge beenden den Lauf
  const seen = [];
  await assert.rejects(runBestand({ get: async (path) => { seen.push(path); if (path === '/a') return ok; throw httpError(503); }, endpoints: eps }),
    { message: 'Rentman antwortet gerade nicht. Bitte später erneut versuchen.' });
  assert.deepEqual(seen, ['/a', '/b', '/c', '/d']);
  // Einzelne Ausfälle zwischen gelesenen Listen und Fehler einer einzelnen Liste (400) brechen nicht ab
  const r = await runBestand({ endpoints: eps, get: async (path) => {
    if (path === '/b' || path === '/d') throw httpError(500);
    if (path === '/e' || path === '/f') throw httpError(400);
    return ok;
  } });
  assert.deepEqual(r.endpoints.map(e => e.status), ['ok', 'fehler', 'ok', 'fehler', 'fehler', 'fehler']);
});

test('runBestand: ohne eine einzige gelesene Liste gibt es keinen Bericht', async () => {
  await assert.rejects(runBestand({ get: async () => { throw httpError(404); }, endpoints: [{ path: '/a' }, { path: '/b' }] }),
    { message: 'Rentman hat keine Liste geliefert. Bitte später erneut versuchen.' });
});

test('runBestand: nur echte Statuscodes kommen in den Bericht', async () => {
  const r = await runBestand({ endpoints: [{ path: '/a' }, { path: '/b' }, { path: '/c' }], get: async (path) => {
    if (path === '/b') throw Object.assign(new Error('x'), { status: 'Bearer GEHEIM-TOKEN-987' });
    if (path === '/c') throw Object.assign(new Error('x'), { status: 99999 });
    return { data: [{ id: 1 }] };
  } });
  assert.deepEqual(r.endpoints[1], { path: '/b', status: 'fehler', fehler: 'nicht erreichbar' });
  assert.deepEqual(r.endpoints[2], { path: '/c', status: 'fehler', fehler: 'nicht erreichbar' });
  assert.ok(!JSON.stringify(r).includes('GEHEIM'));
});

test('reportText: lesbar, mit Werten, Mustern, Zeitraum, ohne Namen', async () => {
  const rows = [
    { displayname: 'Erika Beispiel', type: 'company', number: '2026-0042', created: '2025-03-01T10:00:00+01:00', price: 1234.5 },
    { displayname: 'Max Muster', type: 'private', number: '2026-0043', created: '2026-11-02T10:00:00+01:00', price: null },
  ];
  const get = async (path, params) => {
    if (path === '/vehicles') throw httpError(404);
    return { data: params.offset === 0 ? rows : [] };
  };
  const r = await runBestand({ get, endpoints: [{ path: '/contacts', values: ['type'], pattern: ['number'], minCount: 1 }, { path: '/vehicles' }], now: () => '2026-12-13T10:00:00.000Z' });
  const text = reportText(r);
  assert.match(text, /Bestandsaufnahme Rentman vom 13\.12\.2026/);
  assert.match(text, /\/contacts: 2 Datensätze/);
  assert.match(text, /type: 100 % text, Werte: company \(1\), private \(1\)/);
  assert.match(text, /number: 100 % text, Muster: 9999-9999 \(2\)/);
  assert.match(text, /created: 100 % datum, 2025-03 bis 2026-11/);
  assert.match(text, /price: 50 % zahl/);
  assert.match(text, /\/vehicles: nicht verfügbar/);
  for (const secret of ['Erika', 'Muster,', 'Max', '1234', '0042']) assert.ok(!text.includes(secret), secret);
  assert.doesNotMatch(text, /[\u2013\u2014]/);
});

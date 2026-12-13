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
  const p = profile(rows, { values: ['type'] });
  assert.deepEqual(field(p, 'type').values, [{ wert: 'company', anzahl: 2 }, { wert: 'private', anzahl: 1 }]);
  const text = JSON.stringify(p);
  for (const secret of ['Erika', 'Muster', 'Probe', 'example.com', '1234', '99.9']) assert.ok(!text.includes(secret), secret);
});

test('profile kürzt lange Werte, begrenzt die Liste und blendet E-Mail-Adressen aus', () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ name: `Gruppe ${String(i).padStart(2, '0')}` }));
  rows.push({ name: 'x'.repeat(60) }, { name: 'kontakt@example.com' }, { name: 'Gruppe 00' });
  const f = field(profile(rows, { values: ['name'] }), 'name');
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

test('ENDPOINTS: gültige Pfade, keine doppelt, Nummern nie als Werte', () => {
  assert.ok(ENDPOINTS.length >= 20);
  assert.equal(new Set(ENDPOINTS.map(e => e.path)).size, ENDPOINTS.length);
  for (const e of ENDPOINTS) {
    assert.match(e.path, /^\/[a-z]+$/);
    for (const v of e.values || []) assert.ok(!['number', 'email', 'displayname', 'firstname', 'lastname', 'price'].includes(v), `${e.path}.${v}`);
  }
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

test('reportText: lesbar, mit Werten, Mustern, Zeitraum, ohne Namen', async () => {
  const rows = [
    { displayname: 'Erika Beispiel', type: 'company', number: '2026-0042', created: '2025-03-01T10:00:00+01:00', price: 1234.5 },
    { displayname: 'Max Muster', type: 'private', number: '2026-0043', created: '2026-11-02T10:00:00+01:00', price: null },
  ];
  const get = async (path, params) => {
    if (path === '/vehicles') throw httpError(404);
    return { data: params.offset === 0 ? rows : [] };
  };
  const r = await runBestand({ get, endpoints: [{ path: '/contacts', values: ['type'], pattern: ['number'] }, { path: '/vehicles' }], now: () => '2026-12-13T10:00:00.000Z' });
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

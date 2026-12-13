'use strict';
// Erfundene Rentman-Daten und ein Ersatz für rentman.get (nur GET, seitenweise wie die echte Schnittstelle).
// Für die Tests der Rentman-Ablösung, Phase 1. Alle Namen sind erfunden.

// data: { '/equipment': [ ... ], ... }. Liefert { get, calls, fail(path, n, err), data }.
// fail: der n-te Aufruf (ab 1) dieses Pfads wirft err.
function createFakeRentman(data) {
  const calls = [];
  const failures = [];
  const counts = {};
  const get = async (path, params = {}) => {
    calls.push({ path, params: { ...params } });
    const base = path.replace(/\/\d+$/, '');
    counts[base] = (counts[base] || 0) + 1;
    const f = failures.find(x => x.path === base && x.n === counts[base]);
    if (f) throw f.err;
    const single = path.match(/^(\/[a-z_]+)\/(\d+)$/);
    if (single) {
      const row = (data[single[1]] || []).find(r => String(r.id) === single[2]);
      if (!row) throw Object.assign(new Error('Rentman antwortet mit Fehler 404'), { status: 404 });
      return { data: row };
    }
    const rows = data[path] || [];
    const offset = Number(params.offset || 0);
    const limit = Number(params.limit || 300);
    return { data: rows.slice(offset, offset + limit) };
  };
  const fail = (path, n, err) => failures.push({ path, n, err });
  return { get, calls, fail, data };
}

const ref = (list, id) => (id === null || id === undefined ? null : `/${list}/${id}`);

function lagerDaten() {
  return {
    '/taxclasses': [
      { id: 1, name: '19%' },
      { id: 2, name: '7%' },
      { id: 3, name: 'Kein Steuersatz' },
    ],
    '/folders': [
      { id: 10, name: 'Bars', parent: null, order: 1, itemtype: 'equipment' },
      { id: 11, name: 'Mobile Bars', parent: ref('folders', 10), order: 1, itemtype: 'equipment' },
      { id: 12, name: 'Getränke', parent: null, order: 2, itemtype: 'equipment' },
      { id: 13, name: 'Personal', parent: null, order: 3, itemtype: 'equipment' },
      { id: 33, name: 'Kunden', parent: null, order: 1, itemtype: 'contact' },
      { id: 35, name: 'Orte', parent: null, order: 2, itemtype: 'contact' },
    ],
    '/equipment': [
      { id: 100, name: 'Barmodul Eiche', code: 'B1', folder: ref('folders', 11), type: 'item', rental_sales: 'Rental', price: 150, unit: '', taxclass: ref('taxclasses', 1), external_remark: 'Aufbau 30 Minuten', in_archive: false },
      { id: 101, name: 'Glühwein', code: 'G1', folder: ref('folders', 12), type: 'item', rental_sales: 'Sale', price: 12.5, unit: 'Liter', taxclass: ref('taxclasses', 1), external_remark: '', in_archive: false },
      { id: 102, name: 'Barkeeper', code: 'P1', folder: ref('folders', 13), type: 'item', rental_sales: 'Sale', price: 45, unit: 'Stunde', taxclass: ref('taxclasses', 1), external_remark: '', in_archive: false },
      { id: 103, name: 'Eiswürfel', code: 'E1', folder: null, type: 'item', rental_sales: 'Sale', price: 0.9, unit: 'kg', taxclass: ref('taxclasses', 2), external_remark: '', in_archive: false },
      { id: 104, name: 'Cocktailbar 4 Stunden', code: 'S1', folder: ref('folders', 10), type: 'set', rental_sales: 'Sale', price: 990, unit: '', taxclass: ref('taxclasses', 1), external_remark: 'Paket', in_archive: false },
    ],
    '/equipmentsetscontent': [
      { id: 500, parent_equipment: ref('equipment', 104), equipment: ref('equipment', 100), quantity: 1, order: 1 },
      { id: 501, parent_equipment: ref('equipment', 104), equipment: ref('equipment', 102), quantity: 4, order: 2 },
    ],
    '/stockmovements': [
      { id: 900, equipment: ref('equipment', 100), amount: 10 },
      { id: 901, equipment: ref('equipment', 100), amount: -2 },
    ],
  };
}

module.exports = { createFakeRentman, lagerDaten, ref };

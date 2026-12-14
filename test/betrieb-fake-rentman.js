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


// Kontakte, Ansprechpartner und Projekte (nur customer, location, Ende, Anlage), Stand 13.12.2026.
// Grenze der 3-Jahres-Regel ist damit der 13.12.2023.
function kontakteDaten() {
  const adr = (prefix, street, nr, plz, city) => ({ [`${prefix}_street`]: street, [`${prefix}_number`]: nr, [`${prefix}_postalcode`]: plz, [`${prefix}_city`]: city, [`${prefix}_country`]: 'de' });
  const firma = (id, name, folder, extra = {}) => ({ id, type: 'company', displayname: name, name, firstname: '', surname: '', code: `K${id}`, folder: ref('folders', folder), country: 'de', email_1: '', phone_1: '', VAT_code: '', ...extra });
  const privat = (id, vor, nach, extra = {}) => ({ id, type: 'private', displayname: `${vor} ${nach}`, name: '', firstname: vor, surname: nach, code: `K${id}`, folder: ref('folders', 33), country: 'de', email_1: '', phone_1: '', VAT_code: '', ...extra });
  const projekt = (id, customer, location, end, created = '2023-01-01T10:00:00+01:00') => ({ id, customer: ref('contacts', customer), location: ref('contacts', location), planperiod_end: end, created });
  return {
    '/contacts': [
      firma(200, 'Beispiel GmbH', 33, { ...adr('visit', 'Hauptstraße', '1', '80331', 'München'), ...adr('invoice', 'Postfach', '12', '80332', 'München'), VAT_code: 'DE 123 456 789', email_1: 'buero@beispiel-gmbh.example' }),
      firma(201, 'Hotel Seeblick', 33, adr('visit', 'Seeweg', '5', '82211', 'Herrsching')),
      privat(202, 'Erika', 'Müller', { ...adr('mailing', 'Lindenweg', '3', '80469', 'München'), email_1: 'Erika.Mueller@example.org' }),
      privat(203, 'Bernd', 'Alt', adr('visit', 'Altweg', '9', '80333', 'München')),
      privat(204, 'Clara', 'Zukunft'),
      firma(205, 'Gartenhalle', 35, adr('visit', 'Parkallee', '7', '80335', 'München')),
      firma(206, 'Interessent AG', 33, { email_1: 'ERIKA.MUELLER@example.org' }),
      privat(207, 'Dora', 'Storno'),
      privat(208, 'Emil', 'Datum'),
      firma(209, 'Alte Firma KG', 33, { VAT_code: 'DE123456789' }),
      privat(210, 'Frieda', 'Ort', adr('visit', 'Gartenweg', '2', '85521', 'Ottobrunn')),
    ],
    '/contactpersons': [
      { id: 300, contact: ref('contacts', 200), firstname: 'Anna', lastname: 'Probe', function: 'Assistenz', email: 'anna@beispiel-gmbh.example', phone: '089 1', mobilephone: '' },
      { id: 301, contact: ref('contacts', 201), firstname: 'Ben', lastname: 'Seeblick', function: '', email: '', phone: '089 2', mobilephone: '' },
      { id: 302, contact: ref('contacts', 202), firstname: 'Erika', lastname: 'Müller', function: '', email: '', phone: '089 3', mobilephone: '' },
      { id: 303, contact: ref('contacts', 203), firstname: 'Bernd', lastname: 'Alt', function: '', email: '', phone: '089 4', mobilephone: '' },
      { id: 304, contact: ref('contacts', 206), firstname: 'Ida', lastname: 'Interesse', function: '', email: '', phone: '', mobilephone: '' },
      { id: 305, contact: ref('contacts', 209), firstname: 'Otto', lastname: 'Alt', function: '', email: '', phone: '', mobilephone: '' },
    ],
    '/projects': [
      projekt(1, 200, 205, '2026-06-01T23:00:00+02:00'),
      projekt(2, 201, 201, '2026-03-01T23:00:00+01:00'),
      projekt(3, 200, 201, '2025-09-01T23:00:00+02:00'),
      projekt(4, 202, 205, '2024-01-10T23:00:00+01:00'),
      projekt(5, 203, 205, '2023-11-30T23:00:00+01:00'),
      projekt(6, 204, 201, '2027-05-01T23:00:00+02:00'),
      projekt(7, 207, 201, '2025-02-01T23:00:00+01:00'),
      projekt(8, 208, 201, '1979-01-01T23:00:00+01:00', '2025-05-01T10:00:00+02:00'),
      projekt(9, 209, 205, '2020-05-01T23:00:00+02:00', '2022-09-01T10:00:00+02:00'),
      projekt(10, 200, 210, '2026-08-01T23:00:00+02:00'),
    ],
  };
}

// Projekte für Phase 2a, Stand 13.12.2026 (Grenze der 3-Jahres-Regel 13.12.2023). Kunden und Orte aus kontakteDaten();
// diese Projektliste ersetzt dort die Liste der Projekte (sie hat für Kunden 200, 201 und Ort 205 aktuelle Projekte).
const STATUS_NAMEN = ['Abgerundet', 'Am Veranstaltungsort', 'Anfrage', 'Annulliert', 'Ausführung abgeschlossen', 'Bestätigt',
  'Gepackt', 'In Bearbeitung', 'Konzept', 'Option', 'Retour'];
const STATUS = Object.fromEntries(STATUS_NAMEN.map((n, i) => [n, i + 1]));

function projekteDaten() {
  const projekt = (id, { customer, cust_contact = null, location, loc_contact = null, plan, usage, created = '2025-01-01T10:00:00+01:00', extra = {} }) => ({
    id, number: 1000 + id, name: `Projekt ${id}`, displayname: `Projekt ${id}`, customer: ref('contacts', customer), cust_contact: ref('contactpersons', cust_contact),
    location: ref('contacts', location), loc_contact: ref('contactpersons', loc_contact), project_type: ref('projecttypes', 1),
    account_manager: ref('crew', 70), tags: '', planperiod_start: plan[0], planperiod_end: plan[1],
    usageperiod_start: usage[0], usageperiod_end: usage[1], created, modified: '2026-12-01T10:00:00+01:00', updateHash: 'x', ...extra,
  });
  const plan = { 1: ['2026-06-01T14:00:00+02:00', '2026-06-02T02:00:00+02:00'], 2: ['2026-02-28T16:00:00+01:00', '2026-03-01T01:00:00+01:00'] };
  const pos = (id, projekt, equipment, quantity, quantityTotal, group, order, extra = {}) => ({
    id, equipment: ref('equipment', equipment), parent: null, quantity, quantity_total: quantityTotal,
    equipment_group: ref('projectequipmentgroup', group), discount: 0, is_option: false, factor: 1, order, unit_price: 10,
    name: '', external_remark: '', internal_remark: '', planperiod_start: plan[projekt][0], planperiod_end: plan[projekt][1], ...extra,
  });
  const sub = (id, project, status, order = 1) => ({ id, project: ref('projects', project), status: ref('statuses', STATUS[status]), order });
  return {
    '/statuses': STATUS_NAMEN.map((name, i) => ({ id: i + 1, name })),
    '/projecttypes': [{ id: 1, name: 'Cocktailbar' }, { id: 2, name: 'Kaffeebar' }],
    '/crew': [{ id: 70, displayname: 'Pia Planer' }],
    '/projects': [
      projekt(1, { customer: 200, cust_contact: 300, location: 205, plan: ['2026-06-01T14:00:00+02:00', '2026-06-02T02:00:00+02:00'],
        usage: ['2026-06-01T18:00:00+02:00', '2026-06-01T23:00:00+02:00'], extra: { name: 'Sommerfest Beispiel GmbH', remark: 'ca. 120 Gäste, Firmenfeier', tags: 'Sommer' } }),
      projekt(2, { customer: 201, location: 201, plan: ['2026-02-28T16:00:00+01:00', '2026-03-01T01:00:00+01:00'],
        usage: ['2026-02-28T18:00:00+01:00', '2026-02-28T23:00:00+01:00'] }),
      projekt(3, { customer: 200, location: 205, plan: ['2023-11-30T16:00:00+01:00', '2023-11-30T23:00:00+01:00'],
        usage: ['2023-11-30T18:00:00+01:00', '2023-11-30T22:00:00+01:00'], created: '2023-01-01T10:00:00+01:00' }),
      projekt(4, { customer: 200, location: 205, plan: ['2025-09-15T12:00:00+02:00', '2025-09-15T23:00:00+02:00'],
        usage: ['2025-09-15T14:00:00+02:00', '2025-09-15T22:00:00+02:00'] }),
      projekt(5, { customer: 999, location: 205, plan: ['2025-10-20T12:00:00+02:00', '2025-10-20T23:00:00+02:00'],
        usage: ['2025-10-20T14:00:00+02:00', '2025-10-20T22:00:00+02:00'] }),
      projekt(6, { customer: 201, location: 205, plan: ['2027-07-10T18:00:00+02:00', '2027-07-10T23:00:00+02:00'],
        usage: ['2027-07-10T18:00:00+02:00', '2027-07-10T23:00:00+02:00'] }),
    ],
    '/subprojects': [
      sub(10, 1, 'Bestätigt'), sub(20, 2, 'Option'), sub(30, 3, 'Anfrage'),
      sub(41, 4, 'Bestätigt', 2), sub(40, 4, 'Anfrage', 1), sub(50, 5, 'Bestätigt'), sub(60, 6, 'Bestätigt'),
    ],
    '/projects/1/projectequipmentgroup': [
      { id: 801, name: 'Bar', order: 1, remark: '' },
      { id: 802, name: 'Drinks', order: 2, remark: 'Abnahme 400 bis 1600' },
    ],
    '/projects/1/projectequipment': [
      pos(901, 1, 104, 2, 2, 801, 1, { name: 'Cocktailbar 4 Stunden' }),
      pos(902, 1, 100, 1, 2, 801, 2, { parent: ref('projectequipment', 901), name: 'Barmodul Eiche' }),
      pos(903, 1, 102, 4, 8, 801, 3, { parent: ref('projectequipment', 901), name: 'Barkeeper' }),
      pos(904, 1, 101, 1600, 1600, 802, 1, { name: 'Maximal-Abnahmemenge' }),
      pos(905, 1, 100, 1, 1, 801, 4, { name: 'Barmodul Eiche', planperiod_start: '2026-06-01T10:00:00+02:00', planperiod_end: '2026-06-02T02:00:00+02:00' }),
      pos(906, 1, 103, 5, 5, 802, 2, { parent: ref('projectequipment', 999), name: 'Eiswürfel' }),
    ],
    '/projects/2/projectequipmentgroup': [{ id: 811, name: 'Bar', order: 1, remark: '' }],
    '/projects/2/projectequipment': [pos(911, 2, 100, 1, 1, 811, 1, { name: 'Barmodul Eiche' })],
  };
}

module.exports = { createFakeRentman, lagerDaten, kontakteDaten, projekteDaten, STATUS, ref };

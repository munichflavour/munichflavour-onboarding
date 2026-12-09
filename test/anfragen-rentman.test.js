const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'modules', 'anfragen', 'rentmanWrite.js');
const TOKEN = 'geheim-token-123';

// Simulierte Rentman-API: zeichnet jeden Aufruf auf, antwortet über eine Funktion.
function stub(handler) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(String(url));
    const call = { method: opts.method, path: u.pathname, query: Object.fromEntries(u.searchParams), body: opts.body ? JSON.parse(opts.body) : undefined, headers: opts.headers, url: String(url) };
    calls.push(call);
    const r = await handler(call, calls.length);
    return r instanceof Response ? r : new Response(JSON.stringify(r), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}

async function withApi(handler, fn) {
  const saved = process.env.RENTMAN_API;
  process.env.RENTMAN_API = TOKEN;
  const mod = require('../modules/anfragen/rentmanWrite');
  mod._reset();
  mod._setSleep(async () => {});
  const s = stub(handler);
  try { return await fn(mod, s.calls); }
  finally { s.restore(); if (saved === undefined) delete process.env.RENTMAN_API; else process.env.RENTMAN_API = saved; }
}

const CONTACTS = [
  { id: 1, displayname: 'Müller GmbH', type: 'company', email_1: 'info@mueller.de', phone_1: '089 1', visit_street: 'Leopoldstraße', visit_number: '5', visit_postalcode: '80802', visit_city: 'München', folder: '/folders/33' },
  { id: 2, displayname: 'Alte Schmiede', type: 'company', email_1: null, phone_1: null, visit_street: 'Hauptstr.', visit_number: '12', visit_postalcode: '80331', visit_city: 'München', folder: '/folders/35' },
];

test('createProjectFromTemplate schickt template und start_date und liefert die ID aus data.path', async () => {
  await withApi(() => ({ data: { path: '/projects/3109' } }), async (r, calls) => {
    const id = await r.createProjectFromTemplate(7, '2027-05-01');
    assert.equal(id, 3109);
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].path, '/projects/:createFromTemplate');
    assert.deepEqual(calls[0].body, { template: 7, start_date: '2027-05-01' });
    assert.equal(calls[0].headers.Authorization, `Bearer ${TOKEN}`);
  });
});

test('renameProject liefert die Projektnummer', async () => {
  await withApi(() => ({ data: { id: 3109, number: 2345, name: 'X' } }), async (r, calls) => {
    assert.deepEqual(await r.renameProject(3109, 'Firmenfeier'), { number: 2345 });
    assert.equal(calls[0].method, 'PUT');
    assert.equal(calls[0].path, '/projects/3109');
    assert.deepEqual(calls[0].body, { name: 'Firmenfeier' });
  });
});

test('setClient schickt Nummern statt Pfade und copy_data true', async () => {
  await withApi(() => ({ data: {} }), async (r, calls) => {
    await r.setClient(3109, 11, 22);
    assert.equal(calls[0].path, '/projects/3109/:setClient');
    assert.deepEqual(calls[0].body, { client: 11, contact_person: 22, copy_data: true });
    await r.setClient(3109, 11, null);
    assert.deepEqual(calls[1].body, { client: 11, copy_data: true });
  });
});

test('setLocation schickt Nummer, copy_data false und lässt Strecke und Fahrzeit berechnen', async () => {
  await withApi(() => ({ data: {} }), async (r, calls) => {
    await r.setLocation(3109, 12);
    assert.equal(calls[0].path, '/projects/3109/:setLocation');
    assert.deepEqual(calls[0].body, { location: 12, copy_data: false, apply_distances: true });
  });
});

test('createContact für Ort setzt folder 35 und Besuchsadresse', async () => {
  await withApi(() => ({ data: { id: 99 } }), async (r, calls) => {
    const id = await r.createContact({ type: 'company', name: 'Schloss Test', folder: '/folders/35', visit: { street: 'Weg', number: '1', postalcode: '80333', city: 'München' } });
    assert.equal(id, 99);
    assert.equal(calls[0].path, '/contacts');
    assert.equal(calls[0].body.folder, '/folders/35');
    assert.equal(calls[0].body.name, 'Schloss Test');
    assert.equal(calls[0].body.visit_street, 'Weg');
    assert.equal(calls[0].body.visit_number, '1');
    assert.equal(calls[0].body.visit_postalcode, '80333');
    assert.equal(calls[0].body.visit_city, 'München');
    for (const art of ['mailing', 'invoice']) {
      assert.equal(calls[0].body[`${art}_street`], 'Weg');
      assert.equal(calls[0].body[`${art}_number`], '1');
      assert.equal(calls[0].body[`${art}_postalcode`], '80333');
      assert.equal(calls[0].body[`${art}_city`], 'München');
    }
  });
});

test('createContact ohne Adresse schickt keine Adressfelder', async () => {
  await withApi(() => ({ data: { id: 99 } }), async (r, calls) => {
    await r.createContact({ type: 'private', name: 'Erika', folder: '/folders/33' });
    assert.deepEqual(Object.keys(calls[0].body).filter(k => /_(street|number|postalcode|city)$/.test(k)), []);
  });
});

test('createContactPerson schickt Felder und liefert ID', async () => {
  await withApi(() => ({ data: { id: 5 } }), async (r, calls) => {
    assert.equal(await r.createContactPerson(11, { firstname: 'A', lastname: 'B', email: 'a@b.de', phone: '1' }), 5);
    assert.equal(calls[0].path, '/contacts/11/contactpersons');
    assert.deepEqual(calls[0].body, { firstname: 'A', lastname: 'B', email: 'a@b.de', phone: '1' });
  });
});

test('listContactPersons und listTemplates (zwischengespeichert)', async () => {
  await withApi(call => call.path.endsWith('contactpersons')
    ? { data: [{ id: 1, firstname: 'A', lastname: 'B', email: 'x@y.de', phone: '1' }] }
    : { data: [{ id: 3, name: 'Vorlage' }] }, async (r, calls) => {
    assert.deepEqual(await r.listContactPersons(11), [{ id: 1, firstname: 'A', lastname: 'B', email: 'x@y.de' }]);
    assert.deepEqual(await r.listTemplates(), [{ id: 3, name: 'Vorlage' }]);
    await r.listTemplates();
    assert.equal(calls.filter(c => c.path === '/projecttemplates').length, 1);
  });
});

test('findContacts sucht zuerst per E-Mail', async () => {
  await withApi(call => call.query.email_1 ? { data: [CONTACTS[0]] } : { data: CONTACTS }, async (r, calls) => {
    const res = await r.findContacts({ email: 'info@mueller.de', name: 'egal' });
    assert.equal(res.length, 1);
    assert.deepEqual(res[0], { id: 1, name: 'Müller GmbH', type: 'company', email: 'info@mueller.de', phone: '089 1', visit: { street: 'Leopoldstraße', number: '5', postalcode: '80802', city: 'München' } });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].query.email_1, 'info@mueller.de');
  });
});

test('findContacts ohne E-Mail-Treffer sucht nach Name in der zwischengespeicherten Liste', async () => {
  await withApi(call => call.query.email_1 ? { data: [] } : { data: CONTACTS }, async (r, calls) => {
    const res = await r.findContacts({ email: 'neu@x.de', name: 'schmiede' });
    assert.deepEqual(res.map(x => x.id), [2]);
    await r.findContacts({ name: 'müller' });
    assert.equal(calls.filter(c => c.path === '/contacts' && !c.query.email_1).length, 1);
  });
});

test('Liste folgt next_page_url bis zum Ende', async () => {
  await withApi(call => call.query.page === '2'
    ? { data: [CONTACTS[1]], next_page_url: null }
    : { data: [CONTACTS[0]], next_page_url: 'https://api.rentman.net/contacts?limit=1500&page=2' }, async (r, calls) => {
    const res = await r.findContacts({ name: 'e' });
    assert.equal(res.length, 2);
    assert.equal(calls.length, 2);
  });
});

test('findLocations: Adressgleichheit trotz Straßen-Schreibweise oder Name enthält query, höchstens 10', async () => {
  await withApi(() => ({ data: CONTACTS }), async (r) => {
    assert.deepEqual((await r.findLocations({ street: 'Hauptstraße', postalcode: '80331' })).map(x => x.id), [2]);
    assert.deepEqual((await r.findLocations({ street: ' hauptstr.', postalcode: '80000' })).map(x => x.id), []);
    assert.deepEqual((await r.findLocations({ query: 'MÜLLER' })).map(x => x.id), [1]);
  });
  const many = Array.from({ length: 30 }, (_, i) => ({ ...CONTACTS[0], id: 100 + i }));
  await withApi(() => ({ data: many }), async (r) => {
    assert.equal((await r.findLocations({ query: 'müller' })).length, 10);
  });
});

test('createContact macht den Kontaktcache ungültig', async () => {
  await withApi(call => call.method === 'POST' ? { data: { id: 50 } } : { data: CONTACTS }, async (r, calls) => {
    await r.findLocations({ query: 'müller' });
    await r.createContact({ type: 'company', name: 'N', folder: '/folders/33' });
    await r.findLocations({ query: 'müller' });
    assert.equal(calls.filter(c => c.method === 'GET' && c.path === '/contacts').length, 2);
  });
});

test('429 wird bei GET wiederholt', async () => {
  await withApi((call, n) => n < 3 ? new Response('{}', { status: 429 }) : { data: [{ id: 1, name: 'V' }] }, async (r, calls) => {
    assert.deepEqual(await r.listTemplates(), [{ id: 1, name: 'V' }]);
    assert.equal(calls.length, 3);
  });
});

test('Schreibaufrufe werden nie wiederholt, Netzfehler ist unsicher', async () => {
  await withApi(() => new Response('{}', { status: 429 }), async (r, calls) => {
    await assert.rejects(r.setLocation(1, 2), e => e.status === 429);
    assert.equal(calls.length, 1);
  });
  await withApi(() => { throw new TypeError('fetch failed'); }, async (r, calls) => {
    await assert.rejects(r.createContact({ type: 'private', name: 'x', folder: '/folders/33' }), e => e.status === 502 && e.unsicher === true);
    assert.equal(calls.length, 1);
  });
});

test('kein DELETE möglich: Quelltext enthält kein "DELETE", request lehnt andere Methoden ab', async () => {
  const src = fs.readFileSync(SRC, 'utf8');
  assert.doesNotMatch(src, /DELETE/);
  await withApi(() => ({ data: {} }), async (r, calls) => {
    for (const m of ['DELETE', 'PATCH', 'HEAD']) await assert.rejects(r._request(m, '/contacts/1'), e => e.status === 405);
    await assert.rejects(r._request('GET', '/contacts/../x'), e => e.status === 400);
    assert.equal(calls.length, 0);
  });
});

test('fehlender Schlüssel wirft 503', async () => {
  const saved = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() === 'RENTMAN_API'));
  Object.keys(saved).forEach(k => delete process.env[k]);
  const r = require('../modules/anfragen/rentmanWrite');
  r._reset();
  try { await assert.rejects(r.listTemplates(), e => e.status === 503); }
  finally { Object.assign(process.env, saved); }
});

test('Schlüssel taucht in Fehlermeldungen nicht auf', async () => {
  await withApi(() => new Response(`{"error":"${TOKEN}"}`, { status: 500 }), async (r) => {
    await assert.rejects(r.listTemplates(), e => e.status === 500 && !e.message.includes(TOKEN));
  });
  await withApi(() => { throw new Error(`boom ${TOKEN}`); }, async (r) => {
    await assert.rejects(r.listTemplates(), e => !e.message.includes(TOKEN));
  });
});

test('projectUrl', () => {
  assert.equal(require('../modules/anfragen/rentmanWrite').projectUrl(3109), 'https://munichflavour.rentmanapp.com/#/projects/3109/details');
});

test('2xx ohne brauchbaren Inhalt bei Schreibaufrufen ist unsicher', async () => {
  const unsicher = e => e.status === 502 && e.unsicher === true;
  for (const reply of [() => ({}), () => new Response('<html>', { status: 200 })]) {
    await withApi(reply, async (r) => {
      await assert.rejects(r.createProjectFromTemplate(7, '2027-05-01'), unsicher);
      await assert.rejects(r.createContact({ type: 'company', name: 'N', folder: '/folders/33' }), unsicher);
      await assert.rejects(r.renameProject(1, 'x'), unsicher);
    });
  }
});

test('502 und 504 bei Schreibaufruf sind unsicher, bei GET nicht', async () => {
  for (const st of [502, 504]) {
    await withApi(() => new Response('{}', { status: st }), async (r) => {
      await assert.rejects(r.setLocation(1, 2), e => e.status === st && e.unsicher === true);
    });
  }
  await withApi(() => new Response('{}', { status: 504 }), async (r) => {
    await assert.rejects(r.listContactPersons(1), e => e.status === 504 && !e.unsicher);
  });
});

test('jeder 5xx bei POST und PUT ist unsicher, 4xx nicht, GET 500 nicht', async () => {
  for (const st of [500, 503]) {
    await withApi(() => new Response('{}', { status: st }), async (r) => {
      await assert.rejects(r.createContact({ type: 'company', name: 'N', folder: '/folders/33' }), e => e.status === st && e.unsicher === true);
      await assert.rejects(r.createProjectFromTemplate(7, '2027-05-01'), e => e.status === st && e.unsicher === true);
      await assert.rejects(r.renameProject(1, 'x'), e => e.status === st && e.unsicher === true);
    });
  }
  await withApi(() => new Response('{}', { status: 422 }), async (r) => {
    await assert.rejects(r.createContact({ type: 'company', name: 'N', folder: '/folders/33' }), e => e.status === 422 && !e.unsicher);
  });
  await withApi(() => new Response('{}', { status: 500 }), async (r) => {
    await assert.rejects(r.listContactPersons(1), e => e.status === 500 && !e.unsicher);
  });
});

test('Namenssuche ignoriert doppelte Leerzeichen und Wortreihenfolge', async () => {
  const list = [{ ...CONTACTS[0], id: 7, displayname: 'Sophie  Schwarz', email_1: null }];
  await withApi(() => ({ data: list }), async (r) => {
    assert.deepEqual((await r.findContacts({ name: 'sophie schwarz' })).map(x => x.id), [7]);
    assert.deepEqual((await r.findContacts({ name: 'Schwarz  Sophie' })).map(x => x.id), [7]);
  });
});

test('E-Mail wird auch ohne Beachtung von Groß und Klein gefunden', async () => {
  await withApi(call => call.query.email_1 ? { data: [] } : { data: CONTACTS }, async (r) => {
    assert.deepEqual((await r.findContacts({ email: 'INFO@Mueller.de', name: 'zzz' })).map(x => x.id), [1]);
  });
});

test('4xx: Rentmans Meldung landet gekürzt und ohne Schlüssel in err.detail', async () => {
  await withApi(() => new Response(JSON.stringify({ code: 400, message: 'Validation failed', errors: [{ field: 'client', message: 'Invalid reference' }] }), { status: 400, headers: { 'content-type': 'application/json' } }), async (r) => {
    await assert.rejects(r.setClient(3116, 6772), e => e.status === 400 && /Validation failed/.test(e.detail) && /client/.test(e.detail) && /Invalid reference/.test(e.detail));
  });
  await withApi(() => new Response(`Bad ${TOKEN} ` + 'x'.repeat(2000), { status: 400 }), async (r) => {
    await assert.rejects(r.setClient(1, 2), e => e.detail.length <= 300 && !e.detail.includes(TOKEN) && !e.message.includes(TOKEN));
  });
  await withApi(() => new Response('', { status: 404 }), async (r) => {
    await assert.rejects(r.setClient(1, 2), e => e.status === 404 && e.detail === '');
  });
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

process.env.RENTMAN_API = 'test-token';
const rentmanWrite = require('../modules/anfragen/rentmanWrite');

let P, admin, emp;
test.before(async () => {
  P = await startPortal();
  P.addUser('chef', 'passwort-chef-1', 'admin');
  P.addUser('mitarbeiter', 'passwort-mit-1', 'employee');
  admin = P.client(); emp = P.client();
  await admin.login('chef', 'passwort-chef-1');
  await emp.login('mitarbeiter', 'passwort-mit-1');
});
test.after(() => P.close());
test.beforeEach(() => { rentmanWrite._reset(); rentmanWrite._setSleep(async () => {}); });

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

// Rentman-Attrappe: zählt Aufrufe je Pfad, antwortet wie die echte API. fail(pfad) kann eine Antwort ersetzen.
function fakeRentman({ fail = () => null, delay = 0 } = {}) {
  const real = globalThis.fetch;
  const calls = [];
  let nextContact = 100, nextPerson = 200;
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(String(url));
    if (u.host !== 'api.rentman.net') return real(url, opts);
    const call = { method: opts.method || 'GET', path: u.pathname, body: opts.body ? JSON.parse(opts.body) : undefined };
    calls.push(call);
    if (delay) await new Promise(r => setTimeout(r, delay));
    const f = fail(call, calls);
    if (f) return f;
    const p = call.path;
    if (call.method === 'POST' && p === '/contacts') return json({ data: { id: nextContact++ } });
    if (call.method === 'POST' && /^\/contacts\/\d+\/contactpersons$/.test(p)) return json({ data: { id: nextPerson++ } });
    if (call.method === 'POST' && p === '/projects/:createFromTemplate') return json({ data: { path: '/projects/500' } });
    let m;
    if (call.method === 'PUT' && (m = p.match(/^\/projects\/(\d+)$/))) return json({ data: { id: Number(m[1]), number: 2701, name: call.body.name } });
    if (call.method === 'POST' && /^\/projects\/\d+\/:set(Client|Location)$/.test(p)) return json({ data: {} });
    return json({ error: 'unbekannt' }, 404);
  };
  const count = (method, path) => calls.filter(c => c.method === method && (path instanceof RegExp ? path.test(c.path) : c.path === path)).length;
  return { calls, count, restore() { globalThis.fetch = real; } };
}

const f = (label, value) => ({ key: label, label, value });
function insert({ felder, status = 'neu' } = {}) {
  return Number(P.db.prepare("INSERT INTO anfragen (quelle, eingang_at, felder, status) VALUES ('netlify', ?, ?, ?)")
    .run(new Date().toISOString(), JSON.stringify(felder || [f('Name', 'Erika Muster'), f('Datum', '12.06.2027')]), status).lastInsertRowid);
}
const row = id => P.db.prepare('SELECT * FROM anfragen WHERE id = ?').get(id);
const prog = id => JSON.parse(row(id).fortschritt || 'null');
const anlegen = (id, body) => admin.call('POST', `/api/anfragen/${id}/anlegen`, body);

const neuKunde = { neu: { type: 'private', name: 'Erika Muster', firstname: 'Erika', surname: 'Muster', email: 'erika@example.com', phone: '0171 1' } };
const basis = (extra = {}) => ({ projektname: 'Erika Muster - Geburtstag', start: '2027-06-12', vorlageId: 7,
  kunde: neuKunde, ansprechpartner: null, ort: { art: 'keiner' }, ...extra });

test('Mitarbeiter bekommt 403 beim Anlegen', async () => {
  const id = insert();
  assert.equal((await emp.call('POST', `/api/anfragen/${id}/anlegen`, basis())).status, 403);
  assert.equal(row(id).status, 'neu');
});

test('legt neuen Kunden, Projekt, Name und Kunde in dieser Reihenfolge an', async () => {
  const fr = fakeRentman();
  try {
    const id = insert();
    const r = await anlegen(id, basis({ ansprechpartner: { neu: { firstname: 'Erika', lastname: 'Muster', email: 'erika@example.com' } } }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(fr.calls.map(c => `${c.method} ${c.path}`), [
      'POST /contacts', 'POST /contacts/100/contactpersons', 'POST /projects/:createFromTemplate',
      'PUT /projects/500', 'POST /projects/500/:setClient',
    ]);
    assert.equal(fr.calls[0].body.folder, '/folders/33');
    assert.equal(fr.calls[0].body.type, 'private');
    assert.equal(fr.calls[0].body.email_1, 'erika@example.com');
    assert.equal(fr.calls[0].body.visit_street, undefined);
    assert.deepEqual(fr.calls[2].body, { template: 7, start_date: '2027-06-12' });
    assert.equal(fr.calls[3].body.name, 'Erika Muster - Geburtstag');
    assert.equal(fr.calls[4].body.client, 100);
    assert.equal(fr.calls[4].body.contact_person, 200);
    assert.equal(r.json.projektId, 500);
    assert.equal(r.json.projektNummer, 2701);
    assert.equal(r.json.url, 'https://munichflavour.rentmanapp.com/#/projects/500/details');
    assert.deepEqual(r.json.todo, ['Notiz im Projekt ausfüllen', 'Ort setzen']);
    const a = row(id);
    assert.equal(a.status, 'angelegt');
    assert.equal(a.rentman_project_id, 500);
    assert.equal(String(a.rentman_project_number), '2701');
    assert.ok(a.status_by); assert.ok(a.status_at);
    const p = prog(id);
    assert.equal(p.kundeId, 100); assert.equal(p.ansprechpartnerId, 200); assert.equal(p.projektId, 500);
    assert.equal(p.name, true); assert.equal(p.kunde, true);
  } finally { fr.restore(); }
});

test('vorhandener Kunde: kein POST /contacts', async () => {
  const fr = fakeRentman();
  try {
    const id = insert();
    const r = await anlegen(id, basis({ kunde: { id: 42 }, ansprechpartner: { id: 9 } }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(fr.count('POST', '/contacts'), 0);
    assert.equal(fr.count('POST', /contactpersons/), 0);
    const sc = fr.calls.find(c => c.path === '/projects/500/:setClient');
    assert.equal(sc.body.client, 42);
    assert.equal(sc.body.contact_person, 9);
  } finally { fr.restore(); }
});

test('zwei gleichzeitige Anfragen: genau ein createFromTemplate, die zweite bekommt 409', async () => {
  const fr = fakeRentman({ delay: 20 });
  try {
    const id = insert();
    const [a, b] = await Promise.all([anlegen(id, basis()), anlegen(id, basis())]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    const abgelehnt = a.status === 409 ? a : b;
    assert.equal(abgelehnt.json.error, 'Wird gerade angelegt oder ist schon angelegt');
    assert.equal(fr.count('POST', '/projects/:createFromTemplate'), 1);
    assert.equal(fr.count('POST', '/contacts'), 1);
  } finally { fr.restore(); }
});

test('Fehler bei createFromTemplate: Kunde gespeichert, Status in_arbeit; fortsetzen legt keinen zweiten Kunden an und beendet', async () => {
  let broken = true;
  const fr = fakeRentman({ fail: c => (broken && c.path === '/projects/:createFromTemplate' ? json({}, 422) : null) });
  try {
    const id = insert();
    const r = await anlegen(id, basis());
    assert.equal(r.status, 502);
    assert.equal(r.json.fortschritt.kundeId, 100);
    assert.match(r.json.error, /Kunde/);
    assert.doesNotMatch(r.json.error, /Bitte in Rentman prüfen/);
    assert.equal(row(id).status, 'in_arbeit');
    assert.equal(prog(id).kundeId, 100);
    // ohne fortsetzen: gesperrt
    assert.equal((await anlegen(id, basis())).status, 409);
    broken = false;
    const r2 = await anlegen(id, basis({ fortsetzen: true }));
    assert.equal(r2.status, 200, JSON.stringify(r2.json));
    assert.equal(fr.count('POST', '/contacts'), 1);
    assert.equal(fr.count('POST', '/projects/:createFromTemplate'), 2);
    assert.equal(row(id).status, 'angelegt');
    // fortsetzen nach Abschluss: 409
    assert.equal((await anlegen(id, basis({ fortsetzen: true }))).status, 409);
  } finally { fr.restore(); }
});

test('Fehler nach Projektanlage nennt Projekt mit Link', async () => {
  const fr = fakeRentman({ fail: c => (c.path === '/projects/500/:setClient' ? json({}, 422) : null) });
  try {
    const id = insert();
    const r = await anlegen(id, basis());
    assert.equal(r.status, 502);
    assert.match(r.json.error, /Projekt 2701/);
    assert.match(r.json.error, /https:\/\/munichflavour\.rentmanapp\.com\/#\/projects\/500\/details/);
    assert.equal(r.json.fortschritt.projektId, 500);
    assert.equal(r.json.fortschritt.name, true);
    assert.equal(r.json.fortschritt.projektNummer, 2701);
  } finally { fr.restore(); }
});

test('unsicherer Schritt: Hinweis, fortsetzen nur mit Bestätigung, gefundene ID wird übernommen', async () => {
  let broken = true;
  const fr = fakeRentman({ fail: c => (broken && c.path === '/projects/:createFromTemplate' ? json({}, 504) : null) });
  try {
    const id = insert();
    const r = await anlegen(id, basis());
    assert.equal(r.status, 502);
    assert.match(r.json.error, /Bitte in Rentman prüfen, ob ‚Projekt‘ angelegt wurde, bevor du es erneut versuchst\./);
    assert.deepEqual(r.json.fortschritt.unsicher, { schritt: 'projektId' });
    assert.equal(row(id).status, 'in_arbeit');
    broken = false;
    const ohne = await anlegen(id, basis({ fortsetzen: true }));
    assert.equal(ohne.status, 409);
    assert.match(ohne.json.error, /Bitte in Rentman prüfen, ob ‚Projekt‘ angelegt wurde/);
    const falsch = await anlegen(id, basis({ fortsetzen: true, bestaetigt: { schritt: 'kundeId', vorhandeneId: null } }));
    assert.equal(falsch.status, 409);
    assert.equal(fr.count('POST', '/projects/:createFromTemplate'), 1);
    const ok = await anlegen(id, basis({ fortsetzen: true, bestaetigt: { schritt: 'projektId', vorhandeneId: 777 } }));
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(ok.json.projektId, 777);
    assert.equal(fr.count('POST', '/projects/:createFromTemplate'), 1);
    assert.equal(fr.count('PUT', '/projects/777'), 1);
    assert.equal(prog(id).unsicher, undefined);
    assert.equal(row(id).rentman_project_id, 777);
  } finally { fr.restore(); }
});

test('unsicherer Schritt, nicht angelegt: vorhandeneId null legt neu an', async () => {
  let broken = true;
  const fr = fakeRentman({ fail: c => (broken && c.path === '/contacts' ? json({}, 502) : null) });
  try {
    const id = insert();
    const r = await anlegen(id, basis());
    assert.equal(r.status, 502);
    assert.match(r.json.error, /ob ‚Kunde‘ angelegt wurde/);
    broken = false;
    const ok = await anlegen(id, basis({ fortsetzen: true, bestaetigt: { schritt: 'kundeId', vorhandeneId: null } }));
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(fr.count('POST', '/contacts'), 2);
    assert.equal(prog(id).kundeId, 100);
  } finally { fr.restore(); }
});

test('ort kunde mit neuem Kunden: Besuchsadresse am Kunden, setLocation mit Kunden-ID', async () => {
  const fr = fakeRentman();
  try {
    const id = insert();
    const r = await anlegen(id, basis({ ort: { art: 'kunde', strasse: 'Leopoldstraße', hausnummer: '5', plz: '80802', ort: 'München' } }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const c = fr.calls[0];
    assert.equal(c.path, '/contacts');
    assert.equal(c.body.visit_street, 'Leopoldstraße'); assert.equal(c.body.visit_number, '5');
    assert.equal(c.body.visit_postalcode, '80802'); assert.equal(c.body.visit_city, 'München');
    const sl = fr.calls.find(x => x.path === '/projects/500/:setLocation');
    assert.equal(sl.body.location, 100);
    assert.equal(fr.count('POST', '/contacts'), 1);
    assert.deepEqual(r.json.todo, ['Notiz im Projekt ausfüllen']);
    assert.equal(prog(id).ort, true);
  } finally { fr.restore(); }
});

test('ort neu: Kontakt im Ordner 35', async () => {
  const fr = fakeRentman();
  try {
    const id = insert();
    const r = await anlegen(id, basis({ kunde: { id: 42 }, ort: { art: 'neu', name: 'Schloss Test', strasse: 'Weg', hausnummer: '1', plz: '80333', ort: 'München' } }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const c = fr.calls.find(x => x.path === '/contacts');
    assert.equal(c.body.folder, '/folders/35');
    assert.equal(c.body.type, 'company');
    assert.equal(c.body.name, 'Schloss Test');
    assert.equal(c.body.visit_street, 'Weg'); assert.equal(c.body.visit_city, 'München');
    const sl = fr.calls.find(x => x.path === '/projects/500/:setLocation');
    assert.equal(sl.body.location, 100);
    assert.equal(fr.calls.at(-1).path, '/projects/500/:setLocation');
    const p = prog(id);
    assert.equal(p.ortId, 100); assert.equal(p.ort, true);
  } finally { fr.restore(); }
});

test('ort vorhanden: setLocation mit dieser ID', async () => {
  const fr = fakeRentman();
  try {
    const id = insert();
    const r = await anlegen(id, basis({ kunde: { id: 42 }, ort: { art: 'vorhanden', id: 61 } }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(fr.count('POST', '/contacts'), 0);
    assert.equal(fr.calls.find(x => x.path === '/projects/500/:setLocation').body.location, 61);
  } finally { fr.restore(); }
});

test('ohne Startdatum 400, nichts in Rentman', async () => {
  const fr = fakeRentman();
  try {
    const id = insert();
    const bad = [
      basis({ start: undefined }), basis({ start: '2027-02-30' }), basis({ start: '12.06.2027' }),
      basis({ projektname: '  ' }), basis({ vorlageId: null }), basis({ vorlageId: 0 }), basis({ vorlageId: 1.5 }),
      basis({ kunde: null }), basis({ kunde: { neu: { name: '' } } }), basis({ kunde: { id: 'x' } }),
      basis({ ort: { art: 'irgendwo' } }), basis({ ort: { art: 'neu', name: '' } }), basis({ ort: { art: 'vorhanden' } }),
      basis({ ort: undefined }), basis({ ansprechpartner: { neu: {} } }),
    ];
    for (const b of bad) {
      const r = await anlegen(id, b);
      assert.equal(r.status, 400, JSON.stringify(b));
      assert.ok(r.json.error);
    }
    assert.equal(fr.calls.length, 0);
    assert.equal(row(id).status, 'neu');
    assert.equal((await anlegen(999999, basis())).status, 404);
  } finally { fr.restore(); }
});

test('todo enthält Zeitraum bei mehrtägiger Anfrage', async () => {
  const fr = fakeRentman();
  try {
    const id = insert({ felder: [f('Name', 'Erika Muster'), f('Datum', '12.06.2027 bis 14.06.2027')] });
    const r = await anlegen(id, basis({ ort: { art: 'vorhanden', id: 61 } }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json.todo, ['Notiz im Projekt ausfüllen', 'Zeitraum bis 14.06.2027 anpassen']);
    const id2 = insert();
    const r2 = await anlegen(id2, basis({ end: '2027-06-13' }));
    assert.deepEqual(r2.json.todo, ['Notiz im Projekt ausfüllen', 'Zeitraum bis 13.06.2027 anpassen', 'Ort setzen']);
  } finally { fr.restore(); }
});

test('bereits angelegt: 409', async () => {
  const fr = fakeRentman();
  try {
    const id = insert({ status: 'angelegt' });
    const r = await anlegen(id, basis());
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'Wird gerade angelegt oder ist schon angelegt');
    assert.equal((await anlegen(insert({ status: 'abgelehnt' }), basis({ fortsetzen: true }))).status, 409);
    assert.equal(fr.calls.length, 0);
  } finally { fr.restore(); }
});

test('fortsetzen während ein Lauf noch arbeitet: 409, nichts doppelt', async () => {
  let broken = true;
  const fr = fakeRentman({ delay: 30, fail: c => (broken && c.path === '/projects/:createFromTemplate' ? json({}, 422) : null) });
  try {
    const id = insert();
    assert.equal((await anlegen(id, basis())).status, 502);
    broken = false;
    const [a, b] = await Promise.all([anlegen(id, basis({ fortsetzen: true })), anlegen(id, basis({ fortsetzen: true }))]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    assert.equal(fr.count('POST', '/projects/:createFromTemplate'), 2);
  } finally { fr.restore(); }
});

const setRow = (id, status, fortschritt) => P.db.prepare('UPDATE anfragen SET status = ?, fortschritt = ? WHERE id = ?').run(status, fortschritt, id);

test('während eines Schritts ist er als unsicher gespeichert, danach nicht mehr', async () => {
  let id, seen = null;
  const fr = fakeRentman({ fail: c => { if (c.path === '/projects/:createFromTemplate') seen = prog(id).unsicher; return null; } });
  try {
    id = insert();
    const r = await anlegen(id, basis());
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(seen, { schritt: 'projektId' });
    assert.equal(prog(id).unsicher, undefined);
  } finally { fr.restore(); }
});

test('Absturz mitten im Schritt: fortsetzen verlangt Bestätigung, gefundene ID ohne neuen Aufruf', async () => {
  const fr = fakeRentman();
  try {
    const id = insert();
    setRow(id, 'in_arbeit', JSON.stringify({ kundeId: 100, unsicher: { schritt: 'projektId' } }));
    const ohne = await anlegen(id, basis({ fortsetzen: true }));
    assert.equal(ohne.status, 409);
    assert.match(ohne.json.error, /ob ‚Projekt‘ angelegt wurde/);
    assert.equal(fr.calls.length, 0);
    const ok = await anlegen(id, basis({ fortsetzen: true, bestaetigt: { schritt: 'projektId', vorhandeneId: 640 } }));
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(fr.count('POST', '/projects/:createFromTemplate'), 0);
    assert.equal(fr.count('POST', '/contacts'), 0);
    assert.equal(ok.json.projektId, 640);
  } finally { fr.restore(); }
});

test('nicht lesbarer Fortschritt: 409, nichts geändert, nichts in Rentman', async () => {
  const fr = fakeRentman();
  try {
    const id = insert();
    setRow(id, 'in_arbeit', '{kaputt');
    const r = await anlegen(id, basis({ fortsetzen: true }));
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'Fortschritt nicht lesbar. Bitte in Rentman prüfen, was schon angelegt ist.');
    assert.equal(row(id).fortschritt, '{kaputt');
    assert.equal(row(id).status, 'in_arbeit');
    assert.equal(fr.calls.length, 0);
  } finally { fr.restore(); }
});

test('ohne Rentman-Token 503, Status bleibt neu', async () => {
  const fr = fakeRentman();
  const keys = Object.keys(process.env).filter(k => k.toUpperCase() === 'RENTMAN_API');
  const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  keys.forEach(k => delete process.env[k]);
  try {
    const id = insert();
    const r = await anlegen(id, basis());
    assert.equal(r.status, 503);
    assert.equal(r.json.error, 'Rentman ist nicht eingerichtet.');
    assert.equal(row(id).status, 'neu');
    assert.equal(row(id).fortschritt, null);
    assert.equal(fr.calls.length, 0);
  } finally { Object.assign(process.env, saved); fr.restore(); }
});

test('Hinweis bei Schritten ohne Anlage nennt, was gesetzt wurde', async () => {
  const faelle = [
    ['PUT', /^\/projects\/500$/, 'name', 'ob der Projektname gesetzt wurde'],
    ['POST', /:setClient$/, 'kunde', 'ob der Kunde am Projekt gesetzt wurde'],
    ['POST', /:setLocation$/, 'ort', 'ob der Ort am Projekt gesetzt wurde'],
    ['POST', /^\/contacts$/, 'ortId', 'ob ‚Ort‘ angelegt wurde'],
  ];
  for (const [method, re, schritt, text] of faelle) {
    const fr = fakeRentman({ fail: c => (c.method === method && re.test(c.path) && (schritt !== 'ortId' || c.body.folder === '/folders/35') ? json({}, 502) : null) });
    try {
      const id = insert();
      const r = await anlegen(id, basis({ kunde: { id: 42 }, ort: { art: 'neu', name: 'Halle', plz: '80333' } }));
      assert.equal(r.status, 502);
      assert.deepEqual(r.json.fortschritt.unsicher, { schritt });
      assert.ok(r.json.error.includes(`Bitte in Rentman prüfen, ${text}, bevor du es erneut versuchst.`), r.json.error);
    } finally { fr.restore(); }
  }
});

test('hängende Anfrage kann abgelehnt werden, Fortschritt bleibt; nicht während eines Laufs', async () => {
  const fr = fakeRentman({ delay: 30 });
  try {
    const id = insert();
    setRow(id, 'in_arbeit', JSON.stringify({ kundeId: 100 }));
    const r = await admin.call('POST', `/api/anfragen/${id}/ablehnen`);
    assert.equal(r.status, 200);
    assert.equal(row(id).status, 'abgelehnt');
    assert.equal(prog(id).kundeId, 100);
    // wieder geöffnet: gespeicherter Kunde wird übernommen, kein zweiter
    assert.equal((await admin.call('POST', `/api/anfragen/${id}/oeffnen`)).status, 200);
    const id2 = insert();
    const lauf = anlegen(id2, basis());
    await new Promise(res => setTimeout(res, 10));
    const abl = await admin.call('POST', `/api/anfragen/${id2}/ablehnen`);
    assert.equal(abl.status, 409);
    assert.equal((await lauf).status, 200);
    assert.equal(row(id2).status, 'angelegt');
    const neu = await anlegen(id, basis());
    assert.equal(neu.status, 200, JSON.stringify(neu.json));
    assert.equal(fr.calls.filter(c => c.path === '/contacts').length, 1);   // nur der Kunde von id2
  } finally { fr.restore(); }
});

test('4xx von Rentman: Meldung steht im Fehler und im Log', async () => {
  const fr = fakeRentman({ fail: c => (c.path === '/projects/500/:setClient' ? json({ message: 'Invalid value for client' }, 400) : null) });
  const logs = [];
  const realErr = console.error;
  console.error = (...a) => logs.push(a);
  try {
    const id = insert();
    const r = await anlegen(id, basis());
    assert.equal(r.status, 502);
    assert.match(r.json.error, /Rentman meldet: Invalid value for client/);
    const line = logs.find(a => a[0] === '[anfragen] Anlegen in Rentman fehlgeschlagen');
    assert.equal(line[1].detail, 'Invalid value for client');
    assert.equal(line[1].schritt, 'kunde');
  } finally { console.error = realErr; fr.restore(); }
});

test('neuer Firmenkunde ohne Ansprechpartner: 400, nichts in Rentman', async () => {
  const fr = fakeRentman();
  try {
    const id = insert();
    const firma = { neu: { type: 'company', name: 'Muster GmbH', email: 'info@example.com' } };
    for (const ap of [null, undefined, { neu: { firstname: ' ', lastname: '' } }]) {
      const r = await anlegen(id, basis({ kunde: firma, ansprechpartner: ap }));
      assert.equal(r.status, 400);
      assert.match(r.json.error, /Ansprechpartner/);
    }
    assert.equal(fr.calls.length, 0);
    const ok = await anlegen(id, basis({ kunde: firma, ansprechpartner: { neu: { firstname: 'Max', lastname: 'Muster', email: 'info@example.com' } } }));
    assert.equal(ok.status, 200);
    assert.equal(fr.count('POST', '/contacts/100/contactpersons'), 1);
  } finally { fr.restore(); }
});

test('neuer Kunde bekommt die Kundenadresse, auch wenn der Ort ein anderer ist', async () => {
  const fr = fakeRentman();
  try {
    const id = insert();
    const kunde = { neu: { ...neuKunde.neu, adresse: { strasse: 'Leopoldstraße', hausnummer: '5', plz: '80802', ort: 'München' } } };
    const r = await anlegen(id, basis({ kunde, ort: { art: 'neu', name: 'Schloss Beispiel', strasse: 'Am Park', hausnummer: '3', plz: '82000', ort: 'Musterdorf' } }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const [k, o] = fr.calls.filter(c => c.method === 'POST' && c.path === '/contacts');
    assert.equal(k.body.name, 'Erika Muster');
    assert.equal(k.body.visit_street, 'Leopoldstraße'); assert.equal(k.body.invoice_city, 'München');
    assert.equal(o.body.name, 'Schloss Beispiel'); assert.equal(o.body.visit_street, 'Am Park');
    assert.equal(fr.calls.find(x => x.path === '/projects/500/:setLocation').body.location, 101);
  } finally { fr.restore(); }
});

test('Kundenadresse muss ein Objekt sein', async () => {
  const id = insert();
  const r = await anlegen(id, basis({ kunde: { neu: { ...neuKunde.neu, adresse: 'Leopoldstraße 5' } } }));
  assert.equal(r.status, 400);
});

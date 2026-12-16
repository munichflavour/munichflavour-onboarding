const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

process.env.RENTMAN_API = 'test-token';
const rentmanWrite = require('../modules/anfragen/rentmanWrite');

let P, admin, emp, adminId;
test.before(async () => {
  P = await startPortal();
  adminId = P.addUser('chef', 'passwort-chef-1', 'admin');
  P.addUser('mitarbeiter', 'passwort-mit-1', 'employee');
  admin = P.client(); emp = P.client();
  await admin.login('chef', 'passwort-chef-1');
  await emp.login('mitarbeiter', 'passwort-mit-1');
});
test.after(() => P.close());
test.beforeEach(() => rentmanWrite._reset());

function stubRentman(handler) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = new URL(String(url));
    if (u.host !== 'api.rentman.net') return real(url, opts);
    const r = await handler(u);
    return r instanceof Response ? r : new Response(JSON.stringify(r), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return () => { globalThis.fetch = real; };
}

const f = (label, value) => ({ key: label, label, value });
function insert({ felder, status = 'neu', eingang = new Date().toISOString(), quelle = 'netlify' } = {}) {
  return Number(P.db.prepare('INSERT INTO anfragen (quelle, eingang_at, felder, status) VALUES (?, ?, ?, ?)')
    .run(quelle, eingang, JSON.stringify(felder || [f('Name', 'Erika Muster')]), status).lastInsertRowid);
}
const statusOf = id => P.db.prepare('SELECT * FROM anfragen WHERE id = ?').get(id);

test('Mitarbeiter bekommt 403 auf alle Routen', async () => {
  const routes = [
    ['GET', '/api/anfragen'], ['GET', '/api/anfragen/count'], ['GET', '/api/anfragen/vorlagen'],
    ['GET', '/api/anfragen/1'], ['GET', '/api/anfragen/1/kunden'], ['GET', '/api/anfragen/1/orte?q=x'],
    ['GET', '/api/anfragen/kontakte/1/personen'], ['POST', '/api/anfragen/1/ablehnen'],
    ['POST', '/api/anfragen/1/oeffnen'], ['POST', '/api/anfragen', { felder: [] }],
  ];
  for (const [m, p, b] of routes) assert.equal((await emp.call(m, p, b)).status, 403, `${m} ${p}`);
  const anon = P.client();
  assert.equal((await anon.call('GET', '/api/anfragen')).status, 403);
});

test('Liste neu und erledigt trennt richtig', async () => {
  P.db.exec('DELETE FROM anfragen');
  const a = insert({ status: 'neu', eingang: '2026-12-01T10:00:00Z', felder: [f('Name', 'A'), f('Anlass', 'Feier'), f('Datum', '12.06.2027'), f('Gäste', '50')] });
  const b = insert({ status: 'in_arbeit', eingang: '2026-12-02T10:00:00Z' });
  const c = insert({ status: 'angelegt', eingang: '2026-12-03T10:00:00Z' });
  const d = insert({ status: 'abgelehnt', eingang: '2026-12-04T10:00:00Z' });
  const neu = await admin.call('GET', '/api/anfragen?status=neu');
  assert.equal(neu.status, 200);
  assert.deepEqual(neu.json.anfragen.map(x => x.id), [b, a]);
  assert.equal(typeof neu.json.woche, 'number');
  const first = neu.json.anfragen[1];
  assert.equal(first.name, 'A'); assert.equal(first.anlass, 'Feier');
  assert.equal(first.datumText, '12.06.2027'); assert.equal(first.gaeste, 50);
  assert.equal(first.quelle, 'netlify'); assert.equal(first.status, 'neu');
  const erl = await admin.call('GET', '/api/anfragen?status=erledigt');
  assert.deepEqual(erl.json.anfragen.map(x => x.id), [d, c]);
  // offen zählt neu und in Arbeit, in beiden Reitern gleich (für den Seitenkopf)
  assert.equal(neu.json.offen, 2);
  assert.equal(erl.json.offen, 2);
});

test('Wochenzähler zählt Montag 00:00 Berliner Zeit mit, Sonntag davor nicht', async () => {
  P.db.exec('DELETE FROM anfragen');
  // Montag, 7. Dezember 2026, 00:00 Berlin (MEZ) = Sonntag 23:00 UTC
  const real = Date;
  const fixed = new real('2026-12-09T12:00:00Z').getTime();
  globalThis.Date = class extends real { constructor(...a) { if (a.length) super(...a); else super(fixed); } static now() { return fixed; } };
  try {
    insert({ eingang: '2026-12-06T22:59:59Z' });   // Sonntag 23:59:59 Berlin
    insert({ eingang: '2026-12-06T23:00:00Z' });   // Montag 00:00:00 Berlin
    insert({ eingang: '2026-12-08T09:00:00Z', status: 'abgelehnt' });
    const r = await admin.call('GET', '/api/anfragen?status=neu');
    assert.equal(r.json.woche, 2);
  } finally {
    globalThis.Date = real;
    // Die Sitzung lief mit der gestellten Uhr ab dem 09.12.2026 sieben Tage; neu anmelden, damit die
    // folgenden Tests nicht vom heutigen Datum abhängen.
    await admin.login('chef', 'passwort-chef-1');
  }
});

test('count liefert Zahl neuer Anfragen', async () => {
  P.db.exec('DELETE FROM anfragen');
  insert({ status: 'neu' }); insert({ status: 'in_arbeit' }); insert({ status: 'angelegt' }); insert({ status: 'abgelehnt' });
  const r = await admin.call('GET', '/api/anfragen/count');
  assert.deepEqual(r.json, { neu: 2 });
});

test('Detail enthält Vorschlag Projektname Kunde - Anlass', async () => {
  const restore = stubRentman(() => ({ data: [{ id: 7, name: 'Schwarze Bar' }, { id: 8, name: 'WohnBar' }] }));
  try {
    const id = insert({ felder: [f('Name', 'Muster GmbH'), f('Anlass', 'Sommerfest'), f('Datum', '12.06.2027 bis 13.06.2027'),
      f('Straße und Hausnummer', 'Leopoldstraße 5'), f('PLZ', '80802'), f('Ort', 'München'), f('Gäste', '80'), f('Bar', 'Schwarze Bar')] });
    const r = await admin.call('GET', `/api/anfragen/${id}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.anfrage.id, id);
    assert.ok(Array.isArray(r.json.felder));
    assert.equal(r.json.normalisiert.anlass, 'Sommerfest');
    const v = r.json.vorschlag;
    assert.equal(v.projektname, 'Muster GmbH - Sommerfest');
    assert.equal(v.art, 'company');
    assert.equal(v.start, '2027-06-12'); assert.equal(v.end, '2027-06-13');
    assert.equal(v.strasse, 'Leopoldstraße'); assert.equal(v.hausnummer, '5');
    assert.equal(v.plz, '80802'); assert.equal(v.ort, 'München');
    assert.equal(v.vorlageId, 7);
    assert.match(r.json.notiz, /^Personenanzahl ca\.\n80\n\nEvent\nSommerfest\n/);
    assert.equal((await admin.call('GET', '/api/anfragen/999999')).status, 404);
  } finally { restore(); }
});

test('Detail: Firma und Person im Namensfeld ergeben Firmenkunde mit Ansprechpartner', async () => {
  const restore = stubRentman(() => ({ data: [] }));
  try {
    const id = insert({ felder: [f('Name', 'Beispiel Technik GmbH (TEST), Anna Muster'), f('Anlass', 'Sommerfest')] });
    const v = (await admin.call('GET', `/api/anfragen/${id}`)).json.vorschlag;
    assert.equal(v.art, 'company');
    assert.equal(v.firma, 'Beispiel Technik GmbH (TEST)');
    assert.equal(v.apVorname, 'Anna'); assert.equal(v.apNachname, 'Muster');
    assert.equal(v.projektname, 'Beispiel Technik GmbH (TEST) - Sommerfest');
  } finally { restore(); }
});

test('Kundensuche nutzt den Firmennamen ohne Person', async () => {
  const restore = stubRentman(u => (u.pathname === '/contacts' && !u.searchParams.get('email_1')
    ? { data: [{ id: 5, displayname: 'Beispiel Technik GmbH (TEST)', type: 'company' }] } : { data: [] }));
  try {
    const id = insert({ felder: [f('Name', 'Beispiel Technik GmbH (TEST), Anna Muster'), f('E-Mail', 'anna@example.com')] });
    const k = await admin.call('GET', `/api/anfragen/${id}/kunden`);
    assert.equal(k.status, 200);
    assert.deepEqual(k.json.map(c => c.id), [5]);
  } finally { restore(); }
});

test('Detail antwortet auch wenn Rentman nicht erreichbar ist', async () => {
  const restore = stubRentman(() => new Response('{}', { status: 500 }));
  try {
    const id = insert({ felder: [f('Name', 'Erika Muster'), f('Anlass', 'Geburtstag')] });
    const r = await admin.call('GET', `/api/anfragen/${id}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.vorschlag.vorlageId, null);
    assert.equal(r.json.rentmanFehler, true);
    assert.equal(r.json.vorschlag.vorname, 'Erika'); assert.equal(r.json.vorschlag.nachname, 'Muster');
  } finally { restore(); }
});

test('Rentman-Routen: Vorlagen, Kunden, Orte, Personen', async () => {
  const restore = stubRentman((u) => {
    if (u.pathname === '/projecttemplates') return { data: [{ id: 3, name: 'Vorlage' }] };
    if (u.pathname.endsWith('/contactpersons')) return { data: [{ id: 1, firstname: 'A', lastname: 'B', email: 'x@y.de' }] };
    if (u.pathname === '/contacts') return { data: [{ id: 5, displayname: 'Muster GmbH', type: 'company', email_1: 'a@b.de', visit_street: 'Hauptstr.', visit_number: '1', visit_postalcode: '80331', visit_city: 'München' }] };
    return { data: [] };
  });
  try {
    const id = insert({ felder: [f('Name', 'Muster GmbH'), f('E-Mail', 'a@b.de')] });
    assert.deepEqual((await admin.call('GET', '/api/anfragen/vorlagen')).json, [{ id: 3, name: 'Vorlage' }]);
    const k = await admin.call('GET', `/api/anfragen/${id}/kunden`);
    assert.equal(k.status, 200); assert.equal(k.json[0].id, 5);
    const o = await admin.call('GET', `/api/anfragen/${id}/orte?q=muster`);
    assert.equal(o.status, 200); assert.equal(o.json[0].id, 5);
    const p = await admin.call('GET', '/api/anfragen/kontakte/5/personen');
    assert.equal(p.json[0].id, 1);
    assert.equal((await admin.call('GET', '/api/anfragen/999999/kunden')).status, 404);
  } finally { restore(); }
});

test('Rentman-Fehler wird als deutscher Text ohne Token weitergegeben', async () => {
  const restore = stubRentman(() => new Response('{}', { status: 500 }));
  try {
    const r = await admin.call('GET', '/api/anfragen/vorlagen');
    assert.ok(r.status >= 400);
    assert.ok(r.json.error);
    assert.ok(!r.text.includes('test-token'));
  } finally { restore(); }
});

test('Ablehnen setzt Status, wer und wann; Öffnen setzt zurück', async () => {
  const id = insert();
  assert.equal((await admin.call('POST', `/api/anfragen/${id}/oeffnen`)).status, 409);
  const r = await admin.call('POST', `/api/anfragen/${id}/ablehnen`);
  assert.equal(r.status, 200);
  const row = statusOf(id);
  assert.equal(row.status, 'abgelehnt'); assert.equal(row.status_by, adminId); assert.ok(row.status_at);
  assert.equal((await admin.call('POST', `/api/anfragen/${id}/ablehnen`)).status, 409);
  assert.equal((await admin.call('POST', `/api/anfragen/${id}/oeffnen`)).status, 200);
  assert.equal(statusOf(id).status, 'neu');
});

test('angelegte Anfrage kann nicht abgelehnt werden (409), hängende schon', async () => {
  const a = insert({ status: 'angelegt' }), b = insert({ status: 'in_arbeit' });
  assert.equal((await admin.call('POST', `/api/anfragen/${a}/ablehnen`)).status, 409);
  assert.equal((await admin.call('POST', `/api/anfragen/${b}/ablehnen`)).status, 200);
  assert.equal(statusOf(a).status, 'angelegt'); assert.equal(statusOf(b).status, 'abgelehnt');
  assert.equal((await admin.call('POST', '/api/anfragen/999999/ablehnen')).status, 404);
});

test('von Hand angelegt erscheint in der Liste mit quelle hand', async () => {
  let pushed = 0;
  P.app.locals.anfragenNotify = () => { pushed++; };
  const r = await admin.call('POST', '/api/anfragen', { felder: [{ label: 'Name', value: 'Hans Hand' }, { label: 'Anlass', value: 'Hochzeit' }] });
  assert.equal(r.status, 200);
  const row = statusOf(r.json.id);
  assert.equal(row.quelle, 'hand'); assert.equal(row.created_by, adminId); assert.equal(row.status, 'neu');
  assert.equal(JSON.parse(row.felder)[0].key, 'Name');
  const list = await admin.call('GET', '/api/anfragen?status=neu');
  const item = list.json.anfragen.find(x => x.id === r.json.id);
  assert.equal(item.quelle, 'hand'); assert.equal(item.name, 'Hans Hand');
  assert.equal(pushed, 0);
});

test('von Hand: ungültige Eingaben und Kürzung', async () => {
  assert.equal((await admin.call('POST', '/api/anfragen', {})).status, 400);
  assert.equal((await admin.call('POST', '/api/anfragen', { felder: [] })).status, 400);
  assert.equal((await admin.call('POST', '/api/anfragen', { felder: [{ label: '', value: 'x' }] })).status, 400);
  const many = Array.from({ length: 61 }, (_, i) => ({ label: 'L' + i, value: 'x' }));
  assert.equal((await admin.call('POST', '/api/anfragen', { felder: many })).status, 400);
  const r = await admin.call('POST', '/api/anfragen', { felder: [{ label: 'Nachricht', value: 'x'.repeat(6000) }] });
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(statusOf(r.json.id).felder)[0].value.length, 5000);
});

test('Seite /anfragen/ nur für Admins, sonst Weiterleitung zum Login', async () => {
  const anon = P.client();
  for (const c of [anon, emp]) {
    const r = await c.call('GET', '/anfragen/');
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), '/login.html');
    const js = await c.call('GET', '/anfragen/anfragen.js');
    assert.equal(js.status, 302);
  }
  const ok = await admin.call('GET', '/anfragen/');
  assert.equal(ok.status, 200);
  assert.match(ok.text, /<title>Anfragen<\/title>/);
  assert.equal((await admin.call('GET', '/anfragen')).status, 301);
});

test('Detail nennt Link zum Projekt und wer den Status gesetzt hat', async () => {
  P.db.prepare("UPDATE users SET full_name = 'Chef Koch' WHERE id = ?").run(adminId);
  const a = insert();
  assert.equal((await admin.call('POST', `/api/anfragen/${a}/ablehnen`)).status, 200);
  const r = await admin.call('GET', `/api/anfragen/${a}`);
  assert.equal(r.json.statusVon, 'Chef Koch');
  assert.equal(r.json.rentmanUrl, null);
  const b = insert({ status: 'angelegt' });
  P.db.prepare('UPDATE anfragen SET rentman_project_id = 812, rentman_project_number = ? WHERE id = ?').run('2701', b);
  assert.equal((await admin.call('GET', `/api/anfragen/${b}`)).json.rentmanUrl, 'https://munichflavour.rentmanapp.com/#/projects/812/details');
  const c = insert({ status: 'in_arbeit' });
  P.db.prepare('UPDATE anfragen SET fortschritt = ? WHERE id = ?').run(JSON.stringify({ kundeId: 5, projektId: 813 }), c);
  assert.equal((await admin.call('GET', `/api/anfragen/${c}`)).json.rentmanUrl, 'https://munichflavour.rentmanapp.com/#/projects/813/details');
});

test('Detail einer angelegten Anfrage nennt die Erledigen-Liste', async () => {
  const mehr = insert({ status: 'angelegt', felder: [f('Name', 'Erika Muster'), f('Datum', '12.-13.6.2027')] });
  P.db.prepare('UPDATE anfragen SET rentman_project_id = 812, fortschritt = ? WHERE id = ?').run(JSON.stringify({ projektId: 812 }), mehr);
  assert.deepEqual((await admin.call('GET', `/api/anfragen/${mehr}`)).json.todo,
    ['Notiz im Projekt ausfüllen', 'Zeitraum bis 13.06.2027 anpassen', 'Ort setzen']);
  const gespeichert = insert({ status: 'angelegt' });
  P.db.prepare('UPDATE anfragen SET fortschritt = ? WHERE id = ?').run(JSON.stringify({ projektId: 5, ort: true, todo: ['Notiz im Projekt ausfüllen', 'Zeitraum bis 14.06.2027 anpassen'] }), gespeichert);
  assert.deepEqual((await admin.call('GET', `/api/anfragen/${gespeichert}`)).json.todo, ['Notiz im Projekt ausfüllen', 'Zeitraum bis 14.06.2027 anpassen']);
  const offen = insert();
  assert.equal((await admin.call('GET', `/api/anfragen/${offen}`)).json.todo, null);
});

test('Testanfrage löschen: aus Listen, Zähler und Woche raus; Detail 404; kommt vom Formular nicht wieder', async () => {
  P.db.exec('DELETE FROM anfragen');
  const echt = insert({ status: 'neu' });
  const offen = insert({ status: 'neu' });
  const erledigt = insert({ status: 'abgelehnt' });
  const angelegt = insert({ status: 'angelegt' });
  P.db.prepare("UPDATE anfragen SET netlify_id = 'nf-test-1' WHERE id = ?").run(offen);
  let r = await admin.call('GET', '/api/anfragen');
  assert.equal(r.json.woche, 4);
  for (const id of [offen, erledigt, angelegt]) {
    const del = await admin.call('POST', `/api/anfragen/${id}/loeschen`);
    assert.equal(del.status, 200, String(id));
  }
  r = await admin.call('GET', '/api/anfragen');
  assert.deepEqual(r.json.anfragen.map(x => x.id), [echt]);
  assert.equal(r.json.woche, 1);
  assert.deepEqual((await admin.call('GET', '/api/anfragen?status=erledigt')).json.anfragen, []);
  assert.equal((await admin.call('GET', '/api/anfragen/count')).json.neu, 1);
  assert.equal((await admin.call('GET', `/api/anfragen/${offen}`)).status, 404);
  assert.equal((await admin.call('POST', `/api/anfragen/${offen}/loeschen`)).status, 404);
  // Die Zeile bleibt mit Löschvermerk: eine erneute Zustellung vom Formular legt sie nicht wieder an.
  const row = statusOf(offen);
  assert.ok(row.geloescht_at);
  assert.equal(row.geloescht_by, adminId);
  assert.equal((await emp.call('POST', `/api/anfragen/${echt}/loeschen`)).status, 403);
  assert.equal((await admin.call('POST', '/api/anfragen/99999/loeschen')).status, 404);
});

test('Detail: Veranstaltungsort im Vorschlag, Kundenadresse bleibt die Adresse', async () => {
  const restore = stubRentman(() => ({ data: [] }));
  try {
    const adr = [f('Name', 'Erika Muster'), f('Straße und Hausnummer', 'Leopoldstraße 5'), f('PLZ', '80802'), f('Ort', 'München')];
    const eigen = insert({ felder: [...adr, f('Veranstaltungsort', 'Schloss Beispiel, Am Park 3, 82000 Musterdorf')] });
    const r = await admin.call('GET', `/api/anfragen/${eigen}`);
    const v = r.json.vorschlag;
    assert.equal(v.strasse, 'Leopoldstraße'); assert.equal(v.plz, '80802');
    assert.deepEqual(v.veranstaltungsort, { art: 'eigener', text: 'Schloss Beispiel, Am Park 3, 82000 Musterdorf',
      name: 'Schloss Beispiel', strasse: 'Am Park', hausnummer: '3', plz: '82000', ort: 'Musterdorf' });
    assert.match(r.json.notiz, /Schloss Beispiel/);
    const gleich = insert({ felder: [...adr, f('Veranstaltungsort', 'selbe Adresse')] });
    assert.deepEqual((await admin.call('GET', `/api/anfragen/${gleich}`)).json.vorschlag.veranstaltungsort, { art: 'kunde', text: 'selbe Adresse' });
  } finally { restore(); }
});

test('Ortssuche vergleicht mit der Adresse des Veranstaltungsorts, nicht mit der Kundenadresse', async () => {
  const restore = stubRentman(u => (u.pathname === '/contacts' ? { data: [
    { id: 61, displayname: 'Kunde selbst', type: 'private', visit_street: 'Leopoldstraße', visit_number: '5', visit_postalcode: '80802', visit_city: 'München' },
    { id: 62, displayname: 'Schloss Beispiel', type: 'company', visit_street: 'Am Park', visit_number: '3', visit_postalcode: '82000', visit_city: 'Musterdorf' },
  ] } : { data: [] }));
  try {
    const adr = [f('Name', 'Erika Muster'), f('Straße und Hausnummer', 'Leopoldstraße 5'), f('PLZ', '80802'), f('Ort', 'München')];
    const eigen = insert({ felder: [...adr, f('Veranstaltungsort', 'Schloss Beispiel, Am Park 3, 82000 Musterdorf')] });
    assert.deepEqual((await admin.call('GET', `/api/anfragen/${eigen}/orte`)).json.map(o => o.id), [62]);
    const gleich = insert({ felder: adr });
    assert.deepEqual((await admin.call('GET', `/api/anfragen/${gleich}/orte`)).json.map(o => o.id), [61]);
  } finally { restore(); }
});

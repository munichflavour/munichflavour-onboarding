// Stundenerfassung: Korrekturen aus der Gesamtprüfung (Boden ab dem Einschalten, Überschneidung, Sperre nach dem
// Ausschalten, Verlauf, veraltete Zahlen, Aufbewahrung, Grund der Sperre, Probe-Freigaben im Status).
// Erfundene Personen und Events.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, inhaber, buero, max, tom, maxId, tomId, lisaId, bueroId;
const pushes = [];
const NOW = Date.parse('2026-12-17T10:00:00Z');
const MID_NOV = Date.parse('2026-11-17T10:00:00Z');
const UEBERSCHNEIDUNG = 'Überschneidet sich mit einem anderen Eintrag.';
const deliver = (userId, title, body, url) => { pushes.push({ userId, title, body, url }); return { gesendet: 1, fehler: 0 }; };

const set = (k, v) => P.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(k, v);
const hours = id => P.db.prepare('SELECT hours FROM overtime_balances WHERE user_id = ?').get(id).hours;
const lager = (o = {}) => ({ kind: 'sonstiges', label: 'Lager', pauseMin: 0, ...o });
// Uhr für die Dauer von fn umstellen, auch bei Fehlern zurück auf NOW.
async function at(ms, fn) {
  P.app.locals.stundenNow = ms;
  try { return await fn(); } finally { P.app.locals.stundenNow = NOW; }
}
const openIds = async c => (await c.call('GET', '/api/me/stunden')).json.open.map(o => o.projectId).sort();

test.before(async () => {
  P = await startPortal();
  P.app.locals.stundenNow = NOW;
  P.app.locals.stundenPush = deliver;
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  bueroId = P.addUser('buero', 'buero-passwort-12', 'admin', 'Büro Beispiel');
  P.db.prepare(`UPDATE users SET admin_programs = '["personal"]' WHERE id = ?`).run(bueroId);
  maxId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Beispiel');
  tomId = P.addUser('tom', 'tom-passwort-123', 'employee', 'Tom Testkonto');
  lisaId = P.addUser('lisa', 'lisa-passwort-12', 'employee', 'Lisa Muster');
  P.db.prepare("UPDATE users SET rentman_crew_id = '7' WHERE id = ?").run(maxId);
  P.db.prepare("UPDATE users SET rentman_crew_id = '9' WHERE id = ?").run(tomId);
  const prof = P.db.prepare('INSERT INTO personal_profiles (user_id, employment) VALUES (?, ?)');
  prof.run(maxId, 'minijob'); prof.run(tomId, 'aushilfe'); prof.run(lisaId, 'werkstudent');
  P.db.prepare("INSERT INTO personal_wages (user_id, valid_from, cents) VALUES (?, '2026-01-01', 1500)").run(maxId);
  P.db.prepare('INSERT INTO overtime_balances (user_id, hours) VALUES (?, 6)').run(maxId);
  // Eingeschaltet am 15.11.: Startmonat November, Tom ist Testkonto aus der Probe.
  P.db.prepare("INSERT INTO st_meta (key, value) VALUES ('live_since', '2026-11-15')").run();
  set('stunden_aktiv', '1');
  set('stunden_test_users', JSON.stringify([tomId]));
  const ev = P.db.prepare(`INSERT INTO ea_events (project_id, number, name, confirmed_seen, first_start, last_start, last_end) VALUES (?, ?, ?, 1, ?, ?, ?)`);
  const asg = P.db.prepare('INSERT INTO ea_assignments (project_id, crew_id, start, end) VALUES (?, ?, ?, ?)');
  const event = (id, name, start, end, crews) => {
    ev.run(id, 'P' + id, name, start, start, end);
    for (const c of crews) asg.run(id, c, start, end);
  };
  event('801', 'Weinfest Probe', '2026-10-28T16:00:00Z', '2026-10-28T21:00:00Z', ['7', '9']);     // vor dem Startmonat
  event('803', 'Hochzeit Probe', '2026-11-14T16:00:00Z', '2026-11-14T22:00:00Z', ['7', '9']);     // Startmonat, vor dem Starttag
  event('804', 'Firmenfeier Probe', '2026-11-15T15:00:00Z', '2026-11-15T20:00:00Z', ['7', '9']);  // am Starttag
  event('805', 'Sommerfest Probe', '2026-12-05T15:00:00Z', '2026-12-05T20:00:00Z', ['7']);
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
  buero = P.client(); await buero.login('buero', 'buero-passwort-12');
  max = P.client(); await max.login('max', 'max-passwort-12');
  tom = P.client(); await tom.login('tom', 'tom-passwort-123');
});
test.after(() => P.close());

test('Boden: Noch eintragen erst ab dem Startmonat, Testkonto wie bisher', () => at(MID_NOV, async () => {
  assert.deepEqual(await openIds(max), ['803', '804']);
  assert.deepEqual(await openIds(tom), ['801', '803', '804']);
  // Ohne Start (live_since leer) kein Boden.
  P.db.prepare("DELETE FROM st_meta WHERE key = 'live_since'").run();
  assert.deepEqual(await openIds(max), ['801', '803', '804']);
  P.db.prepare("INSERT INTO st_meta (key, value) VALUES ('live_since', '2026-11-15')").run();
  // Schalter aus (Probe): auch Max ohne Boden, sobald er Testkonto ist.
  set('stunden_aktiv', '0');
  set('stunden_test_users', JSON.stringify([tomId, maxId]));
  assert.deepEqual(await openIds(max), ['801', '803', '804']);
  set('stunden_test_users', JSON.stringify([tomId]));
  set('stunden_aktiv', '1');
}));

test('Boden: fehlende Einträge im Admin-Monat erst ab dem Startmonat', async () => {
  const missing = async (id, month) => (await buero.call('GET', `/api/admin/stunden/person/${id}?month=${month}`)).json.missing.map(m => m.projectId);
  assert.deepEqual(await missing(maxId, '2026-10'), []);
  assert.deepEqual(await missing(tomId, '2026-10'), ['801']);
  assert.deepEqual(await missing(maxId, '2026-11'), ['803', '804']);
  const okt = (await buero.call('GET', '/api/admin/stunden?month=2026-10')).json;
  assert.equal(okt.rows.find(r => r.userId === maxId).flags, 0);
  assert.equal(okt.rows.find(r => r.userId === tomId).flags, 1);
});

test('Boden: Erinnerungen erst für Einteilungen ab dem Starttag', () => at(MID_NOV, async () => {
  pushes.length = 0;
  await P.app.locals.stundenReminders.run();
  const got = pushes.map(p => `${p.userId}:${p.body}`).sort();
  assert.deepEqual(got, [
    `${maxId}:Bitte trage deine Stunden für Firmenfeier Probe ein.`,
    `${tomId}:Bitte trage deine Stunden für Firmenfeier Probe ein.`,
    `${tomId}:Bitte trage deine Stunden für Hochzeit Probe ein.`,
  ].sort());
}));

test('Überschneidung: Mitarbeiter', async () => {
  const a = await max.call('POST', '/api/me/stunden', lager({ day: '2026-12-01', start: '10:00', end: '14:00' }));
  assert.equal(a.status, 200, a.text);
  const over = await max.call('POST', '/api/me/stunden', lager({ day: '2026-12-01', start: '13:00', end: '15:00' }));
  assert.equal(over.status, 400);
  assert.equal(over.json.error, UEBERSCHNEIDUNG);
  const b = await max.call('POST', '/api/me/stunden', lager({ day: '2026-12-01', start: '14:00', end: '16:00' }));
  assert.equal(b.status, 200, 'direkt anschließend geht');
  const put = await max.call('PUT', `/api/me/stunden/${a.json.id}`, lager({ day: '2026-12-01', start: '10:00', end: '14:30' }));
  assert.equal(put.status, 400);
  assert.equal(put.json.error, UEBERSCHNEIDUNG);
  assert.equal((await max.call('PUT', `/api/me/stunden/${a.json.id}`, lager({ day: '2026-12-01', start: '09:00', end: '13:00' }))).status, 200, 'der Eintrag selbst zählt nicht');
  // Über Mitternacht.
  assert.equal((await max.call('POST', '/api/me/stunden', lager({ day: '2026-11-30', start: '22:00', end: '02:00' }))).status, 200);
  const night = await max.call('POST', '/api/me/stunden', lager({ day: '2026-12-01', start: '01:00', end: '03:00' }));
  assert.equal(night.status, 400);
  assert.equal(night.json.error, UEBERSCHNEIDUNG);
  // Andere Person zur gleichen Zeit: kein Problem.
  assert.equal((await tom.call('POST', '/api/me/stunden', lager({ day: '2026-12-01', start: '10:00', end: '14:00' }))).status, 200);
});

test('Überschneidung: Admin', async () => {
  const add = await inhaber.call('POST', '/api/admin/stunden/eintrag', lager({ userId: maxId, day: '2026-12-01', start: '12:00', end: '13:30' }));
  assert.equal(add.status, 400);
  assert.equal(add.json.error, UEBERSCHNEIDUNG);
  const b = P.db.prepare("SELECT id FROM st_entries WHERE user_id = ? AND day = '2026-12-01' ORDER BY start_at DESC LIMIT 1").get(maxId).id;
  const put = await inhaber.call('PUT', `/api/admin/stunden/eintrag/${b}`, lager({ day: '2026-12-01', start: '12:30', end: '15:00' }));
  assert.equal(put.status, 400);
  assert.equal(put.json.error, UEBERSCHNEIDUNG);
  assert.equal((await inhaber.call('PUT', `/api/admin/stunden/eintrag/${b}`, lager({ day: '2026-12-01', start: '13:00', end: '16:00' }))).status, 200);
});

test('Ändern eines Event-Eintrags nach Absage: gleiche Einteilung bleibt änderbar', async () => {
  const body = o => ({ day: '2026-12-05', start: '16:00', end: '21:00', pauseMin: 0, kind: 'event', projectId: '805', ...o });
  const r = await max.call('POST', '/api/me/stunden', body());
  assert.equal(r.status, 200, r.text);
  P.db.prepare("UPDATE ea_events SET cancelled = 1 WHERE project_id = '805'").run();
  const put = await max.call('PUT', `/api/me/stunden/${r.json.id}`, body({ end: '21:30' }));
  assert.equal(put.status, 200, put.text);
  const admin = await inhaber.call('PUT', `/api/admin/stunden/eintrag/${r.json.id}`, body({ start: '15:30', end: '21:30' }));
  assert.equal(admin.status, 200, admin.text);
  const moved = await max.call('PUT', `/api/me/stunden/${r.json.id}`, body({ day: '2026-12-06' }));
  assert.equal(moved.status, 400, 'anderer Tag: Einteilung wird neu geprüft');
  assert.equal(moved.json.error, 'Dieses Event gibt es nicht oder es wurde abgesagt.');
  assert.equal((await max.call('POST', '/api/me/stunden', body({ start: '10:00', end: '11:00' }))).status, 400, 'neuer Eintrag zu abgesagtem Event');
});

test('Grund der Sperre kommt vom Server', async () => {
  const reason = async month => (await buero.call('GET', `/api/admin/stunden?month=${month}`)).json.blockReason;
  assert.equal(await reason('2026-10'), 'Die Stundenerfassung läuft erst ab November 2026. Frühere Monate werden nicht freigegeben.');
  assert.equal(await reason('2026-12'), 'Dezember 2026 ist noch nicht vorbei.');
  const ben = P.addUser('ben', 'ben-passwort-123', 'employee', 'Ben Neu');
  const nach = await inhaber.call('POST', '/api/admin/stunden/eintrag', lager({ userId: ben, day: '2026-11-20', start: '10:00', end: '12:00' }));
  assert.equal(nach.status, 200, nach.text);
  const nov = (await buero.call('GET', '/api/admin/stunden?month=2026-11')).json;
  assert.equal(nov.blockReason, 'Bitte zuerst in der Personalakte ergänzen: Ben Neu (Beschäftigungsart).');
  assert.equal(nov.canApprove, false);
  P.db.prepare("INSERT INTO personal_profiles (user_id, employment) VALUES (?, 'aushilfe')").run(ben);
  const ok = (await buero.call('GET', '/api/admin/stunden?month=2026-11')).json;
  assert.equal(ok.blockReason, null);
  assert.equal(ok.canApprove, true);
});

test('Freigabe mit veralteten Zahlen: 409, nichts gebucht', async () => {
  // Tom trägt im November noch etwas ein (für die Sperre nach dem Ausschalten).
  assert.equal((await tom.call('POST', '/api/me/stunden', lager({ day: '2026-11-20', start: '10:00', end: '12:00' }))).status, 200);
  const nov = (await buero.call('GET', '/api/admin/stunden?month=2026-11')).json;
  const seen = Object.fromEntries(nov.rows.map(r => [r.userId, r.workedMin]));
  const stale = await buero.call('POST', '/api/admin/stunden/freigabe', { month: '2026-11', seen: { ...seen, [maxId]: seen[maxId] - 60 } });
  assert.equal(stale.status, 409, stale.text);
  assert.equal(stale.json.error, 'Die Stunden haben sich inzwischen geändert. Bitte die Seite neu laden.');
  const { [lisaId]: _weg, ...ohneLisa } = seen;
  assert.equal((await buero.call('POST', '/api/admin/stunden/freigabe', { month: '2026-11', seen: ohneLisa })).status, 409, 'Person fehlt');
  assert.equal((await buero.call('POST', '/api/admin/stunden/freigabe', { month: '2026-11', seen: 'x' })).status, 400);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM st_months').get().n, 0);
  assert.equal(hours(maxId), 6);
  const ok = await buero.call('POST', '/api/admin/stunden/freigabe', { month: '2026-11', seen });
  assert.equal(ok.status, 200, ok.text);
  const after = (await buero.call('GET', '/api/admin/stunden?month=2026-11')).json;
  assert.equal(after.blockReason, 'November 2026 ist schon freigegeben.');
  await at(Date.parse('2027-02-03T10:00:00Z'), async () => {
    assert.equal((await buero.call('GET', '/api/admin/stunden?month=2027-01')).json.blockReason, 'Bitte zuerst Dezember 2026 freigeben.');
  });
});

test('Verlauf: Änderungen der Admins je Person und Monat', async () => {
  const entry = P.db.prepare("SELECT id FROM st_entries WHERE user_id = ? AND day = '2026-11-30'").get(maxId).id;
  const put = await buero.call('PUT', `/api/admin/stunden/eintrag/${entry}`, { ...lager({ day: '2026-11-30', start: '22:00', end: '01:30' }), note: 'Ende laut <Liste>' });
  assert.equal(put.status, 200, put.text);
  const p = (await buero.call('GET', `/api/admin/stunden/person/${maxId}?month=2026-11`)).json;
  assert.equal(p.log.length, 1, 'eigene Einträge des Mitarbeiters stehen nicht im Verlauf: ' + JSON.stringify(p.log));
  const l = p.log[0];
  assert.equal(l.byName, 'Büro Beispiel');
  assert.equal(l.note, 'Ende laut <Liste>');
  assert.equal(l.text, 'Eintrag geändert: 30.11., 22:00 bis 01:30 (vorher 22:00 bis 02:00)');
  assert.match(l.at, /^2026-12-17T/);
  // Nachtragen und Löschen durch den Admin stehen auch drin.
  const add = await buero.call('POST', '/api/admin/stunden/eintrag', { ...lager({ userId: maxId, day: '2026-11-25', start: '10:00', end: '11:00' }), note: 'vergessen' });
  assert.equal(add.status, 200, add.text);
  const del = await buero.call('DELETE', `/api/admin/stunden/eintrag/${add.json.id}?note=${encodeURIComponent('doppelt')}`);
  assert.equal(del.status, 200, del.text);
  const log = (await buero.call('GET', `/api/admin/stunden/person/${maxId}?month=2026-11`)).json.log;
  assert.deepEqual(log.map(x => [x.text, x.note]), [
    ['Eintrag geändert: 30.11., 22:00 bis 01:30 (vorher 22:00 bis 02:00)', 'Ende laut <Liste>'],
    ['Eintrag nachgetragen: 25.11., 10:00 bis 11:00', 'vergessen'],
    ['Eintrag gelöscht: 25.11., 10:00 bis 11:00', 'doppelt'],
  ]);
  // Andere Person, anderer Monat: leer.
  assert.deepEqual((await buero.call('GET', `/api/admin/stunden/person/${tomId}?month=2026-11`)).json.log, []);
  assert.deepEqual((await buero.call('GET', `/api/admin/stunden/person/${maxId}?month=2026-12`)).json.log.map(x => x.byName), ['Inhaber Beispiel', 'Inhaber Beispiel']);
});

test('Sperre bleibt nach dem Ausschalten; Probe-Freigaben im Status', async () => {
  const off = await inhaber.call('PUT', '/api/admin/stunden/schalter', { enabled: false });
  assert.equal(off.status, 200, off.text);
  const entry = P.db.prepare("SELECT id FROM st_entries WHERE user_id = ? AND day = '2026-11-20'").get(tomId).id;
  const put = await tom.call('PUT', `/api/me/stunden/${entry}`, lager({ day: '2026-11-20', start: '10:00', end: '12:30' }));
  assert.equal(put.status, 409, put.text);
  assert.equal((await tom.call('POST', '/api/me/stunden', lager({ day: '2026-11-21', start: '10:00', end: '12:00' }))).status, 409);
  assert.equal((await tom.call('DELETE', `/api/me/stunden/${entry}`)).status, 409);
  assert.equal((await tom.call('GET', '/api/me/stunden?month=2026-11')).json.locked, true);
  assert.equal((await tom.call('POST', '/api/me/stunden', lager({ day: '2026-12-02', start: '10:00', end: '12:00' }))).status, 200, 'Dezember offen');
  // Probe-Freigaben: Zahl nur für den Inhaber.
  assert.equal((await inhaber.call('GET', '/api/admin/stunden/status')).json.probeMonths, 0);
  const probe = await inhaber.call('POST', '/api/admin/stunden/freigabe', { month: '2026-11' });
  assert.equal(probe.status, 200, probe.text);
  assert.equal(probe.json.probe, true);
  assert.equal((await inhaber.call('GET', '/api/admin/stunden/status')).json.probeMonths, 1);
  assert.ok(!('probeMonths' in (await buero.call('GET', '/api/admin/stunden/status')).json));
  const on = await inhaber.call('PUT', '/api/admin/stunden/schalter', { enabled: true });
  assert.deepEqual(on.json, { ok: true, removedProbe: 1 });
  assert.equal((await inhaber.call('GET', '/api/admin/stunden/status')).json.probeMonths, 0);
});

test('Aufbewahrung zählt erst ab dem Start', async () => {
  const { createStore } = require('../modules/stunden/store');
  const store = createStore(P.db, { now: () => NOW });
  const ins = P.db.prepare(`INSERT INTO st_entries (user_id, day, start_at, end_at, pause_min, kind, label) VALUES (?, ?, ?, ?, 0, 'sonstiges', 'Lager')`);
  ins.run(lisaId, '2026-10-20', '2026-10-20T09:00:00.000Z', '2026-10-20T10:00:00.000Z');
  assert.equal(store.keepUntil(lisaId), null, 'Testdaten vor dem Startmonat sind keine Aufzeichnungen');
  // Der Startmonat wird ganz abgerechnet (auch vor dem Einschalttag, etwa aus Rentman übernommen).
  ins.run(lisaId, '2026-11-10', '2026-11-10T09:00:00.000Z', '2026-11-10T10:00:00.000Z');
  assert.equal(store.keepUntil(lisaId), '2028-11-10');
  ins.run(lisaId, '2026-11-15', '2026-11-15T09:00:00.000Z', '2026-11-15T10:00:00.000Z');
  assert.equal(store.keepUntil(lisaId), '2028-11-15');
  P.db.prepare("DELETE FROM st_meta WHERE key = 'live_since'").run();
  assert.equal(store.keepUntil(lisaId), null, 'nie eingeschaltet');
  P.db.prepare("INSERT INTO st_meta (key, value) VALUES ('live_since', '2026-11-15')").run();
});

// Stundenerfassung, Admin: Summen zum Kopieren und PDF. Erfundene Personen.
process.env.PORTAL_ENTWICKLER = 'inhaber';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, inhaber, buero, kasse, max, maxId, lisaId, fritzId;
const NOW = Date.parse('2026-12-17T10:00:00Z');

const lager = (userId, day, start, end, pauseMin = 0) =>
  inhaber.call('POST', '/api/admin/stunden/eintrag', { userId, day, start, end, pauseMin, kind: 'sonstiges', label: 'Lager' });
const pdfOf = async (client, path) => {
  const res = await fetch(P.base + path, { headers: { cookie: client.cookie, origin: P.base } });
  return { status: res.status, headers: res.headers, buffer: Buffer.from(await res.arrayBuffer()) };
};
async function pdfText(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise;
  let out = '';
  for (let i = 1; i <= doc.numPages; i++) {
    const c = await (await doc.getPage(i)).getTextContent();
    out += c.items.map(x => x.str).join(' ') + '\n';
  }
  return out;
}

test.before(async () => {
  P = await startPortal();
  P.app.locals.stundenNow = NOW;
  P.app.locals.stundenPush = () => {};
  P.addUser('inhaber', 'inhaber-passwort-1', 'admin', 'Inhaber Beispiel');
  const bueroId = P.addUser('buero', 'buero-passwort-12', 'admin', 'Büro Beispiel');
  const kasseId = P.addUser('kasse', 'kasse-passwort-12', 'admin', 'Kasse Beispiel');
  P.db.prepare(`UPDATE users SET admin_programs = '["personal"]' WHERE id = ?`).run(bueroId);
  P.db.prepare(`UPDATE users SET admin_programs = '[]' WHERE id = ?`).run(kasseId);
  maxId = P.addUser('max', 'max-passwort-12', 'employee', 'Max Beispiel');
  lisaId = P.addUser('lisa', 'lisa-passwort-12', 'employee', 'Lisa Werk');
  fritzId = P.addUser('fritz', 'fritz-passwort-1', 'employee', 'Fritz Fest');
  const prof = P.db.prepare('INSERT INTO personal_profiles (user_id, employment) VALUES (?, ?)');
  prof.run(maxId, 'minijob'); prof.run(lisaId, 'werkstudent'); prof.run(fritzId, 'vollzeit');
  P.db.prepare("INSERT INTO personal_wages (user_id, valid_from, cents) VALUES (?, '2026-01-01', 1500)").run(maxId);
  P.db.prepare('INSERT INTO overtime_balances (user_id, hours) VALUES (?, 6)').run(lisaId);
  P.db.prepare("INSERT INTO st_meta (key, value) VALUES ('live_since', '2026-11-01')").run();
  P.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('stunden_aktiv', '1')").run();
  inhaber = P.client(); await inhaber.login('inhaber', 'inhaber-passwort-1');
  buero = P.client(); await buero.login('buero', 'buero-passwort-12');
  kasse = P.client(); await kasse.login('kasse', 'kasse-passwort-12');
  max = P.client(); await max.login('max', 'max-passwort-12');
  // Fritz 142:30 h, Lisa 58:30 h, Max 49:00 h (Beginn 15:30), je Tag 45 min gesetzliche Pause.
  for (let d = 1; d <= 10; d++) assert.equal((await lager(fritzId, `2026-11-${String(d).padStart(2, '0')}`, '08:00', '23:00')).status, 200);
  for (const d of ['02', '04', '06', '08']) assert.equal((await lager(lisaId, `2026-11-${d}`, '08:00', '23:00')).status, 200);
  assert.equal((await lager(lisaId, '2026-11-10', '08:00', '09:30')).status, 200);
  for (const d of ['03', '05', '07', '09']) assert.equal((await lager(maxId, `2026-11-${d}`, '15:30', '04:30')).status, 200);
  const r = await buero.call('POST', '/api/admin/stunden/freigabe', { month: '2026-11' });
  assert.equal(r.status, 200, r.text);
});
test.after(() => P.close());

test('Summen je Person', async () => {
  const r = await buero.call('GET', '/api/admin/stunden/summen?month=2026-11');
  assert.equal(r.status, 200, r.text);
  assert.match(r.headers.get('content-type'), /^text\/plain/);
  assert.equal(r.text, 'Fritz Fest\tfest\nLisa Werk\t64,50\nMax Beispiel\t40,00\n');
  assert.equal((await buero.call('GET', '/api/admin/stunden/summen?month=2026-13')).status, 400);
});

test('Summen: offen und fehlt', async () => {
  const ben = P.addUser('ben', 'ben-passwort-123', 'employee', 'Ben Neu');
  const eva = P.addUser('eva', 'eva-passwort-123', 'employee', 'Eva Spaet');
  P.db.prepare("INSERT INTO personal_profiles (user_id, employment) VALUES (?, 'aushilfe')").run(eva);
  assert.equal((await lager(eva, '2026-11-20', '10:00', '12:00')).status, 400, 'Nachtragen braucht Vermerk');
  const nachtrag = await inhaber.call('POST', '/api/admin/stunden/eintrag', { userId: eva, day: '2026-11-20', start: '10:00', end: '12:00', kind: 'sonstiges', label: 'Lager', note: 'vergessen' });
  assert.equal(nachtrag.status, 200, nachtrag.text);
  const r = await buero.call('GET', '/api/admin/stunden/summen?month=2026-11');
  assert.equal(r.text, 'Eva Spaet\toffen\nFritz Fest\tfest\nLisa Werk\t64,50\nMax Beispiel\t40,00\n');
  assert.equal((await lager(ben, '2026-12-01', '10:00', '12:00')).status, 200);
  const dez = await buero.call('GET', '/api/admin/stunden/summen?month=2026-12');
  assert.match(dez.text, /^Ben Neu\tfehlt\n/);
});

test('PDF ohne Stundenlohn', async () => {
  const r = await pdfOf(buero, '/api/admin/stunden/pdf?month=2026-11');
  assert.equal(r.status, 200);
  assert.equal(r.buffer.subarray(0, 4).toString(), '%PDF');
  assert.match(r.headers.get('content-disposition'), /attachment; filename="Stunden-2026-11\.pdf"/);
  const text = await pdfText(r.buffer);
  for (const s of ['Max Beispiel', '15:30', 'freigegeben', 'November 2026']) assert.ok(text.includes(s), s + ' fehlt: ' + text);
  assert.ok(!text.includes('15,00 €'));
  assert.ok(!text.includes('€'));
  assert.ok(!/[\u2013\u2014]/.test(text));
  assert.equal((await pdfOf(buero, '/api/admin/stunden/pdf?month=2026-1')).status, 400);
});

test('Rechte', async () => {
  for (const p of ['summen', 'pdf']) {
    assert.equal((await max.call('GET', `/api/admin/stunden/${p}?month=2026-11`)).status, 403);
    assert.equal((await kasse.call('GET', `/api/admin/stunden/${p}?month=2026-11`)).status, 403);
    assert.ok([401, 403].includes((await P.client().call('GET', `/api/admin/stunden/${p}?month=2026-11`)).status));
  }
});

test('PDF mit mehreren Seiten, ohne Firmennamen', async () => {
  const vera = P.addUser('vera', 'vera-passwort-12', 'employee', 'Vera Viel');
  P.db.prepare("INSERT INTO personal_profiles (user_id, employment) VALUES (?, 'aushilfe')").run(vera);
  for (let d = 1; d <= 30; d++) assert.equal((await lager(vera, `2026-10-${String(d).padStart(2, '0')}`, '08:00', '12:00')).status, 200);
  const r = await pdfOf(buero, '/api/admin/stunden/pdf?month=2026-10');
  assert.equal(r.status, 200);
  const text = await pdfText(r.buffer);
  assert.ok(text.includes('Seite 2 von'), text);
  assert.ok(!text.includes('Munich Flavour'));
});

// Text je Seite ohne die Fußzeile „Seite i von n“.
async function pageTexts(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const c = await (await doc.getPage(i)).getTextContent();
    out.push(c.items.map(x => x.str).join(' '));
  }
  return out;
}
const withoutFooter = t => t.replace(/Seite \d+ von \d+/g, '').trim();

test('PDF: eine Person ergibt eine Seite, Fußzeile ohne eigene Seite', async () => {
  const { monthPdf } = require('../modules/stunden/pdf');
  const row = { userId: 1, name: 'Ida Einzeln', mode: 'aushilfe', workedMin: 240, paidMin: 240, limitMin: null, deltaMin: null, balanceAfterMin: null, missing: null };
  const buf = await monthPdf({ month: '2026-11', approved: null, probe: false,
    people: [{ row, entries: [{ day: '2026-11-03', start: '10:00', end: '14:00', pauseMin: 0, minutes: 240, kind: 'sonstiges', label: 'Lager' }], notes: [] }] });
  const pages = await pageTexts(buf);
  assert.equal(pages.length, 1, JSON.stringify(pages));
  assert.match(pages[0], /Seite 1 von 1/);
});

test('PDF mit 30 Einträgen: jede Seite mit Inhalt und Fußzeile', async () => {
  const r = await pdfOf(buero, '/api/admin/stunden/pdf?month=2026-10');
  const pages = await pageTexts(r.buffer);
  assert.equal(pages.length, 2, JSON.stringify(pages.map(withoutFooter)));
  pages.forEach((t, i) => {
    assert.match(t, new RegExp(`Seite ${i + 1} von ${pages.length}`));
    assert.ok(withoutFooter(t).length > 0, `Seite ${i + 1} nur Fußzeile`);
  });
});

test('PDF: fehlende Angabe je Grund und Vermerke', async () => {
  const mia = P.addUser('mia', 'mia-passwort-123', 'employee', 'Mia Lohnlos');
  P.db.prepare("INSERT INTO personal_profiles (user_id, employment) VALUES (?, 'minijob')").run(mia);
  assert.equal((await lager(mia, '2026-12-02', '10:00', '12:00')).status, 200);
  const dez = await pageTexts((await pdfOf(buero, '/api/admin/stunden/pdf?month=2026-12')).buffer);
  const text = dez.join('\n');
  const section = (from, to) => text.slice(text.indexOf(from), text.indexOf(to));
  assert.match(section('Mia Lohnlos', 'Vera Viel'), /Stundenlohn fehlt/);
  assert.doesNotMatch(section('Mia Lohnlos', 'Vera Viel'), /Beschäftigungsart fehlt/);
  assert.match(section('Ben Neu', 'Eva Spaet'), /Beschäftigungsart fehlt/);
  // November: Nachtrag mit Vermerk bei Eva (aus „Summen: offen und fehlt“).
  const nov = (await pageTexts((await pdfOf(buero, '/api/admin/stunden/pdf?month=2026-11')).buffer)).join('\n');
  assert.match(nov, /Eva Spaet[\s\S]*Vermerke[\s\S]*Inhaber Beispiel[\s\S]*vergessen/);
  assert.ok(!/[\u2013\u2014]/.test(nov));
});

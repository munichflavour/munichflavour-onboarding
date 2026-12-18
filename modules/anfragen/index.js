// Admin-API der Anfragen: Liste, Ansicht, Rentman-Suche, Ablehnen und Anlegen von Hand.
const path = require('path');
const express = require('express');
const { migrate } = require('./schema');
const parse = require('./parse');
const rentman = require('./rentmanWrite');
const { runCreate, isRunning, todoStored } = require('./create');

const TZ = 'Europe/Berlin';
const MAX_FELDER = 60;
const MAX_WERT = 5000;
const MAX_LABEL = 200;

const berlinParts = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
  hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short',
});
function partsOf(ms) {
  const o = {};
  for (const p of berlinParts.formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, mi: +o.minute, s: +o.second, wd: o.weekday };
}
// Unterschied Berliner Wanduhr zu UTC in Millisekunden zu einem Zeitpunkt
function offsetAt(ms) {
  const p = partsOf(ms);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}
// Montag 00:00 Uhr Berliner Zeit der laufenden Woche als ISO-Zeichenkette (UTC)
function weekStartIso(nowMs = Date.now()) {
  const p = partsOf(nowMs);
  const back = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.wd);
  const wall = Date.UTC(p.y, p.m - 1, p.d - back);   // Montag 00:00 als Wanduhr
  let t = wall - offsetAt(wall);
  t = wall - offsetAt(t);
  return new Date(t).toISOString();
}

function parseJson(text, fallback) {
  try { return JSON.parse(text); } catch { return fallback; }
}

function rentmanFail(res, err) {
  const s = err && err.status;
  const status = s === 503 ? 503 : (s >= 400 && s < 600 && s !== 401 && s !== 403) ? s : 502;
  const msg = status === 503 ? 'Rentman ist nicht eingerichtet.' : 'Rentman antwortet gerade nicht. Bitte später erneut versuchen.';
  res.status(status).json({ error: msg });
}

function mount(app, db, { requireAdmin }) {
  migrate(db);
  // Seite nur für Admins; alle anderen (auch nicht angemeldet) landen beim Login.
  const pageGate = (req, res, next) => {
    if (!req.session || !req.session.userId || req.session.role !== 'admin') return res.redirect('/login.html');
    next();
  };
  app.use('/anfragen', pageGate, express.static(path.join(__dirname, 'web')));

  const router = express.Router();
  router.use(requireAdmin);

  const byId = db.prepare('SELECT * FROM anfragen WHERE id = ? AND geloescht_at IS NULL');
  const summary = (row) => {
    const n = parse.normalize(parseJson(row.felder, []));
    return { id: row.id, eingang_at: row.eingang_at, status: row.status, anlass: n.anlass, datumText: n.datumText,
      gaeste: n.gaeste, name: n.name, quelle: row.quelle, art: row.art, telefon: n.telefon, grund: n.grund };
  };
  const load = (req, res) => {
    const row = byId.get(Number(req.params.id));
    if (!row) { res.status(404).json({ error: 'Anfrage nicht gefunden.' }); return null; }
    return row;
  };

  router.get('/', (req, res) => {
    const erledigt = req.query.status === 'erledigt';
    const rows = db.prepare(`SELECT * FROM anfragen WHERE geloescht_at IS NULL AND status IN (${erledigt ? "'angelegt','abgelehnt','zurueckgerufen'" : "'neu','in_arbeit'"})
      ORDER BY eingang_at DESC, id DESC`).all();
    const woche = db.prepare('SELECT COUNT(*) c FROM anfragen WHERE geloescht_at IS NULL AND eingang_at >= ?').get(weekStartIso()).c;
    res.json({ anfragen: rows.map(summary), woche, offen: offenCount() });
  });

  const offenStmt = db.prepare("SELECT COUNT(*) c FROM anfragen WHERE geloescht_at IS NULL AND status IN ('neu','in_arbeit')");
  const offenCount = () => offenStmt.get().c;
  router.get('/count', (req, res) => {
    res.json({ neu: offenCount() });
  });

  router.get('/vorlagen', async (req, res) => {
    try { res.json(await rentman.listTemplates()); } catch (err) { rentmanFail(res, err); }
  });

  router.get('/kontakte/:id/personen', async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'Nicht gefunden.' });
    try { res.json(await rentman.listContactPersons(req.params.id)); } catch (err) { rentmanFail(res, err); }
  });

  router.post('/', (req, res) => {
    const felder = req.body && req.body.felder;
    if (!Array.isArray(felder) || !felder.length) return res.status(400).json({ error: 'Bitte mindestens ein Feld ausfüllen.' });
    if (felder.length > MAX_FELDER) return res.status(400).json({ error: `Höchstens ${MAX_FELDER} Felder möglich.` });
    const clean = [];
    for (const f of felder) {
      const label = f && typeof f.label === 'string' ? f.label.trim().slice(0, MAX_LABEL) : '';
      if (!label) return res.status(400).json({ error: 'Jedes Feld braucht eine Bezeichnung.' });
      const value = f.value == null ? '' : String(f.value).slice(0, MAX_WERT);
      clean.push({ key: label, label, value });
    }
    const id = Number(db.prepare("INSERT INTO anfragen (quelle, eingang_at, felder, created_by) VALUES ('hand', ?, ?, ?)")
      .run(new Date().toISOString(), JSON.stringify(clean), req.session.userId).lastInsertRowid);
    res.json({ id });
  });

  router.get('/:id(\\d+)', async (req, res) => {
    const row = load(req, res); if (!row) return;
    const felder = parseJson(row.felder, []);
    const n = parse.normalize(felder);
    const fp = parse.splitFirmaPerson(n.name);   // „Firma GmbH, Anna Muster“
    const kundeName = fp ? fp.firma : n.name;
    const art = parse.guessKind(kundeName);
    const person = art === 'private' ? parse.splitPersonName(n.name) : { vorname: '', nachname: '' };
    const ap = fp ? parse.splitPersonName(fp.person) : { vorname: '', nachname: '' };
    const { start, end } = parse.parseDateRange(n.datumText);
    const street = n.strasseHausnr ? parse.splitStreet(n.strasseHausnr)
      : { strasse: n.adresseFreitext || '', hausnummer: '' };
    let vorlageId = null, rentmanFehler = false;
    try { vorlageId = parse.suggestTemplate({ bars: n.bars, getraenke: n.getraenke, gaeste: n.gaeste }, await rentman.listTemplates()); }
    catch { rentmanFehler = true; }
    const { felder: _f, ...anfrage } = row;
    anfrage.fortschritt = row.fortschritt ? parseJson(row.fortschritt, null) : null;
    const projektId = row.rentman_project_id || (anfrage.fortschritt && anfrage.fortschritt.projektId);
    let rentmanUrl = null;
    try { if (projektId) rentmanUrl = rentman.projectUrl(projektId); } catch { /* ohne Link */ }
    const von = row.status_by ? db.prepare('SELECT full_name, username FROM users WHERE id = ?').get(row.status_by) : null;
    res.json({
      anfrage, felder, normalisiert: n, rentmanFehler, rentmanUrl, notiz: parse.noteText(n),
      todo: row.status === 'angelegt' ? todoStored(row, anfrage.fortschritt) : null,
      statusVon: von ? (von.full_name || von.username) : null,
      vorschlag: { projektname: parse.suggestProjectName(kundeName, n.anlass), art, vorname: person.vorname, nachname: person.nachname,
        firma: fp ? fp.firma : '', apVorname: ap.vorname, apNachname: ap.nachname,
        start, end, strasse: street.strasse, hausnummer: street.hausnummer, plz: n.plz, ort: n.ort, vorlageId,
        veranstaltungsort: parse.eventLocation(n) },
    });
  });

  router.get('/:id(\\d+)/kunden', async (req, res) => {
    const row = load(req, res); if (!row) return;
    const n = parse.normalize(parseJson(row.felder, []));
    const fp = parse.splitFirmaPerson(n.name);
    try { res.json(await rentman.findContacts({ email: n.email, name: fp ? fp.firma : n.name })); } catch (err) { rentmanFail(res, err); }
  });

  router.get('/:id(\\d+)/orte', async (req, res) => {
    const row = load(req, res); if (!row) return;
    const n = parse.normalize(parseJson(row.felder, []));
    // Verglichen wird mit dem Veranstaltungsort; ohne eigenen Ort mit der Kundenadresse.
    const loc = parse.eventLocation(n);
    const street = loc.art === 'eigener' ? loc.strasse
      : n.strasseHausnr ? parse.splitStreet(n.strasseHausnr).strasse : n.adresseFreitext;
    const postalcode = loc.art === 'eigener' ? loc.plz : n.plz;
    try {
      res.json(await rentman.findLocations({ street, postalcode, query: String(req.query.q || '').slice(0, 100) }));
    } catch (err) { rentmanFail(res, err); }
  });

  // Auch eine hängende Anfrage (in_arbeit) darf abgelehnt werden. Der Fortschritt bleibt, damit sichtbar ist,
  // was schon in Rentman steht. Nicht, solange in diesem Prozess gerade angelegt wird.
  router.post('/:id(\\d+)/ablehnen', (req, res) => {
    const row = load(req, res); if (!row) return;
    if (isRunning(row.id)) return res.status(409).json({ error: 'Die Anfrage wird gerade in Rentman angelegt.' });
    const r = db.prepare("UPDATE anfragen SET status = 'abgelehnt', status_by = ?, status_at = ? WHERE id = ? AND status IN ('neu','in_arbeit')")
      .run(req.session.userId, new Date().toISOString(), row.id);
    if (!r.changes) return res.status(409).json({ error: 'Nur offene Anfragen können abgelehnt werden.' });
    res.json({ ok: true, status: 'abgelehnt' });
  });
  // Projekt in Rentman anlegen. runCreate sperrt synchron vor dem ersten Rentman-Aufruf.
  router.post('/:id(\\d+)/anlegen', async (req, res) => {
    try {
      const r = await runCreate(db, Number(req.params.id), req.body, req.session.userId, rentman);
      res.status(r.status).json(r.body);
    } catch (err) {
      console.error('[anfragen] Anlegen: unerwarteter Fehler', { id: Number(req.params.id) });
      if (!res.headersSent) res.status(500).json({ error: 'Beim Anlegen ist ein Fehler aufgetreten. Bitte in Rentman prüfen, was schon angelegt ist.' });
    }
  });
  // Testanfragen löschen: verschwinden aus Listen und Zählern. In Rentman ändert sich nichts.
  router.post('/:id(\\d+)/loeschen', (req, res) => {
    const row = load(req, res); if (!row) return;
    if (isRunning(row.id)) return res.status(409).json({ error: 'Die Anfrage wird gerade in Rentman angelegt.' });
    db.prepare('UPDATE anfragen SET geloescht_at = ?, geloescht_by = ? WHERE id = ? AND geloescht_at IS NULL')
      .run(new Date().toISOString(), req.session.userId, row.id);
    res.json({ ok: true });
  });
  // Rückruf erledigt: nur offene Rückrufe, die noch nicht in Rentman angelegt werden.
  router.post('/:id(\\d+)/zurueckgerufen', (req, res) => {
    const row = load(req, res); if (!row) return;
    const r = db.prepare("UPDATE anfragen SET status = 'zurueckgerufen', status_by = ?, status_at = ? WHERE id = ? AND art = 'rueckruf' AND status = 'neu'")
      .run(req.session.userId, new Date().toISOString(), row.id);
    if (!r.changes) return res.status(409).json({ error: 'Nur offene Rückrufe können als zurückgerufen markiert werden.' });
    res.json({ ok: true, status: 'zurueckgerufen' });
  });
  // Abgelehnte Anfragen und zurückgerufene Rückrufe wieder öffnen
  router.post('/:id(\\d+)/oeffnen', (req, res) => {
    const row = load(req, res); if (!row) return;
    const r = db.prepare("UPDATE anfragen SET status = 'neu', status_by = ?, status_at = ? WHERE id = ? AND status IN ('abgelehnt','zurueckgerufen')")
      .run(req.session.userId, new Date().toISOString(), row.id);
    if (!r.changes) return res.status(409).json({ error: 'Nur abgelehnte oder zurückgerufene Anfragen können wieder geöffnet werden.' });
    res.json({ ok: true, status: 'neu' });
  });

  app.use('/api/anfragen', router);
}

module.exports = { mount };

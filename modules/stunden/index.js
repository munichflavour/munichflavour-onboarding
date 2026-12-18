// Stundenerfassung: Mitarbeiter tragen Arbeitszeiten ein, Admins geben je Monat frei, hinter dem Schalter `stunden_aktiv`.
// Entwurf: docs/superpowers/specs/2026-12-17-stundenerfassung-design.md
const { createStore, Conflict, OVERLAP, monthName } = require('./store');
const { migrate } = require('./schema');
const { createReminders } = require('./reminders');
const { berlin, addDays } = require('../eventabschluss/logic');
const R = require('./rules');
const { monthPdf } = require('./pdf');
const { createImport } = require('./rentmanImport');
const rentmanZeiten = require('./rentman');

const LABEL_MAX = 60;
const NOTE_MAX = 200;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

// opts: requireAuth, requireAdmin, mayPersonal(userId), isOwner(userId), push: { user(userId, title, body, url) }
function mount(app, db, { requireAuth, requireAdmin, mayPersonal = () => false, isOwner = () => false, push = {} }) {
  migrate(db);
  // Uhr pro Anfrage lesen: Tests setzen app.locals.stundenNow.
  const now = () => (typeof app.locals.stundenNow === 'number' ? app.locals.stundenNow : Date.now());
  const store = createStore(db, { now });
  const importer = createImport(db, store, { now });
  // In Tests fängt app.locals.stundenPush alle Meldungen ab.
  const sendPush = ({ userId, title, body, url }) => {
    const test = app.locals.stundenPush;
    const fn = test ? () => test(userId, title, body, url) : () => push.user && push.user(userId, title, body, url);
    return Promise.resolve().then(fn).catch(err => console.error('Stundenerfassung: Push fehlgeschlagen', err.message));
  };
  const bad = (res, text) => res.status(400).json({ error: text });
  const fail = (res, err) => {
    if (err instanceof R.Invalid) return bad(res, err.message);
    if (err instanceof Conflict) return res.status(409).json({ error: err.message });
    console.error('Stundenerfassung:', err);
    return res.status(500).json({ error: 'Das hat nicht geklappt. Bitte noch einmal versuchen.' });
  };

  // Für alle anderen (Admins, Mitarbeiter ohne Freigabe) gibt es die Stunden nicht.
  const me = [requireAuth, (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!store.visibleTo(req.session.userId)) return res.status(404).json({ error: 'Nicht gefunden' });
    next();
  }];

  // Prüft den Körper und liefert die Felder zum Speichern. Wirft R.Invalid bei Fehlern.
  // old: bisheriger Eintrag beim Ändern. Die Einteilung wird nur neu geprüft, wenn sich Event oder Tag ändern
  // (ein später abgesagtes Event bleibt so änderbar). Überschneidungen mit anderen Einträgen der Person: 400.
  function parse(userId, b, old = null) {
    b = b || {};
    const given = b.pauseMin === undefined || b.pauseMin === '' ? 0 : Number(b.pauseMin);
    // Die gesetzliche Pause wird immer abgezogen (Wunsch des Inhabers), mehr Pause bleibt stehen.
    const gross = R.entryTimes(b.day, b.start, b.end, given).minutes + given;
    const pauseMin = Math.max(given, R.minPause(gross));
    const t = R.entryTimes(b.day, b.start, b.end, pauseMin);
    if (Date.parse(t.startAt) > now()) throw new R.Invalid('Der Beginn darf nicht in der Zukunft liegen.');
    let projectId = null, label = null;
    if (b.kind === 'event') {
      // Ein Kommentar am Event-Eintrag (aus Rentman übernommen) bleibt beim Ändern stehen.
      if (old && old.kind === 'event') label = old.label || null;
      projectId = b.projectId === undefined || b.projectId === null ? '' : String(b.projectId);
      const same = !!old && old.kind === 'event' && String(old.project_id) === projectId && old.day === b.day;
      // Eingeteilt: wie bisher. Sonst (kurzfristig eingesprungen) muss das Event stattgefunden haben, an einem seiner Tage.
      if (!projectId) throw new R.Invalid('Bitte ein Event wählen.');
      if (!same && !store.hasAssignment(userId, projectId)) {
        const ev = store.pickableEvent(projectId);
        if (!ev) throw new R.Invalid('Dieses Event gibt es nicht oder es wurde abgesagt.');
        if (b.day < ev.day || b.day > ev.lastDay) throw new R.Invalid('An diesem Tag fand das Event nicht statt.');
      }
    } else if (b.kind === 'sonstiges') {
      label = typeof b.label === 'string' ? b.label.trim() : '';
      if (!label) throw new R.Invalid('Bitte beschreibe kurz, was du gemacht hast.');
      if (label.length > LABEL_MAX) throw new R.Invalid(`Die Beschreibung darf höchstens ${LABEL_MAX} Zeichen haben.`);
    } else throw new R.Invalid('Bitte Event oder Sonstiges wählen.');
    if (store.overlaps(userId, t.startAt, t.endAt, old ? old.id : null)) throw new R.Invalid(OVERLAP);
    return { t, fields: { day: b.day, pauseMin, kind: b.kind, projectId, label } };
  }
  // Kurze Beschreibungen für den Verlauf (st_log.detail), Zeiten in Berliner Zeit.
  const span = t => `${berlin(Date.parse(t.startAt)).hm} bis ${berlin(Date.parse(t.endAt)).hm}`;
  const summary = (day, t) => `${day.slice(8, 10)}.${day.slice(5, 7)}., ${span(t)}`;
  const timesOf = e => ({ startAt: e.start_at, endAt: e.end_at });
  const changedText = (old, fields, t) => `Eintrag geändert: ${summary(fields.day, t)} (vorher ${old.day === fields.day ? span(timesOf(old)) : summary(old.day, timesOf(old))})`;
  const deletedText = old => `Eintrag gelöscht: ${summary(old.day, timesOf(old))}`;
  const lockedRes = res => res.status(409).json({ error: 'Dieser Monat ist schon freigegeben. Bitte melde dich bei der Verwaltung.' });
  // Monate vor dem Start für Mitarbeiter (lief vorher die Abrechnung) rechnet die Verwaltung ab.
  const staffRes = (res, day) => res.status(409).json({ error: `${monthName(R.monthOf(day))} rechnet die Verwaltung ab. Bitte melde dich dort.` });
  const staffDay = (userId, day) => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && store.staffBefore(userId, day);
  // Gesperrter Zielmonat vor allen anderen Prüfungen (sonst käme etwa „Überschneidet sich“ statt „schon freigegeben“).
  const dayLocked = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && store.monthLocked(R.monthOf(day));
  const entryOut = e => ({ id: e.id, day: e.day, start: berlin(Date.parse(e.start_at)).hm, end: berlin(Date.parse(e.end_at)).hm,
    pauseMin: e.pause_min, minutes: store.minutesOf(e), kind: e.kind, projectId: e.project_id, label: e.label,
    eventName: e.event_name || null, locked: store.monthLocked(R.monthOf(e.day)) });

  app.get('/api/me/stunden', me, (req, res) => {
    const userId = req.session.userId;
    const nowMs = now();
    const month = req.query.month === undefined ? berlin(nowMs).day.slice(0, 7) : String(req.query.month);
    if (!MONTH_RE.test(month)) return bad(res, 'Bitte einen gültigen Monat angeben.');
    const before = store.staffBefore(userId, month + '-01');
    const entries = store.entriesOf(userId, month).map(entryOut).map(e => (before ? { ...e, locked: true } : e));
    res.json({ month, entries, open: store.openFor(userId, nowMs), events: store.eventsFor(userId, nowMs), totalMin: entries.reduce((s, e) => s + e.minutes, 0),
      balanceMin: store.overtimeMin(userId), locked: before || store.monthLocked(month), office: before });
  });

  app.post('/api/me/stunden', me, (req, res) => {
    const userId = req.session.userId;
    if (staffDay(userId, (req.body || {}).day)) return staffRes(res, req.body.day);
    if (dayLocked((req.body || {}).day)) return lockedRes(res);
    try {
      const { t, fields } = parse(userId, req.body);
      if (store.monthLocked(R.monthOf(fields.day))) return lockedRes(res);
      const id = store.insertEntry(userId, t, fields, userId, now());
      store.log(userId, id, R.monthOf(fields.day), 'angelegt', null, store.nameOf(userId), now(),
        { byId: userId, detail: `Eintrag angelegt: ${summary(fields.day, t)}` });
      res.json({ ok: true, id });
    } catch (err) { fail(res, err); }
  });

  app.put('/api/me/stunden/:id', me, (req, res) => {
    const userId = req.session.userId;
    const old = store.entryOf(userId, Number(req.params.id));
    if (!old) return res.status(404).json({ error: 'Nicht gefunden' });
    if (staffDay(userId, old.day)) return staffRes(res, old.day);
    if (staffDay(userId, (req.body || {}).day)) return staffRes(res, req.body.day);
    if (dayLocked(old.day) || dayLocked((req.body || {}).day)) return lockedRes(res);
    try {
      const { t, fields } = parse(userId, req.body, old);
      if (store.monthLocked(R.monthOf(old.day)) || store.monthLocked(R.monthOf(fields.day))) return lockedRes(res);
      store.updateEntry(old.id, t, fields, now());
      store.log(userId, old.id, R.monthOf(fields.day), 'geaendert', null, store.nameOf(userId), now(),
        { byId: userId, detail: changedText(old, fields, t) });
      res.json({ ok: true, id: old.id });
    } catch (err) { fail(res, err); }
  });

  app.delete('/api/me/stunden/:id', me, (req, res) => {
    const userId = req.session.userId;
    const old = store.entryOf(userId, Number(req.params.id));
    if (!old) return res.status(404).json({ error: 'Nicht gefunden' });
    if (staffDay(userId, old.day)) return staffRes(res, old.day);
    if (store.monthLocked(R.monthOf(old.day))) return lockedRes(res);
    store.deleteEntry(old.id);
    store.log(userId, old.id, R.monthOf(old.day), 'geloescht', null, store.nameOf(userId), now(), { byId: userId, detail: deletedText(old) });
    res.json({ ok: true });
  });

  app.post('/api/me/stunden/ausblenden', me, (req, res) => {
    const { projectId, day } = req.body || {};
    if (projectId === undefined || projectId === null || projectId === '' || typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return bad(res, 'Bitte Event und Tag angeben.');
    if (!store.hasAssignment(req.session.userId, projectId)) return bad(res, 'Zu diesem Event bist du nicht eingeteilt.');
    store.dismiss(req.session.userId, projectId, day);
    res.json({ ok: true });
  });

  // ---- Admin ----
  // Sichtbar: Schalter an oder Abrechnung → Freigabe Personal, sonst nur der Inhaber.
  const adminVisible = userId => (store.live() ? !!mayPersonal(userId) : !!isOwner(userId));
  const noStore = (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); };
  const admin = [requireAdmin, noStore, (req, res, next) => (adminVisible(req.session.userId) ? next() : res.status(403).json({ error: 'Kein Zugriff' }))];
  const adminOf = req => ({ id: req.session.userId, name: store.nameOf(req.session.userId) || 'Admin' });
  const monthOr400 = (req, res) => {
    const month = req.query.month === undefined ? berlin(now()).day.slice(0, 7) : String(req.query.month);
    if (!MONTH_RE.test(month)) { bad(res, 'Bitte einen gültigen Monat angeben.'); return null; }
    return month;
  };
  // Vermerk: Pflicht in einem freigegebenen Monat. Wirft R.Invalid.
  const noteOf = (raw, locked) => {
    const note = typeof raw === 'string' ? raw.trim() : '';
    if (note.length > NOTE_MAX) throw new R.Invalid(`Der Vermerk darf höchstens ${NOTE_MAX} Zeichen haben.`);
    if (locked && !note) throw new R.Invalid('Bitte einen Vermerk angeben.');
    return note || null;
  };
  const notFound = res => res.status(404).json({ error: 'Nicht gefunden' });

  app.get('/api/admin/stunden/status', requireAdmin, noStore, (req, res) => {
    const userId = req.session.userId;
    const owner = !!isOwner(userId);
    const testUsers = owner ? store.testUsers().filter(id => store.isEmployee(id)).map(id => ({ id, name: store.nameOf(id) })) : [];
    const visible = adminVisible(userId);
    // due: Monat, der zur Freigabe ansteht (Admin-Startseite), nur für wen die Seite sichtbar ist.
    // probeMonths: Zahl der Probe-Freigaben (das Einschalten löscht sie), nur für den Inhaber.
    res.json({ visible, enabled: store.enabled(), abrechnung: store.abrechnung(), owner, testUsers, due: visible ? store.dueMonth() : null,
      ...(owner ? { probeMonths: store.probeMonths() } : {}) });
  });

  app.get('/api/admin/stunden', admin, (req, res) => {
    const month = monthOr400(req, res);
    if (!month) return;
    try { res.json(store.month(month)); } catch (err) { fail(res, err); }
  });

  // Summen zum Kopieren: je Person eine Zeile "Name<Tab>Wert".
  app.get('/api/admin/stunden/summen', admin, (req, res) => {
    const month = monthOr400(req, res);
    if (!month) return;
    try {
      const rows = store.month(month).rows.slice().sort((a, b) => a.name.localeCompare(b.name, 'de') || a.userId - b.userId);
      const value = r => (r.mode === 'fest' ? 'fest' : r.mode === 'fehlt' ? 'fehlt' : r.paidMin === null ? 'offen'
        : (r.paidMin / 60).toFixed(2).replace('.', ','));
      res.type('text/plain; charset=utf-8').send(rows.map(r => `${r.name}\t${value(r)}\n`).join(''));
    } catch (err) { fail(res, err); }
  });

  app.get('/api/admin/stunden/pdf', admin, async (req, res) => {
    const month = monthOr400(req, res);
    if (!month) return;
    try {
      const m = store.month(month);
      const people = m.rows.slice().sort((a, b) => a.name.localeCompare(b.name, 'de') || a.userId - b.userId)
        .map(row => ({ row, entries: store.detail(row.userId, month, now()).entries.map(x => entryOut(x.e)),
          notes: store.logOf(row.userId, month).filter(l => l.note) }));
      const buf = await monthPdf({ month, approved: m.approved, probe: !store.live(), people });
      res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="Stunden-${month}.pdf"`, 'Content-Length': buf.length });
      res.end(buf);
    } catch (err) { fail(res, err); }
  });

  app.get('/api/admin/stunden/person/:userId', admin, (req, res) => {
    const userId = Number(req.params.userId);
    if (!store.isEmployee(userId)) return notFound(res);
    const month = monthOr400(req, res);
    if (!month) return;
    const d = store.detail(userId, month, now());
    const missingIds = new Set(d.missing.map(m => String(m.projectId)));
    res.json({ entries: d.entries.map(x => ({ ...entryOut(x.e), flags: x.flags, onSite: x.onSite })), missing: d.missing,
      events: store.eventsInMonth(month, now()).filter(e => !missingIds.has(String(e.projectId))), log: store.logOf(userId, month) });
  });

  app.post('/api/admin/stunden/eintrag', admin, (req, res) => {
    const userId = Number((req.body || {}).userId);
    if (!Number.isInteger(userId) || !store.isEmployee(userId)) return notFound(res);
    try {
      const { t, fields } = parse(userId, req.body);
      const month = R.monthOf(fields.day);
      const note = noteOf(req.body.note, store.monthLocked(month));
      const by = adminOf(req);
      const id = store.insertEntry(userId, t, fields, by.id, now());
      store.log(userId, id, month, 'angelegt', note, by.name, now(), { byId: by.id, detail: `Eintrag nachgetragen: ${summary(fields.day, t)}` });
      res.json({ ok: true, id });
    } catch (err) { fail(res, err); }
  });

  app.put('/api/admin/stunden/eintrag/:id', admin, (req, res) => {
    const old = store.entryById(Number(req.params.id));
    if (!old || !store.isEmployee(old.user_id)) return notFound(res);
    try {
      const { t, fields } = parse(old.user_id, req.body, old);
      const oldMonth = R.monthOf(old.day), month = R.monthOf(fields.day);
      const note = noteOf((req.body || {}).note, store.monthLocked(oldMonth) || store.monthLocked(month));
      const by = adminOf(req);
      const extra = { byId: by.id, detail: changedText(old, fields, t) };
      store.updateEntry(old.id, t, fields, now());
      store.log(old.user_id, old.id, month, 'geaendert', note, by.name, now(), extra);
      if (oldMonth !== month) store.log(old.user_id, old.id, oldMonth, 'geaendert', note, by.name, now(), extra);
      res.json({ ok: true, id: old.id });
    } catch (err) { fail(res, err); }
  });

  app.delete('/api/admin/stunden/eintrag/:id', admin, (req, res) => {
    const old = store.entryById(Number(req.params.id));
    if (!old || !store.isEmployee(old.user_id)) return notFound(res);
    try {
      const month = R.monthOf(old.day);
      const raw = req.body && req.body.note !== undefined ? req.body.note : req.query.note;
      const note = noteOf(raw, store.monthLocked(month));
      store.deleteEntry(old.id);
      const by = adminOf(req);
      store.log(old.user_id, old.id, month, 'geloescht', note, by.name, now(), { byId: by.id, detail: deletedText(old) });
      res.json({ ok: true });
    } catch (err) { fail(res, err); }
  });

  app.post('/api/admin/stunden/freigabe', admin, (req, res) => {
    // seen: gearbeitete Minuten je Person, wie sie auf der Seite standen (sonst 409, ohne seen keine Prüfung).
    const { month, paid, seen } = req.body || {};
    if (typeof month !== 'string' || !MONTH_RE.test(month)) return bad(res, 'Bitte einen gültigen Monat angeben.');
    try {
      const r = store.approve(month, paid, adminOf(req), seen);
      r.pushes.filter(p => store.visibleTo(p.userId)).forEach(sendPush);
      res.json({ ok: true, probe: r.probe });
    } catch (err) { fail(res, err); }
  });

  app.delete('/api/admin/stunden/freigabe/:month', admin, (req, res) => {
    const month = String(req.params.month);
    if (!MONTH_RE.test(month)) return bad(res, 'Bitte einen gültigen Monat angeben.');
    try {
      const r = store.revoke(month, adminOf(req));
      r.pushes.filter(p => store.visibleTo(p.userId)).forEach(sendPush);
      res.json({ ok: true });
    } catch (err) { fail(res, err); }
  });

  // Zeiteinträge eines Monats aus Rentman übernehmen (nur bei Schalter an oder Abrechnung, nicht freigegebene Monate).
  // Tests ersetzen den Rentman-Zugang über app.locals.stundenRentman ({ fetchTimes, fetchWorkTypes }).
  app.post('/api/admin/stunden/rentman', admin, async (req, res) => {
    const month = String((req.body || {}).month || '');
    if (!MONTH_RE.test(month)) return bad(res, 'Bitte einen gültigen Monat angeben.');
    if (!store.live()) return res.status(409).json({ error: 'Bitte zuerst die Abrechnung oder die Stundenerfassung einschalten.' });
    const since = store.liveSince();
    if (since && month < R.monthOf(since)) return res.status(409).json({ error: `Die Stundenerfassung läuft erst ab ${monthName(R.monthOf(since))}.` });
    const locked = () => store.monthLocked(month) && res.status(409).json({ error: `${monthName(month)} ist schon freigegeben.` });
    if (locked()) return;
    const src = app.locals.stundenRentman || rentmanZeiten;
    let rows, workTypes;
    try {
      // Ein Tag Rand auf jeder Seite: Rentman filtert nicht nach Berliner Tag, der Import selbst schon.
      const from = addDays(month + '-01', -1), to = addDays(R.monthEnd(month), 2);
      [rows, workTypes] = await Promise.all([src.fetchTimes(from, to), src.fetchWorkTypes()]);
      // Ohne die Art „Gearbeitet“ wäre jede Zeile „andere Art“ und alles Übernommene würde entfernt.
      if (!workTypes || !workTypes.size) throw Object.assign(new Error('Keine Arbeitszeit-Art'), { status: 'leavetypes' });
    } catch (err) {
      console.error('Stundenerfassung: Rentman-Abruf fehlgeschlagen', err && err.status ? `(${err.status})` : '');
      return res.status(502).json({ error: 'Rentman ist gerade nicht erreichbar. Bitte später noch einmal versuchen.' });
    }
    if (locked()) return;
    try { res.json({ ok: true, ...importer.run({ month, rows, workTypes, by: adminOf(req) }) }); } catch (err) { fail(res, err); }
  });

  // Schalter und Testkonten: nur der Inhaber.
  const owner = [requireAdmin, noStore, (req, res, next) => (isOwner(req.session.userId) ? next() : res.status(403).json({ error: 'Kein Zugriff' }))];

  app.put('/api/admin/stunden/schalter', owner, (req, res) => {
    const on = (req.body || {}).enabled;
    if (typeof on !== 'boolean') return bad(res, 'Bitte an oder aus angeben.');
    try { res.json({ ok: true, removedProbe: store.setEnabled(on) }); } catch (err) { fail(res, err); }
  });

  // Abrechnung nur für Admins (Mitarbeiter sehen nichts, keine Erinnerungen).
  app.put('/api/admin/stunden/abrechnung', owner, (req, res) => {
    const on = (req.body || {}).enabled;
    if (typeof on !== 'boolean') return bad(res, 'Bitte an oder aus angeben.');
    try { res.json({ ok: true, removedProbe: store.setAbrechnung(on) }); } catch (err) { fail(res, err); }
  });

  app.put('/api/admin/stunden/testkonten', owner, (req, res) => {
    try {
      store.setTestUsers((req.body || {}).userIds);
      res.json({ ok: true, userIds: store.testUsers() });
    } catch (err) { fail(res, err); }
  });

  // Erinnerung „Stunden eintragen“. Liefert das Ergebnis der Zustellung (Tests: app.locals.stundenPush).
  const deliver = (userId, title, body, url) => {
    const test = app.locals.stundenPush;
    if (test) return test(userId, title, body, url);
    return push.user ? push.user(userId, title, body, url) : undefined;
  };
  const reminders = createReminders(db, { store, now, send: deliver });
  app.locals.stundenReminders = reminders;

  // visible(userId): gleiche Regel wie die Routen /api/me/stunden* (für /api/me, damit die Startseite ohne Abruf auskommt).
  return { store, reminders, visible: userId => store.visibleTo(userId), bookManual: store.bookManual, keepUntil: store.keepUntil, deleteUser: store.deleteUser };
}

module.exports = { mount };

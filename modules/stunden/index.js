// Stundenerfassung: Mitarbeiter tragen Arbeitszeiten ein, hinter dem Schalter `stunden_aktiv`.
// Entwurf: docs/superpowers/specs/2026-12-17-stundenerfassung-design.md
const { createStore } = require('./store');
const { migrate } = require('./schema');
const { berlin } = require('../eventabschluss/logic');
const R = require('./rules');

const LABEL_MAX = 60;

// opts: requireAuth, requireAdmin, mayPersonal(userId), isOwner(userId), push: { user(userId, title, body, url) }
function mount(app, db, { requireAuth }) {
  migrate(db);
  const store = createStore(db);
  // Uhr pro Anfrage lesen: Tests setzen app.locals.stundenNow.
  const now = () => (typeof app.locals.stundenNow === 'number' ? app.locals.stundenNow : Date.now());
  const bad = (res, text) => res.status(400).json({ error: text });
  const fail = (res, err) => {
    if (err instanceof R.Invalid) return bad(res, err.message);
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
  function parse(userId, b) {
    b = b || {};
    const pauseMin = b.pauseMin === undefined || b.pauseMin === '' ? 0 : Number(b.pauseMin);
    const t = R.entryTimes(b.day, b.start, b.end, pauseMin);
    if (Date.parse(t.startAt) > now()) throw new R.Invalid('Der Beginn darf nicht in der Zukunft liegen.');
    let projectId = null, label = null;
    if (b.kind === 'event') {
      projectId = b.projectId === undefined || b.projectId === null ? '' : String(b.projectId);
      if (!projectId || !store.hasAssignment(userId, projectId)) throw new R.Invalid('Zu diesem Event bist du nicht eingeteilt.');
    } else if (b.kind === 'sonstiges') {
      label = typeof b.label === 'string' ? b.label.trim() : '';
      if (!label) throw new R.Invalid('Bitte beschreibe kurz, was du gemacht hast.');
      if (label.length > LABEL_MAX) throw new R.Invalid(`Die Beschreibung darf höchstens ${LABEL_MAX} Zeichen haben.`);
    } else throw new R.Invalid('Bitte Event oder Sonstiges wählen.');
    return { t, fields: { day: b.day, pauseMin, kind: b.kind, projectId, label } };
  }
  const lockedRes = res => res.status(409).json({ error: 'Dieser Monat ist schon freigegeben. Bitte melde dich bei der Verwaltung.' });
  const entryOut = e => ({ id: e.id, day: e.day, start: berlin(Date.parse(e.start_at)).hm, end: berlin(Date.parse(e.end_at)).hm,
    pauseMin: e.pause_min, minutes: store.minutesOf(e), kind: e.kind, projectId: e.project_id, label: e.label,
    eventName: e.event_name || null, locked: store.monthLocked(R.monthOf(e.day)) });

  app.get('/api/me/stunden', me, (req, res) => {
    const userId = req.session.userId;
    const nowMs = now();
    const month = req.query.month === undefined ? berlin(nowMs).day.slice(0, 7) : String(req.query.month);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return bad(res, 'Bitte einen gültigen Monat angeben.');
    const entries = store.entriesOf(userId, month).map(entryOut);
    res.json({ month, entries, open: store.openFor(userId, nowMs), totalMin: entries.reduce((s, e) => s + e.minutes, 0),
      balanceMin: store.balanceMin(userId), locked: store.monthLocked(month) });
  });

  app.post('/api/me/stunden', me, (req, res) => {
    const userId = req.session.userId;
    try {
      const { t, fields } = parse(userId, req.body);
      if (store.monthLocked(R.monthOf(fields.day))) return lockedRes(res);
      const id = store.insertEntry(userId, t, fields, userId, now());
      store.log(userId, id, R.monthOf(fields.day), 'angelegt', null, store.nameOf(userId), now());
      res.json({ ok: true, id });
    } catch (err) { fail(res, err); }
  });

  app.put('/api/me/stunden/:id', me, (req, res) => {
    const userId = req.session.userId;
    const old = store.entryOf(userId, Number(req.params.id));
    if (!old) return res.status(404).json({ error: 'Nicht gefunden' });
    try {
      const { t, fields } = parse(userId, req.body);
      if (store.monthLocked(R.monthOf(old.day)) || store.monthLocked(R.monthOf(fields.day))) return lockedRes(res);
      store.updateEntry(old.id, t, fields, now());
      store.log(userId, old.id, R.monthOf(fields.day), 'geaendert', null, store.nameOf(userId), now());
      res.json({ ok: true, id: old.id });
    } catch (err) { fail(res, err); }
  });

  app.delete('/api/me/stunden/:id', me, (req, res) => {
    const userId = req.session.userId;
    const old = store.entryOf(userId, Number(req.params.id));
    if (!old) return res.status(404).json({ error: 'Nicht gefunden' });
    if (store.monthLocked(R.monthOf(old.day))) return lockedRes(res);
    store.deleteEntry(old.id);
    store.log(userId, old.id, R.monthOf(old.day), 'geloescht', null, store.nameOf(userId), now());
    res.json({ ok: true });
  });

  app.post('/api/me/stunden/ausblenden', me, (req, res) => {
    const { projectId, day } = req.body || {};
    if (projectId === undefined || projectId === null || projectId === '' || typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return bad(res, 'Bitte Event und Tag angeben.');
    if (!store.hasAssignment(req.session.userId, projectId)) return bad(res, 'Zu diesem Event bist du nicht eingeteilt.');
    store.dismiss(req.session.userId, projectId, day);
    res.json({ ok: true });
  });

  return { store };
}

module.exports = { mount };

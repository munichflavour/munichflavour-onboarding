// Einsätze in der App (Entwurf docs/superpowers/specs/2026-12-16-einsatz-verfuegbarkeit-design.md): Verfügbarkeitsanfragen
// aus Rentman beantworten, Pushes zur Einteilung, Einsatz absagen. Alles Neue nur für freigeschaltete Mitarbeiter
// (user_programs, Schlüssel „einsatz“); die Personalplanung bleibt in Rentman.
const { migrate } = require('./schema');
const defaultRentman = require('./rentman');
const { getMeta, setMeta } = require('./schema');
const { splitDays } = require('./days');
const { applyInvitations, ARTEN } = require('./invitations');
const { writeAvail, remarkOf, syncOf } = require('./writer');
const F = require('./format');
const NOTE_MAX = 300;

const PILOT_DAYS = 90;

// Freigeschaltet: Mitarbeiterkonto, nicht ausgeschieden, Programm „einsatz“. Admins nie (Entscheidung des Inhabers).
const { isPilot, pilotUsers } = require('./pilot');
const { notifyAssignments } = require('./notify');
const C = require('./cancel');
const O = require('./overview');

function mount(app, db, { requireAuth, requireAdmin, push = {}, isOwner = () => false } = {}) {
  migrate(db);
  const now = () => (app.locals.einsatzNow || app.locals.eventabschlussNow || Date.now)();
  // to: 'admins' oder { user: id }. In Tests fängt app.locals.einsatzPush alle Meldungen ab.
  const send = (to, title, body, url) => {
    const test = app.locals.einsatzPush;
    const fn = test ? () => test(to, title, body, url)
      : to === 'admins' ? () => push.admins && push.admins(title, body, url)
        : () => push.user && push.user(to.user, title, body, url);
    return Promise.resolve().then(fn).catch(err => console.error('Einsatz: Push fehlgeschlagen', err.message));
  };

  const crewOf = userId => db.prepare('SELECT rentman_crew_id c FROM users WHERE id = ?').get(userId)?.c || null;

  // Für /api/eventabschluss/mine und die Erinnerungen des Eventabschlusses.
  const hooks = {
    mineOptions(userId) {
      if (!isPilot(db, userId)) return null;
      return { days: PILOT_DAYS, hide: C.hiddenProjects(db, userId), extra: C.mineExtra(db, userId, crewOf(userId)) };
    },
    cancelled(projectId, userId) { return C.isCancelled(db, projectId, userId); },
  };

  // Rentman-Zugang; in Tests ersetzt app.locals.einsatzRentman einzelne Aufrufe.
  const rentman = () => ({ ...defaultRentman, ...(app.locals.einsatzRentman || {}) });
  const ownerOnly = (req, res, next) => (isOwner(req.session.userId) ? next() : res.status(403).json({ error: 'Nur für den Inhaber.' }));
  const rentmanFail = (res, err) => res.status(err.status === 503 ? 503 : 502)
    .json({ error: err.status === 503 ? 'Rentman ist nicht eingerichtet.' : `Rentman: ${err.message}${err.detail ? ` (${err.detail})` : ''}` });

  // Schritt 0: Was liefert Rentman an Einladungen? Nur Anzahlen und Feldnamen, keine Namen oder Texte.
  app.get('/api/admin/einsatz/diagnose', requireAdmin, ownerOnly, async (req, res) => {
    try {
      const rows = await rentman().fetchInvitations();
      const arten = {};
      const felder = new Set();
      for (const r of rows) { arten[r.type || 'unbekannt'] = (arten[r.type || 'unbekannt'] || 0) + 1; Object.keys(r).forEach(k => felder.add(k)); }
      const avail = rows.filter(r => ARTEN.has(r.type));
      const crewIds = new Set(db.prepare('SELECT rentman_crew_id c FROM users WHERE rentman_crew_id IS NOT NULL AND left_at IS NULL').all().map(r => r.c));
      res.json({ arten, felder: [...felder].sort(),
        verfuegbarkeit: { anzahl: avail.length, mitFunktion: avail.filter(r => r.function).length,
          mitAppKonto: avail.filter(r => crewIds.has(defaultRentman.idOf(r.crewmember))).length },
        testpersonen: pilotUsers(db).length });
    } catch (err) { rentmanFail(res, err); }
  });

  // Schritt 0: Darf die App Verfügbarkeiten schreiben? Eintrag in der Vergangenheit bei der ersten Testperson anlegen,
  // in Rentman wiederfinden und gleich wieder löschen.
  app.post('/api/admin/einsatz/diagnose/schreibtest', requireAdmin, ownerOnly, async (req, res) => {
    const pilot = pilotUsers(db).find(u => u.crewId);
    if (!pilot) return res.status(409).json({ error: 'Erst eine Testperson freischalten, die mit Rentman verbunden ist.' });
    const steps = [];
    const R = rentman();
    let id = null;
    try {
      // Wie eine echte Antwort (Status verfügbar, Zukunft): der alte Probe-Eintrag (Status „unbekannt“, Jahr 2000) bekam Fehler 500, echte Antworten nicht.
      // Eine Stunde nachts in rund einem Jahr stört keine Planung und wird gleich wieder gelöscht.
      const day = new Date(now() + 365 * 86400000).toISOString().slice(0, 10);
      id = (await R.createAvailability(pilot.crewId, { start: `${day}T02:00:00.000Z`, end: `${day}T03:00:00.000Z`, status: 'B',
        remark: 'Prüfung der Munich-Flavour-App, wird sofort gelöscht' })).id;
      steps.push({ schritt: 'anlegen', ok: true });
      const list = await R.listAvailability(pilot.crewId);
      steps.push({ schritt: 'wiederfinden', ok: list.some(r => String(r.id) === String(id)) });
      await R.deleteAvailability(id);
      steps.push({ schritt: 'löschen', ok: true });
    } catch (err) {
      steps.push({ schritt: id ? 'nach dem Anlegen' : 'anlegen', ok: false, fehler: `${err.message}${err.detail ? ` (${err.detail})` : ''}` });
    }
    res.json({ ok: steps.every(s => s.ok) && steps.length === 3, steps });
  });

  // Schreiben nach Rentman nie gleichzeitig (Lauf und Antwort): sonst könnte ein Eintrag doppelt angelegt werden.
  let chain = Promise.resolve();
  const serial = fn => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };
  const pilotOnly = (req, res, next) => (isPilot(db, req.session.userId) ? next()
    : res.status(403).json({ error: 'Einsätze in der App sind für dich noch nicht freigeschaltet.' }));

  // Offen = nicht verschwunden, Tag noch nicht begonnen, Frist nicht vorbei.
  const isOpen = (inv, t) => !inv.gone && Date.parse(inv.start) > t && (!inv.expiration || Date.parse(inv.expiration) > t);
  function card(inv, userId) {
    const answers = db.prepare(`SELECT a.*, v.state, v.tries FROM ei_answers a LEFT JOIN ei_avail v ON v.id = a.avail_id
      WHERE a.invitation_id = ? AND a.user_id = ?`).all(inv.id, userId);
    const by = Object.fromEntries(answers.map(a => [a.day, a]));
    const days = splitDays(inv.start, inv.end).map(d => ({ ...d, answer: by[d.day] ? by[d.day].answer : null, sync: by[d.day] ? syncOf(by[d.day].state, by[d.day].tries) : null }));
    const last = answers.reduce((m, a) => (!m || a.answered_at > m.answered_at ? a : m), null);
    return { id: inv.id, projectName: inv.project_name || null, projectNumber: inv.project_number || null, fn: inv.function_name || null,
      start: inv.start, end: inv.end, expiration: inv.expiration || null, remark: inv.remark || null, days,
      note: last ? last.note || '' : '', answeredAt: last ? last.answered_at : null, rentmanAnswer: inv.rentman_answer || null,
      done: days.every(d => d.answer) || !!inv.rentman_answer };
  }
  const openFor = (userId, t) => {
    const crew = crewOf(userId);
    if (!crew) return [];
    return db.prepare('SELECT * FROM ei_invitations WHERE crew_id = ? AND gone = 0 ORDER BY start').all(crew).filter(inv => isOpen(inv, t));
  };

  app.get('/api/einsatz/anfragen', requireAuth, pilotOnly, (req, res) => {
    res.json({ linked: !!crewOf(req.session.userId), anfragen: openFor(req.session.userId, now()).map(inv => card(inv, req.session.userId)) });
  });

  app.put('/api/einsatz/anfragen/:id', requireAuth, pilotOnly, async (req, res) => {
    const userId = req.session.userId, t = now();
    const inv = db.prepare('SELECT * FROM ei_invitations WHERE id = ?').get(String(req.params.id));
    if (!inv || inv.crew_id !== crewOf(userId)) return res.status(404).json({ error: 'Diese Anfrage gibt es für dich nicht.' });
    if (!isOpen(inv, t)) return res.status(409).json({ error: 'Diese Anfrage ist abgelaufen.' });
    const body = req.body || {};
    const days = splitDays(inv.start, inv.end);
    const list = Array.isArray(body.answers) ? body.answers : [];
    if (!list.length || list.some(a => !a || !days.some(d => d.day === a.day) || !['yes', 'no'].includes(a.answer))) {
      return res.status(400).json({ error: 'Bitte für jeden Tag „Ich kann“ oder „Ich kann nicht“ wählen.' });
    }
    const note = typeof body.note === 'string' ? body.note.trim().replace(/\s+/g, ' ') : '';
    if (note.length > NOTE_MAX) return res.status(400).json({ error: 'Die Notiz ist zu lang.' });
    const at = new Date(t).toISOString();
    const ids = [];
    db.transaction(() => {
      const remark = remarkOf(note);
      for (const a of list) {
        const d = days.find(x => x.day === a.day);
        const status = a.answer === 'yes' ? 'B' : 'N';
        const old = db.prepare('SELECT avail_id FROM ei_answers WHERE invitation_id = ? AND user_id = ? AND day = ?').get(inv.id, userId, d.day);
        let availId = old && old.avail_id;
        if (availId) {
          // „unsure“ bleibt: der Schreiber sieht erst nach, ob Rentman den Eintrag schon hat.
          // Unveränderte Tage bleiben, wie sie sind (kein zweites Schreiben nach Rentman).
          db.prepare(`UPDATE ei_avail SET status = ?, remark = ?, tries = 0, updated_at = ?,
            state = CASE WHEN state = 'unsure' THEN 'unsure' ELSE 'pending' END
            WHERE id = ? AND (status != ? OR remark != ? OR state IN ('deleted','delete'))`).run(status, remark, at, availId, status, remark);
        } else {
          availId = Number(db.prepare(`INSERT INTO ei_avail (crew_id, start, end, status, remark, state, updated_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)`)
            .run(inv.crew_id, d.start, d.end, status, remark, at).lastInsertRowid);
        }
        db.prepare(`INSERT INTO ei_answers (invitation_id, user_id, day, start, end, answer, note, answered_at, avail_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(invitation_id, user_id, day) DO UPDATE SET answer = excluded.answer, answered_at = excluded.answered_at, avail_id = excluded.avail_id`)
          .run(inv.id, userId, d.day, d.start, d.end, a.answer, note || null, at, availId);
        ids.push(availId);
      }
      // Die Notiz gilt für die ganze Anfrage.
      db.prepare('UPDATE ei_answers SET note = ? WHERE invitation_id = ? AND user_id = ?').run(note || null, inv.id, userId);
      const others = db.prepare('SELECT avail_id id FROM ei_answers WHERE invitation_id = ? AND user_id = ? AND avail_id IS NOT NULL').all(inv.id, userId);
      for (const { id } of others) {
        const ch = db.prepare(`UPDATE ei_avail SET remark = ?, tries = 0, updated_at = ?, state = CASE WHEN state = 'unsure' THEN 'unsure' ELSE 'pending' END
          WHERE id = ? AND remark != ? AND state NOT IN ('delete','deleted')`).run(remark, at, id, remark).changes;
        if (ch && !ids.includes(id)) ids.push(id);
      }
    })();
    await serial(() => writeAvail(db, rentman(), t, ids)).catch(err => console.error('Einsatz: Schreiben fehlgeschlagen', err.message));
    res.json({ ok: true, anfrage: card(db.prepare('SELECT * FROM ei_invitations WHERE id = ?').get(inv.id), userId) });
  });

  C.mountCancel(app, db, { requireAuth, requireAdmin, pilotOnly, crewOf, now, send,
    write: ids => serial(() => writeAvail(db, rentman(), now(), ids)).catch(err => console.error('Einsatz: Schreiben fehlgeschlagen', err.message)) });

  // ---- Admin: Übersicht „Verfügbarkeiten“ und Zähler für die Startseite ----
  app.get('/api/admin/einsatz/uebersicht', requireAdmin, (req, res) => {
    const t = now();
    res.json({ projects: O.overview(db, t), cancellations: C.adminList(db, t), owner: !!isOwner(req.session.userId),
      testpersonen: pilotUsers(db).length, writeErrors: O.writeErrors(db) });
  });
  app.get('/api/admin/einsatz/count', requireAdmin, (req, res) => {
    // active: mindestens eine Testperson oder noch etwas offen; sonst bleibt die Kachel auf der Startseite weg.
    const c = { ...C.counts(db, now()), writeErrors: O.writeErrors(db) };
    res.json({ ...c, active: pilotUsers(db).length > 0 || c.decide + c.clear + c.writeErrors > 0 });
  });
  // „Erneut versuchen“: alle hängenden Antworten noch einmal nach Rentman schreiben.
  app.post('/api/admin/einsatz/retry', requireAdmin, async (req, res) => {
    O.resetTries(db);
    await serial(() => writeAvail(db, rentman(), now())).catch(err => console.error('Einsatz: Schreiben fehlgeschlagen', err.message));
    res.json({ ok: true, writeErrors: O.writeErrors(db) });
  });

  // Neue Anfragen an Testpersonen melden (einmal je Einladung, nie beim allerersten Lauf, nicht wenn schon in Rentman beantwortet).
  async function pushNew(ids, t) {
    for (const id of ids) {
      const inv = db.prepare('SELECT * FROM ei_invitations WHERE id = ?').get(id);
      if (!inv || inv.pushed_at || inv.rentman_answer || !isOpen(inv, t)) continue;
      const user = pilotUsers(db).find(u => u.crewId === inv.crew_id);
      if (!user) continue;
      db.prepare('UPDATE ei_invitations SET pushed_at = ? WHERE id = ?').run(new Date(t).toISOString(), id);
      await send({ user: user.id }, 'Hast du Zeit?', `${inv.project_name || 'Verfügbarkeitsanfrage'}, ${F.span(inv.start, inv.end)}`, '/employee.html');
    }
  }

  async function readInvitations(t) {
    const R = rentman();
    let rows;
    try { rows = await R.fetchInvitations(); } catch (err) {
      console.error('Einsatz: Einladungen nicht lesbar, Status', err.status || 'unbekannt');
      return;
    }
    const fresh = await applyInvitations(db, rows, t, { fn: id => R.fetchFunction(id), project: id => R.fetchProject(id) });
    if (!getMeta(db, 'inv_seeded')) { setMeta(db, 'inv_seeded', new Date(t).toISOString()); return; }
    await pushNew(fresh, t);
  }

  const jobs = {
    async run() {
      const t = now();
      await readInvitations(t);
      await serial(() => writeAvail(db, rentman(), t)).catch(err => console.error('Einsatz: Schreiben fehlgeschlagen', err.message));
      await notifyAssignments(db, t, send).catch(err => console.error('Einsatz: Pushes zur Einteilung fehlgeschlagen', err.message));
      C.markCleared(db, t);
      return {};
    },
    start() {
      const tick = () => jobs.run().catch(err => console.error('Einsatz: Lauf fehlgeschlagen', err.message));
      tick();
      setInterval(tick, 5 * 60 * 1000).unref();
    },
  };
  app.locals.einsatzJobs = jobs;
  return { jobs, hooks, send, now, requireAuth, requireAdmin, isOwner };
}

module.exports = { mount, isPilot, pilotUsers, PILOT_DAYS };

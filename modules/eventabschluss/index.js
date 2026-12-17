// Eventabschluss: Routen für Mitarbeiter (eigene Events, Liste ausfüllen) und Admin (Übersicht, Zusammenfassung,
// Bearbeiten, Wieder öffnen, Ohne Liste schließen, Personen ausblenden, Abgleich, Diagnose).
const { migrate } = require('./schema');
const { createSync } = require('./sync');
const { diagnoseCrew } = require('./rentmanCrew');
const L = require('./logic');

const { OVERDUE_MS } = L;   // überfällig 1 Tag nach dem Ende des Events
// Erinnerungen nur für frische Fälle: Push an die Mitarbeiter bis 12 Stunden nach dem Ende, an die Admins bis 1 Tag
// nach dem Überfälligwerden. So schickt der erste Lauf nach einer Pause keine alten Meldungen nach.
const END_PUSH_WINDOW_MS = 12 * 3600 * 1000;
const OVERDUE_PUSH_WINDOW_MS = 24 * 3600 * 1000;
const REMINDER_INTERVAL_MS = 5 * 60 * 1000;
const WINDOW_BACK_MS = 60 * 24 * 3600 * 1000;
const WINDOW_AHEAD_MS = 14 * 24 * 3600 * 1000;

const parse = text => { try { return text ? JSON.parse(text) : null; } catch { return null; } };

// push: { admins(title, body, url), owner(title, body, url), user(userId, title, body, url) }; isOwner(userId): bekommt der
// Admin den Hinweis „Rechnungen stellen“ (nur der Inhaber).
// mineOptions(userId): längere Liste und ausgeblendete Projekte für Einsätze in der App (null = wie bisher);
// skipReminder(projectId, userId): keine Erinnerung „Abschlussliste ausfüllen“ (bestätigte Absage).
function mount(app, db, { requireAuth, requireAdmin, push = {}, isOwner = () => true, mineOptions = () => null, skipReminder = () => false }) {
  migrate(db);
  const sync = createSync(db);
  app.locals.eventabschlussSync = sync;
  const now = () => (app.locals.eventabschlussNow || Date.now)();
  // to: 'admins', 'owner' oder { user: id }. In Tests fängt app.locals.eventabschlussPush alle Meldungen ab.
  const send = (to, title, body, url) => {
    const test = app.locals.eventabschlussPush;
    const fn = test ? () => test(to, title, body, url)
      : to === 'admins' ? () => push.admins && push.admins(title, body, url)
        : to === 'owner' ? () => push.owner && push.owner(title, body, url)
          : () => push.user && push.user(to.user, title, body, url);
    return Promise.resolve().then(fn).catch(err => console.error('Eventabschluss: Push fehlgeschlagen', err.message));
  };
  const me = req => db.prepare('SELECT id, full_name name FROM users WHERE id = ?').get(req.session.userId);

  // Volle Liste eines Projekts (für Lesen und als Vorlage beim Wieder-Öffnen)
  function reportFull(projectId) {
    const r = db.prepare('SELECT * FROM ea_reports WHERE project_id = ?').get(String(projectId));
    if (!r) return null;
    return { status: r.status, data: parse(r.data), snapshot: parse(r.snapshot), byName: r.by_name, at: r.at, reason: r.reason,
      invoicedAt: r.invoiced_at || null, invoicedBy: r.invoiced_by || null };
  }
  // Felder beim Verbrauch: aus dem Rentman-Material des Events, dazu schon gespeicherte Zahlen der Liste.
  const fieldsOf = (id, report) => L.fieldsFor(db.prepare('SELECT material FROM ea_events WHERE project_id = ?').get(String(id)), report && report.data);
  const summaryOf = r => (r && r.data && r.snapshot ? L.summaryText(r) : null);
  const partsOf = r => (r && r.status === 'eingegangen' && r.data && r.snapshot ? L.summaryParts(r) : null);
  const hm = at => L.berlin(at).hm;

  // ---- Mitarbeiter ----
  app.get('/api/eventabschluss/mine', requireAuth, (req, res) => {
    const opts = mineOptions(req.session.userId);
    const out = L.eventsForUser(db, req.session.userId, now(), opts || undefined);
    res.json(opts ? { ...out, pilot: true, ...(opts.extra || {}) } : out);
  });

  // Admins sehen jedes Event, Mitarbeiter nur ihre eigenen (sonst 404, damit nichts über fremde Events verraten wird).
  const detailFor = (req, id) => (req.session.role === 'admin' ? L.eventDetail(db, id, now()) : L.eventForUser(db, req.session.userId, id, now()));

  app.get('/api/eventabschluss/event/:id', requireAuth, (req, res) => {
    const d = detailFor(req, req.params.id);
    if (!d) return res.status(404).json({ error: 'Dieses Event gibt es für dich nicht.' });
    const report = reportFull(req.params.id);
    res.json({ ...d, report, summary: report && report.status === 'eingegangen' ? summaryOf(report) : null, fields: fieldsOf(req.params.id, report) });
  });

  app.post('/api/eventabschluss/event/:id', requireAuth, (req, res) => {
    const d = detailFor(req, req.params.id);
    if (!d) return res.status(404).json({ error: 'Dieses Event gibt es für dich nicht.' });
    const conflict = c => res.status(409).json({ error: `Schon ausgefüllt von ${c.byName} um ${hm(c.at)}. Deine Eingaben wurden nicht gespeichert.`, byName: c.byName, at: c.at });
    const existing = reportFull(req.params.id);
    if (existing && existing.status !== 'offen') {
      if (existing.status === 'ohne') return res.status(409).json({ error: 'Diese Liste wurde vom Admin geschlossen.' });
      return conflict(existing);
    }
    if (!d.event.fillable) return res.status(403).json({ error: 'Die Liste kann erst am letzten Event-Tag ausgefüllt werden.' });
    const v = L.validateReport(req.body, fieldsOf(req.params.id, existing));
    if (!v.ok) return res.status(400).json({ error: v.error });
    const user = me(req);
    const r = L.submitReport(db, req.params.id, v.data, { id: user.id, name: user.name }, now());
    if (r.conflict) return conflict(r.conflict);
    send('owner', 'Abschlussliste eingegangen', `${d.event.name}: Die Rechnung kann gestellt werden.`, `/admin.html#eventabschluss=${encodeURIComponent(d.event.projectId)}`);
    res.json({ ok: true });
  });

  // ---- Admin ----
  function overview(userId) {
    const t = now();
    const events = db.prepare('SELECT * FROM ea_events WHERE confirmed_seen = 1 ORDER BY last_end DESC').all();
    const crewNames = db.prepare(`SELECT COALESCE(c.name, 'Unbekannt') name FROM ea_assignments a LEFT JOIN ea_crew c ON c.id = a.crew_id
      WHERE a.project_id = ? GROUP BY a.crew_id ORDER BY MIN(a.start), c.name`);
    const open = [];
    for (const ev of events) {
      const st = L.eventState(db, ev, t);
      // Wie bei den Mitarbeitern ab Beginn am letzten Event-Tag; isOpen (Ende vorbei) zählt die Startseite.
      if (!st.fillable) continue;
      open.push({ ...st, overdue: Date.parse(ev.last_end) + OVERDUE_MS < t, crew: crewNames.all(ev.project_id).map(c => c.name) });
    }
    open.sort((a, b) => a.end.localeCompare(b.end));
    const done = db.prepare("SELECT * FROM ea_reports WHERE status IN ('eingegangen','ohne') ORDER BY at DESC LIMIT 500").all().map(r => {
      const snap = parse(r.snapshot) || {};
      const ev = db.prepare('SELECT name, number, first_start, last_end FROM ea_events WHERE project_id = ?').get(r.project_id) || {};
      return { projectId: r.project_id, status: r.status, name: snap.name || ev.name || 'Unbekannt', number: snap.number || ev.number || null,
        start: snap.start || ev.first_start || null, byName: r.by_name, at: r.at, reason: r.reason, invoiced: !!r.invoiced_at };
    });
    // Ohne App-Konto: kein Konto verbunden, oder nur ein ausgeschiedenes und die Person ist noch für kommende Einsätze
    // eingeplant (Rentman-Planung anpassen). Vergangene Einsätze von Ehemaligen lösen keinen Hinweis aus.
    const unmatched = db.prepare(`SELECT c.id crewId, c.name FROM ea_crew c
      WHERE EXISTS (SELECT 1 FROM ea_assignments a JOIN ea_events e ON e.project_id = a.project_id
        WHERE a.crew_id = c.id AND e.confirmed_seen = 1 AND a.end >= ? AND a.start <= ?)
      AND NOT EXISTS (SELECT 1 FROM users u WHERE u.rentman_crew_id = c.id AND (u.left_at IS NULL
        OR NOT EXISTS (SELECT 1 FROM ea_assignments a2 JOIN ea_events e2 ON e2.project_id = a2.project_id
          WHERE a2.crew_id = c.id AND e2.confirmed_seen = 1 AND a2.end >= ? AND a2.start <= ?)))
      AND c.ignored = 0
      ORDER BY c.name`).all(new Date(t - WINDOW_BACK_MS).toISOString(), new Date(t + WINDOW_AHEAD_MS).toISOString(),
      new Date(t).toISOString(), new Date(t + WINDOW_AHEAD_MS).toISOString());
    const last = sync.last();
    const ignored = db.prepare('SELECT id crewId, name FROM ea_crew WHERE ignored = 1 ORDER BY name').all();
    // Eingegangen, aber noch keine Rechnung in Rentman gestellt: Hinweis auf der Admin-Startseite.
    // Nur der Inhaber stellt die Rechnungen: alle anderen Admins bekommen den Hinweis nicht (die Listen sehen sie).
    const toInvoice = isOwner(userId) ? done.filter(e => e.status === 'eingegangen' && !e.invoiced) : [];
    return { open, done, unmatched, ignored, toInvoice,
      counts: { overdue: open.filter(e => e.overdue).length, unmatched: unmatched.length, invoice: toInvoice.length }, sync: last };
  }

  app.get('/api/admin/eventabschluss', requireAdmin, (req, res) => {
    res.json(overview(req.session.userId));
  });

  // Bevorstehende Events der nächsten 7 Tage für die Admin-Startseite (vor /:id, sonst wäre „woche“ eine Projekt-ID).
  app.get('/api/admin/eventabschluss/woche', requireAdmin, (req, res) => {
    res.json({ events: L.weekForAdmin(db, now()) });
  });

  app.get('/api/admin/eventabschluss/diagnose', requireAdmin, async (req, res) => {
    try {
      res.json(await diagnoseCrew());
    } catch (err) {
      res.status(err.status === 503 ? 503 : 502).json({ error: err.status === 503 ? 'Rentman ist nicht eingerichtet.' : 'Rentman antwortet gerade nicht. Bitte später erneut versuchen.' });
    }
  });

  // Welche Materialgruppen hat die App bei den anstehenden Events gefunden? Nur aus der eigenen Datenbank.
  app.get('/api/admin/eventabschluss/material', requireAdmin, (req, res) => {
    const t = now();
    const rows = db.prepare(`SELECT project_id, name, number, first_start, material, material_at FROM ea_events
      WHERE confirmed_seen = 1 AND gone = 0 AND last_end >= ? AND first_start <= ? ORDER BY first_start LIMIT 30`)
      .all(new Date(t - OVERDUE_MS).toISOString(), new Date(t + WINDOW_AHEAD_MS).toISOString());
    res.json(rows.map(r => {
      const m = parse(r.material);
      return { projectId: r.project_id, name: r.name, number: r.number, start: r.first_start, readAt: r.material_at,
        groups: m ? (m.all || m.groups.map(g => ({ name: g.name, kind: g.kind, booked: true }))) : null };
    }));
  });

  app.post('/api/admin/eventabschluss/sync', requireAdmin, async (req, res) => {
    const r = await sync.run();
    res.status(r.ok ? 200 : 502).json(r);
  });

  app.get('/api/admin/eventabschluss/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id);
    const d = L.eventDetail(db, id, now());
    const report = reportFull(id);
    if (!d && !report) return res.status(404).json({ error: 'Nicht gefunden' });
    const history = db.prepare('SELECT action, by_name byName, at FROM ea_history WHERE project_id = ? ORDER BY id').all(id);
    res.json({ event: d ? d.event : null, crew: d ? d.crew : [], report, history, summary: summaryOf(report), parts: partsOf(report), fields: fieldsOf(id, report) });
  });

  const admin = req => { const u = me(req); return { id: u.id, name: u.name }; };
  const addHistory = (id, action, user, before) => db.prepare('INSERT INTO ea_history (project_id, action, by_user, by_name, at, before) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, action, user.id, user.name, new Date(now()).toISOString(), before ? JSON.stringify(before) : null);
  const eventExists = id => !!db.prepare('SELECT 1 FROM ea_events WHERE project_id = ?').get(id);

  // Bearbeiten: eine eingegangene Liste überschreiben; eine offene füllt der Admin damit selbst aus.
  app.put('/api/admin/eventabschluss/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id);
    const v = L.validateReport(req.body, fieldsOf(id, reportFull(id)));
    if (!v.ok) return res.status(400).json({ error: v.error });
    const user = admin(req);
    const before = db.prepare('SELECT * FROM ea_reports WHERE project_id = ?').get(id);
    if (!before || before.status === 'offen') {
      if (!eventExists(id)) return res.status(404).json({ error: 'Nicht gefunden' });
      L.submitReport(db, id, v.data, user, now());
      return res.json({ ok: true });
    }
    if (before.status !== 'eingegangen') return res.status(409).json({ error: 'Diese Liste wurde ohne Angaben geschlossen. Bitte erst wieder öffnen.' });
    db.transaction(() => {
      db.prepare('UPDATE ea_reports SET data = ? WHERE project_id = ?').run(JSON.stringify(v.data), id);
      addHistory(id, 'geaendert', user, before);
    })();
    res.json({ ok: true });
  });

  // Rechnung in Rentman gestellt (oder zurücknehmen). Nur für eingegangene Listen.
  app.post('/api/admin/eventabschluss/:id/invoiced', requireAdmin, (req, res) => {
    const id = String(req.params.id);
    const done = req.body ? req.body.done : undefined;
    if (typeof done !== 'boolean') return res.status(400).json({ error: 'Ungültige Angabe.' });
    const rep = db.prepare('SELECT status FROM ea_reports WHERE project_id = ?').get(id);
    if (!rep || rep.status !== 'eingegangen') return res.status(409).json({ error: 'Die Rechnung gibt es erst, wenn die Liste eingegangen ist.' });
    const user = admin(req);
    db.transaction(() => {
      db.prepare('UPDATE ea_reports SET invoiced_at = ?, invoiced_by = ? WHERE project_id = ?')
        .run(done ? new Date(now()).toISOString() : null, done ? user.name : null, id);
      addHistory(id, done ? 'rechnung' : 'rechnung_zurueck', user, null);
    })();
    res.json({ ok: true });
  });

  app.post('/api/admin/eventabschluss/:id/reopen', requireAdmin, (req, res) => {
    const id = String(req.params.id);
    const before = db.prepare('SELECT * FROM ea_reports WHERE project_id = ?').get(id);
    if (!before || before.status === 'offen') return res.status(409).json({ error: 'Die Liste ist schon offen.' });
    db.transaction(() => {
      db.prepare("UPDATE ea_reports SET status = 'offen', reason = NULL, invoiced_at = NULL, invoiced_by = NULL WHERE project_id = ?").run(id);
      addHistory(id, 'geoeffnet', admin(req), before);
    })();
    res.json({ ok: true });
  });

  app.post('/api/admin/eventabschluss/:id/close', requireAdmin, (req, res) => {
    const id = String(req.params.id);
    const reason = typeof (req.body && req.body.reason) === 'string' ? req.body.reason.trim() : '';
    if (!reason) return res.status(400).json({ error: 'Bitte einen Grund angeben.' });
    if (reason.length > 500) return res.status(400).json({ error: 'Der Grund ist zu lang.' });
    if (!eventExists(id)) return res.status(404).json({ error: 'Nicht gefunden' });
    const before = db.prepare('SELECT * FROM ea_reports WHERE project_id = ?').get(id);
    if (before && before.status !== 'offen') return res.status(409).json({ error: 'Die Liste ist schon geschlossen.' });
    const user = admin(req);
    db.transaction(() => {
      db.prepare(`INSERT INTO ea_reports (project_id, status, data, by_user, by_name, at, reason) VALUES (?, 'ohne', ?, ?, ?, ?, ?)
        ON CONFLICT(project_id) DO UPDATE SET status = 'ohne', by_user = excluded.by_user, by_name = excluded.by_name, at = excluded.at, reason = excluded.reason`)
        .run(id, before ? before.data : null, user.id, user.name, new Date(now()).toISOString(), reason);
      addHistory(id, 'ohne', user, before);
    })();
    res.json({ ok: true });
  });

  // Ausblenden: Platzhalter oder Personen ohne App-Konto (z. B. Inhaber) erzeugen keinen Hinweis mehr.
  app.put('/api/admin/rentman-crew/:id/ignored', requireAdmin, (req, res) => {
    const flag = req.body ? req.body.ignored : undefined;
    if (typeof flag !== 'boolean') return res.status(400).json({ error: 'Ungültige Angabe.' });
    const r = db.prepare('UPDATE ea_crew SET ignored = ? WHERE id = ?').run(flag ? 1 : 0, String(req.params.id));
    if (!r.changes) return res.status(404).json({ error: 'Diese Rentman-Person gibt es nicht.' });
    res.json({ ok: true });
  });

  // Erinnerungen (alle 5 Minuten): Push an die eingeplanten Mitarbeiter, sobald ein Event vorbei ist, und an die
  // Admins, sobald eine Liste überfällig ist. Jede Meldung je Event nur einmal (ea_events.end_push_at, overdue_push_at).
  const reminders = {
    async run(t = now()) {
      const events = db.prepare(`SELECT * FROM ea_events WHERE confirmed_seen = 1 AND cancelled = 0 AND gone = 0
        AND last_end IS NOT NULL AND last_end <= ? AND last_end >= ?`).all(new Date(t).toISOString(), new Date(t - OVERDUE_MS - OVERDUE_PUSH_WINDOW_MS).toISOString());
      const crewUsers = db.prepare(`SELECT DISTINCT u.id FROM ea_assignments a JOIN users u ON u.rentman_crew_id = a.crew_id
        WHERE a.project_id = ? AND u.left_at IS NULL ORDER BY u.id`);
      const sent = [];
      for (const ev of events) {
        if (!L.eventState(db, ev, t).isOpen) continue;
        const end = Date.parse(ev.last_end);
        if (!ev.end_push_at && end >= t - END_PUSH_WINDOW_MS) {
          db.prepare('UPDATE ea_events SET end_push_at = ? WHERE project_id = ?').run(new Date(t).toISOString(), ev.project_id);
          for (const u of crewUsers.all(ev.project_id)) {
            if (skipReminder(ev.project_id, u.id)) continue;
            sent.push(send({ user: u.id }, 'Abschlussliste ausfüllen', `${ev.name} ist vorbei. Bitte fülle die Abschlussliste aus.`,
              `/eventabschluss.html?id=${encodeURIComponent(ev.project_id)}`));
          }
        }
        if (!ev.overdue_push_at && end + OVERDUE_MS < t && end + OVERDUE_MS >= t - OVERDUE_PUSH_WINDOW_MS) {
          db.prepare('UPDATE ea_events SET overdue_push_at = ? WHERE project_id = ?').run(new Date(t).toISOString(), ev.project_id);
          sent.push(send('admins', 'Abschlussliste überfällig', `${ev.name}: Die Abschlussliste fehlt seit über einem Tag.`,
            `/admin.html#eventabschluss=${encodeURIComponent(ev.project_id)}`));
        }
      }
      await Promise.all(sent);
      return sent.length;
    },
    start() {
      const tick = () => reminders.run().catch(err => console.error('Eventabschluss: Erinnerungen fehlgeschlagen', err.message));
      tick();
      setInterval(tick, REMINDER_INTERVAL_MS).unref();
    },
  };
  app.locals.eventabschlussReminders = reminders;

  return { sync, overview, reminders };
}

module.exports = { mount };

// Eventabschluss: Routen für Mitarbeiter (eigene Events, Liste ausfüllen) und Admin (Übersicht, Zusammenfassung,
// Bearbeiten, Wieder öffnen, Ohne Liste schließen, Zuordnung zu Rentman-Personen, Abgleich, Diagnose).
const { migrate } = require('./schema');
const { createSync } = require('./sync');
const { diagnoseCrew } = require('./rentmanCrew');
const L = require('./logic');

const OVERDUE_MS = 2 * 24 * 3600 * 1000;
const WINDOW_BACK_MS = 60 * 24 * 3600 * 1000;
const WINDOW_AHEAD_MS = 14 * 24 * 3600 * 1000;

const parse = text => { try { return text ? JSON.parse(text) : null; } catch { return null; } };

function mount(app, db, { requireAuth, requireAdmin, notifyAdmins }) {
  migrate(db);
  const sync = createSync(db);
  app.locals.eventabschlussSync = sync;
  const now = () => (app.locals.eventabschlussNow || Date.now)();
  const notify = (...args) => {
    const fn = app.locals.eventabschlussNotify || notifyAdmins;
    Promise.resolve().then(() => fn && fn(...args)).catch(err => console.error('Eventabschluss: Push fehlgeschlagen', err.message));
  };
  const me = req => db.prepare('SELECT id, full_name name FROM users WHERE id = ?').get(req.session.userId);

  // Volle Liste eines Projekts (für Lesen und als Vorlage beim Wieder-Öffnen)
  function reportFull(projectId) {
    const r = db.prepare('SELECT * FROM ea_reports WHERE project_id = ?').get(String(projectId));
    if (!r) return null;
    return { status: r.status, data: parse(r.data), snapshot: parse(r.snapshot), byName: r.by_name, at: r.at, reason: r.reason };
  }
  // Felder beim Verbrauch: aus dem Rentman-Material des Events, dazu schon gespeicherte Zahlen der Liste.
  const fieldsOf = (id, report) => L.fieldsFor(db.prepare('SELECT material FROM ea_events WHERE project_id = ?').get(String(id)), report && report.data);
  const summaryOf = r => (r && r.data && r.snapshot ? L.summaryText(r) : null);
  const hm = at => L.berlin(at).hm;

  // ---- Mitarbeiter ----
  app.get('/api/eventabschluss/mine', requireAuth, (req, res) => {
    res.json(L.eventsForUser(db, req.session.userId, now()));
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
    if (d.test) {
      // Testkonto: geprüft wie echt, aber nichts gespeichert und keine Push-Nachricht. Die Liste bleibt fürs Team offen.
      const e = d.event;
      const summary = L.summaryText({ data: v.data, snapshot: { name: e.name, number: e.number, start: e.start, end: e.end },
        byName: user.name, at: new Date(now()).toISOString() });
      return res.json({ ok: true, test: true, summary });
    }
    const r = L.submitReport(db, req.params.id, v.data, { id: user.id, name: user.name }, now());
    if (r.conflict) return conflict(r.conflict);
    notify('Abschlussliste eingegangen', d.event.name, `/admin.html#eventabschluss=${encodeURIComponent(d.event.projectId)}`);
    res.json({ ok: true });
  });

  // ---- Admin ----
  function overview() {
    const t = now();
    const events = db.prepare('SELECT * FROM ea_events WHERE confirmed_seen = 1 ORDER BY last_end DESC').all();
    const crewNames = db.prepare(`SELECT COALESCE(c.name, 'Unbekannt') name FROM ea_assignments a LEFT JOIN ea_crew c ON c.id = a.crew_id
      WHERE a.project_id = ? GROUP BY a.crew_id ORDER BY MIN(a.start), c.name`);
    const open = [];
    for (const ev of events) {
      const st = L.eventState(db, ev, t);
      if (!st.isOpen) continue;
      open.push({ ...st, overdue: Date.parse(ev.last_end) + OVERDUE_MS < t, crew: crewNames.all(ev.project_id).map(c => c.name) });
    }
    open.sort((a, b) => a.end.localeCompare(b.end));
    const done = db.prepare("SELECT * FROM ea_reports WHERE status IN ('eingegangen','ohne') ORDER BY at DESC LIMIT 500").all().map(r => {
      const snap = parse(r.snapshot) || {};
      const ev = db.prepare('SELECT name, number, first_start, last_end FROM ea_events WHERE project_id = ?').get(r.project_id) || {};
      return { projectId: r.project_id, status: r.status, name: snap.name || ev.name || 'Unbekannt', number: snap.number || ev.number || null,
        start: snap.start || ev.first_start || null, byName: r.by_name, at: r.at, reason: r.reason };
    });
    const unmatched = db.prepare(`SELECT c.id crewId, c.name FROM ea_crew c
      WHERE EXISTS (SELECT 1 FROM ea_assignments a JOIN ea_events e ON e.project_id = a.project_id
        WHERE a.crew_id = c.id AND e.confirmed_seen = 1 AND a.end >= ? AND a.start <= ?)
      AND NOT EXISTS (SELECT 1 FROM users u WHERE u.rentman_crew_id = c.id) AND c.ignored = 0
      ORDER BY c.name`).all(new Date(t - WINDOW_BACK_MS).toISOString(), new Date(t + WINDOW_AHEAD_MS).toISOString());
    const last = sync.last();
    const ignored = db.prepare('SELECT id crewId, name FROM ea_crew WHERE ignored = 1 ORDER BY name').all();
    return { open, done, unmatched, ignored, counts: { overdue: open.filter(e => e.overdue).length, unmatched: unmatched.length }, sync: last };
  }

  app.get('/api/admin/eventabschluss', requireAdmin, (req, res) => {
    res.json(overview());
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
    res.json({ event: d ? d.event : null, crew: d ? d.crew : [], report, history, summary: summaryOf(report), fields: fieldsOf(id, report) });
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

  app.post('/api/admin/eventabschluss/:id/reopen', requireAdmin, (req, res) => {
    const id = String(req.params.id);
    const before = db.prepare('SELECT * FROM ea_reports WHERE project_id = ?').get(id);
    if (!before || before.status === 'offen') return res.status(409).json({ error: 'Die Liste ist schon offen.' });
    db.transaction(() => {
      db.prepare("UPDATE ea_reports SET status = 'offen', reason = NULL WHERE project_id = ?").run(id);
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

  app.get('/api/admin/rentman-crew', requireAdmin, (req, res) => {
    res.json(db.prepare('SELECT c.id, c.name, (SELECT u.id FROM users u WHERE u.rentman_crew_id = c.id) userId FROM ea_crew c ORDER BY c.name').all());
  });

  // Ausblenden: Platzhalter oder Personen ohne App-Konto (z. B. Inhaber) erzeugen keinen Hinweis mehr.
  app.put('/api/admin/rentman-crew/:id/ignored', requireAdmin, (req, res) => {
    const flag = req.body ? req.body.ignored : undefined;
    if (typeof flag !== 'boolean') return res.status(400).json({ error: 'Ungültige Angabe.' });
    const r = db.prepare('UPDATE ea_crew SET ignored = ? WHERE id = ?').run(flag ? 1 : 0, String(req.params.id));
    if (!r.changes) return res.status(404).json({ error: 'Diese Rentman-Person gibt es nicht.' });
    res.json({ ok: true });
  });

  app.put('/api/admin/employees/:id/rentman', requireAdmin, (req, res) => {
    const user = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'employee'").get(req.params.id);
    if (!user) return res.status(404).json({ error: 'Nicht gefunden' });
    if (req.body && req.body.test === true) {
      db.prepare('UPDATE users SET rentman_crew_id = NULL, rentman_manual = 1, ea_test = 1 WHERE id = ?').run(user.id);
      return res.json({ ok: true });
    }
    const raw = req.body ? req.body.crewId : undefined;
    if (raw === null || raw === '') {
      db.prepare('UPDATE users SET rentman_crew_id = NULL, rentman_manual = 1, ea_test = 0 WHERE id = ?').run(user.id);
      return res.json({ ok: true });
    }
    const crewId = typeof raw === 'string' || typeof raw === 'number' ? String(raw) : null;
    if (!crewId || !db.prepare('SELECT 1 FROM ea_crew WHERE id = ?').get(crewId)) return res.status(400).json({ error: 'Diese Rentman-Person gibt es nicht.' });
    const taken = db.prepare('SELECT full_name FROM users WHERE rentman_crew_id = ? AND id != ?').get(crewId, user.id);
    if (taken) return res.status(409).json({ error: `Diese Rentman-Person ist schon ${taken.full_name} zugeordnet.` });
    db.prepare('UPDATE users SET rentman_crew_id = ?, rentman_manual = 1, ea_test = 0 WHERE id = ?').run(crewId, user.id);
    res.json({ ok: true });
  });

  return { sync, overview };
}

module.exports = { mount };

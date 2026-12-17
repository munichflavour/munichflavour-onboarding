// Einsatz absagen: Mitarbeiter fragt mit Grund an (bis 48 Stunden vor Beginn der eigenen Einteilung), ein Admin bestätigt
// oder lehnt ab. Bestätigt trägt die App „nicht verfügbar“ in Rentman ein; austragen und neu einplanen macht das Büro in
// Rentman, der Lauf merkt, sobald die Einteilung dort weg ist (rentman_cleared_at).
const { remarkOf } = require('./writer');
const { syncLooksComplete } = require('./notify');
const F = require('./format');

const H = 3600 * 1000;
const CANCEL_BEFORE_MS = 48 * H;
const REASON_MIN = 10, REASON_MAX = 500, NOTE_MAX = 300;
const OPEN = ['angefragt', 'bestaetigt'];

const officePhone = () => (process.env.BUERO_TELEFON || '').trim() || null;
const nameOf = (db, userId) => {
  const u = db.prepare('SELECT full_name, username FROM users WHERE id = ?').get(userId);
  return u ? u.full_name || u.username : 'Unbekannt';
};

// Eigener Zeitraum in einem kommenden, bestätigten Event (frühester Beginn bis spätestes Ende), sonst null.
function ownSpan(db, crewId, projectId) {
  const ev = db.prepare('SELECT * FROM ea_events WHERE project_id = ? AND confirmed_seen = 1 AND cancelled = 0 AND gone = 0').get(String(projectId));
  if (!ev || !crewId) return null;
  const rows = db.prepare('SELECT start, end FROM ea_assignments WHERE project_id = ? AND crew_id = ?').all(ev.project_id, crewId);
  if (!rows.length) return null;
  return { ev, start: rows.map(r => r.start).sort()[0], end: rows.map(r => r.end).sort().slice(-1)[0] };
}

// Für /api/eventabschluss/mine: Stand der Absagen, Frist je Event und Büronummer.
function mineExtra(db, userId, crewId) {
  const cancel = {};
  for (const c of db.prepare(`SELECT id, project_id, state FROM ei_cancellations WHERE user_id = ? AND state IN ('angefragt','abgelehnt','bestaetigt')
    ORDER BY id`).all(userId)) cancel[c.project_id] = { id: c.id, state: c.state };
  const cancelUntil = {};
  if (crewId) {
    for (const r of db.prepare('SELECT project_id, MIN(start) start FROM ea_assignments WHERE crew_id = ? GROUP BY project_id').all(crewId)) {
      cancelUntil[r.project_id] = new Date(Date.parse(r.start) - CANCEL_BEFORE_MS).toISOString();
    }
  }
  return { cancel, cancelUntil, officePhone: officePhone() };
}

const hiddenProjects = (db, userId) => new Set(db.prepare("SELECT project_id FROM ei_cancellations WHERE user_id = ? AND state = 'bestaetigt'")
  .all(userId).map(r => r.project_id));
const isCancelled = (db, projectId, userId) => !!db.prepare("SELECT 1 FROM ei_cancellations WHERE user_id = ? AND project_id = ? AND state = 'bestaetigt'")
  .get(userId, String(projectId));

// Bestätigte Absagen, deren Einteilung in Rentman weg ist, gelten als erledigt. Nur bei einem Event, das noch da ist, und
// einem Abgleich, der vollständig wirkt: ein lückenhafter Abgleich (Event verschwunden, Crew leer) erledigt nichts.
function markCleared(db, nowMs) {
  const at = new Date(nowMs).toISOString();
  if (!syncLooksComplete(db, at)) return 0;
  let n = 0;
  for (const c of db.prepare("SELECT id, project_id, crew_id FROM ei_cancellations WHERE state = 'bestaetigt' AND rentman_cleared_at IS NULL").all()) {
    const ev = db.prepare('SELECT gone FROM ea_events WHERE project_id = ?').get(c.project_id);
    if (!ev || ev.gone) continue;
    if (db.prepare('SELECT 1 FROM ea_assignments WHERE project_id = ? AND crew_id = ?').get(c.project_id, c.crew_id)) continue;
    n += db.prepare('UPDATE ei_cancellations SET rentman_cleared_at = ? WHERE id = ?').run(at, c.id).changes;
  }
  return n;
}

// Wer hat für dasselbe Projekt „Ich kann“ gesagt (in der App oder in Rentman) und ist nicht eingeteilt?
function suggestions(db, projectId) {
  const rows = db.prepare(`SELECT DISTINCT i.crew_id FROM ei_invitations i
    WHERE i.project_id = ? AND (i.rentman_answer = 'yes' OR EXISTS (SELECT 1 FROM ei_answers a WHERE a.invitation_id = i.id AND a.answer = 'yes'))
      AND NOT EXISTS (SELECT 1 FROM ea_assignments x WHERE x.project_id = i.project_id AND x.crew_id = i.crew_id)`).all(String(projectId));
  return rows.map(r => {
    const u = db.prepare('SELECT full_name FROM users WHERE rentman_crew_id = ? AND left_at IS NULL').get(r.crew_id);
    const c = db.prepare('SELECT name FROM ea_crew WHERE id = ?').get(r.crew_id);
    return (u && u.full_name) || (c && c.name) || null;
  }).filter(Boolean).sort((a, b) => a.localeCompare(b, 'de'));
}

function view(db, c, withAdmin) {
  const ev = db.prepare('SELECT name, number FROM ea_events WHERE project_id = ?').get(c.project_id) || {};
  const out = { id: c.id, projectId: c.project_id, projectName: ev.name || null, projectNumber: ev.number || null, start: c.start, end: c.end,
    state: c.state, createdAt: c.created_at, decidedAt: c.decided_at, adminNote: c.admin_note || null, rentmanCleared: !!c.rentman_cleared_at };
  if (!withAdmin) return out;
  return { ...out, userId: c.user_id, name: nameOf(db, c.user_id), reason: c.reason, decidedBy: c.decided_by || null,
    suggestions: OPEN.includes(c.state) && !c.rentman_cleared_at ? suggestions(db, c.project_id) : [] };
}

// Für Admins: offene und noch nicht in Rentman erledigte, dazu Entschiedene der letzten 30 Tage; zurückgezogene nie.
function adminList(db, nowMs) {
  const since = new Date(nowMs - 30 * 24 * H).toISOString();
  return db.prepare(`SELECT * FROM ei_cancellations WHERE state != 'zurueckgezogen'
    AND (state = 'angefragt' OR (state = 'bestaetigt' AND rentman_cleared_at IS NULL) OR COALESCE(decided_at, created_at) >= ?)
    ORDER BY start`).all(since).map(c => view(db, c, true));
}

// Zähler für die Admin-Startseite: zu entscheiden (dringend unter 72 Stunden vor Beginn), in Rentman auszutragen.
function counts(db, nowMs) {
  const open = db.prepare("SELECT start FROM ei_cancellations WHERE state = 'angefragt'").all();
  return { decide: open.length, decideUrgent: open.filter(c => Date.parse(c.start) - nowMs < 72 * H).length,
    clear: db.prepare("SELECT COUNT(*) n FROM ei_cancellations WHERE state = 'bestaetigt' AND rentman_cleared_at IS NULL").get().n };
}

function mountCancel(app, db, { requireAuth, requireAdmin, pilotOnly, crewOf, now, send, write }) {
  app.post('/api/einsatz/absage', requireAuth, pilotOnly, async (req, res) => {
    const userId = req.session.userId, t = now();
    const body = req.body || {};
    const span = ownSpan(db, crewOf(userId), body.projectId);
    if (!span || Date.parse(span.start) <= t) return res.status(404).json({ error: 'Für dieses Event bist du nicht eingeteilt.' });
    if (Date.parse(span.start) - CANCEL_BEFORE_MS <= t) {
      const tel = officePhone();
      return res.status(409).json({ error: `Kurzfristig? Bitte ruf im Büro an${tel ? `: ${tel}` : ''}.`, officePhone: tel });
    }
    const reason = typeof body.reason === 'string' ? body.reason.trim().replace(/\s+/g, ' ') : '';
    if (reason.length < REASON_MIN || reason.length > REASON_MAX) {
      return res.status(400).json({ error: `Bitte schreib kurz, warum du absagst (${REASON_MIN} bis ${REASON_MAX} Zeichen).` });
    }
    const dup = db.prepare(`SELECT 1 FROM ei_cancellations WHERE user_id = ? AND project_id = ? AND state IN ('angefragt','bestaetigt')`).get(userId, span.ev.project_id);
    if (dup) return res.status(409).json({ error: 'Du hast für dieses Event schon abgesagt.' });
    const id = Number(db.prepare(`INSERT INTO ei_cancellations (project_id, crew_id, user_id, start, end, reason, state, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'angefragt', ?)`).run(span.ev.project_id, crewOf(userId), userId, span.start, span.end, reason, new Date(t).toISOString()).lastInsertRowid);
    await send('admins', 'Absage angefragt', `${nameOf(db, userId)} möchte ${span.ev.name} am ${F.dayLabel(span.start)} absagen.`, '/admin.html#verfuegbarkeiten');
    res.json({ ok: true, absage: view(db, db.prepare('SELECT * FROM ei_cancellations WHERE id = ?').get(id), false) });
  });

  app.delete('/api/einsatz/absage/:id', requireAuth, pilotOnly, (req, res) => {
    const c = db.prepare('SELECT * FROM ei_cancellations WHERE id = ? AND user_id = ?').get(Number(req.params.id) || 0, req.session.userId);
    if (!c) return res.status(404).json({ error: 'Diese Absage gibt es nicht.' });
    if (c.state !== 'angefragt') return res.status(409).json({ error: 'Über diese Absage ist schon entschieden.' });
    db.prepare("UPDATE ei_cancellations SET state = 'zurueckgezogen', decided_at = ? WHERE id = ?").run(new Date(now()).toISOString(), c.id);
    res.json({ ok: true });
  });

  app.get('/api/admin/einsatz/absagen', requireAdmin, (req, res) => res.json({ absagen: adminList(db, now()) }));

  app.post('/api/admin/einsatz/absage/:id', requireAdmin, async (req, res) => {
    const body = req.body || {};
    if (!['bestaetigt', 'abgelehnt'].includes(body.decision)) return res.status(400).json({ error: 'Bitte bestätigen oder ablehnen.' });
    const note = typeof body.note === 'string' ? body.note.trim().replace(/\s+/g, ' ') : '';
    if (note.length > NOTE_MAX) return res.status(400).json({ error: 'Die Notiz ist zu lang.' });
    const c = db.prepare('SELECT * FROM ei_cancellations WHERE id = ?').get(Number(req.params.id) || 0);
    if (!c) return res.status(404).json({ error: 'Diese Absage gibt es nicht.' });
    if (c.state !== 'angefragt') return res.status(409).json({ error: 'Über diese Absage ist schon entschieden oder sie wurde zurückgezogen.' });
    const t = now(), at = new Date(t).toISOString();
    const ev = db.prepare('SELECT name FROM ea_events WHERE project_id = ?').get(c.project_id) || { name: 'Event' };
    let availId = null;
    db.transaction(() => {
      if (body.decision === 'bestaetigt') {
        availId = Number(db.prepare(`INSERT INTO ei_avail (crew_id, start, end, status, remark, state, updated_at) VALUES (?, ?, ?, 'N', ?, 'pending', ?)`)
          .run(c.crew_id, c.start, c.end, remarkOf('Einsatz abgesagt'), at).lastInsertRowid);
      }
      db.prepare('UPDATE ei_cancellations SET state = ?, decided_by = ?, decided_at = ?, admin_note = ?, avail_id = ? WHERE id = ?')
        .run(body.decision, nameOf(db, req.session.userId), at, note || null, availId, c.id);
    })();
    const day = F.dayLabel(c.start);
    if (body.decision === 'bestaetigt') {
      await write([availId]);
      await send({ user: c.user_id }, 'Absage bestätigt', `${ev.name} am ${day}: Du bist ausgetragen.`, '/employee.html');
    } else {
      await send({ user: c.user_id }, 'Absage abgelehnt', `${ev.name} am ${day}: ${note || 'Du bleibst eingeteilt.'}`, '/employee.html');
    }
    res.json({ ok: true, absage: view(db, db.prepare('SELECT * FROM ei_cancellations WHERE id = ?').get(c.id), true) });
  });
}

module.exports = { mountCancel, adminList, counts, mineExtra, hiddenProjects, isCancelled, markCleared, CANCEL_BEFORE_MS };

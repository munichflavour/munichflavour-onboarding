// Datenzugriff der Stundenerfassung. Die Uhr (nowMs) kommt immer von außen.
const { berlin } = require('../eventabschluss/logic');
const R = require('./rules');

const DAY_MS = 86400000;
const OPEN_DAYS = 31;
const OVERDUE_DAYS = 7;

function createStore(db) {
  const setting = key => { const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key); return r ? r.value : null; };
  const enabled = () => setting('stunden_aktiv') === '1';
  const testUsers = () => {
    try { const l = JSON.parse(setting('stunden_test_users') || '[]'); return Array.isArray(l) ? l.map(Number) : []; } catch { return []; }
  };
  // Rolle Mitarbeiter, nicht ausgeschieden, und Schalter an oder Testkonto.
  const visibleTo = userId => {
    const u = db.prepare('SELECT role, left_at FROM users WHERE id = ?').get(userId);
    if (!u || u.role !== 'employee' || u.left_at) return false;
    return enabled() || testUsers().includes(Number(userId));
  };
  const probeNow = () => (enabled() ? 0 : 1);
  const monthLocked = month => !!db.prepare('SELECT 1 FROM st_months WHERE month = ? AND probe = ?').get(month, probeNow());

  const crewOf = userId => { const u = db.prepare('SELECT rentman_crew_id c FROM users WHERE id = ?').get(userId); return u && u.c ? String(u.c) : null; };
  const hasAssignment = (userId, projectId) => {
    const crew = crewOf(userId);
    return !!crew && !!db.prepare(`SELECT 1 FROM ea_assignments a JOIN ea_events e ON e.project_id = a.project_id
      WHERE a.crew_id = ? AND a.project_id = ? AND e.confirmed_seen = 1 AND e.cancelled = 0 AND e.gone = 0`).get(crew, String(projectId));
  };

  const minutesOf = e => Math.round((Date.parse(e.end_at) - Date.parse(e.start_at)) / 60000) - e.pause_min;
  const entriesOf = (userId, month) => db.prepare(`SELECT s.*, e.name event_name FROM st_entries s LEFT JOIN ea_events e ON e.project_id = s.project_id
    WHERE s.user_id = ? AND s.day >= ? AND s.day <= ? ORDER BY s.start_at, s.id`).all(userId, month + '-01', R.monthEnd(month));
  const entryOf = (userId, id) => db.prepare('SELECT * FROM st_entries WHERE id = ? AND user_id = ?').get(id, userId) || null;

  function insertEntry(userId, t, { day, pauseMin, kind, projectId, label }, by, nowMs) {
    const at = new Date(nowMs).toISOString();
    return Number(db.prepare(`INSERT INTO st_entries (user_id, day, start_at, end_at, pause_min, kind, project_id, label, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(userId, day, t.startAt, t.endAt, pauseMin, kind, projectId, label, by, at, at).lastInsertRowid);
  }
  function updateEntry(id, t, { day, pauseMin, kind, projectId, label }, nowMs) {
    db.prepare(`UPDATE st_entries SET day = ?, start_at = ?, end_at = ?, pause_min = ?, kind = ?, project_id = ?, label = ?, updated_at = ? WHERE id = ?`)
      .run(day, t.startAt, t.endAt, pauseMin, kind, projectId, label, new Date(nowMs).toISOString(), id);
  }
  const deleteEntry = id => db.prepare('DELETE FROM st_entries WHERE id = ?').run(id);
  const dismiss = (userId, projectId, day) => db.prepare('INSERT OR IGNORE INTO st_dismissed (user_id, project_id, day) VALUES (?, ?, ?)').run(userId, String(projectId), day);
  const log = (userId, entryId, month, action, note, byName, nowMs) =>
    db.prepare('INSERT INTO st_log (user_id, entry_id, month, action, note, by_name, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(userId, entryId, month, action, note, byName, new Date(nowMs).toISOString());

  // Vergangene Einteilungen der letzten 31 Tage ohne Eintrag und ohne Ausblenden, je Projekt und Berliner Tag des Beginns.
  function openFor(userId, nowMs) {
    const crew = crewOf(userId);
    if (!crew) return [];
    const rows = db.prepare(`SELECT a.project_id, a.start, a.end, e.name FROM ea_assignments a JOIN ea_events e ON e.project_id = a.project_id
      WHERE a.crew_id = ? AND e.confirmed_seen = 1 AND e.cancelled = 0 AND e.gone = 0 ORDER BY a.start`).all(crew);
    const groups = new Map();
    for (const r of rows) {
      const s = Date.parse(r.start), e = Date.parse(r.end);
      if (!(e < nowMs) || s < nowMs - OPEN_DAYS * DAY_MS) continue;
      const day = berlin(s).day;
      const key = r.project_id + '|' + day;
      const g = groups.get(key);
      if (!g) groups.set(key, { projectId: r.project_id, day, name: r.name, s, e });
      else { g.s = Math.min(g.s, s); g.e = Math.max(g.e, e); }
    }
    const done = db.prepare("SELECT 1 FROM st_entries WHERE user_id = ? AND kind = 'event' AND project_id = ? AND day = ?");
    const hidden = db.prepare('SELECT 1 FROM st_dismissed WHERE user_id = ? AND project_id = ? AND day = ?');
    return [...groups.values()]
      .filter(g => !done.get(userId, g.projectId, g.day) && !hidden.get(userId, g.projectId, g.day))
      .sort((a, b) => a.s - b.s)
      .map(g => ({ projectId: g.projectId, day: g.day, name: g.name, start: berlin(g.s).hm, end: berlin(g.e).hm, overdue: nowMs >= g.e + OVERDUE_DAYS * DAY_MS }));
  }

  const balanceMin = userId => {
    const r = db.prepare('SELECT hours FROM overtime_balances WHERE user_id = ?').get(userId);
    return r ? Math.round(r.hours * 60) : null;
  };
  const nameOf = userId => (db.prepare('SELECT full_name n FROM users WHERE id = ?').get(userId) || {}).n || '';

  return { setting, enabled, testUsers, visibleTo, probeNow, monthLocked, crewOf, hasAssignment, minutesOf, entriesOf, entryOf,
    insertEntry, updateEntry, deleteEntry, dismiss, log, openFor, balanceMin, nameOf };
}

module.exports = { createStore };

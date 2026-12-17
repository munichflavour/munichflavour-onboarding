// Anfragen aus Rentman übernehmen: Verfügbarkeit („availability“) und Planungsentwurf („draft_planning“, bei „Ja“ plant
// Rentman unsichtbar ein; die App trägt wie bei der Verfügbarkeit nur verfügbar oder nicht verfügbar ein). Fehlt eine Einladung in zwei gelesenen Listen
// am Stück (zurückgezogen, gelöscht), gilt sie als verschwunden; noch nicht begonnene eigene Einträge in Rentman werden
// dann gelöscht (ei_avail.state = delete), außer die Antwortfrist ist vorbei (Rentman lässt abgelaufene vielleicht weg).
// Eine leere Liste zählt nicht als Fehlen. Taucht die Einladung wieder auf, werden die eigenen Einträge neu geschrieben.
// Ein fehlgeschlagenes Lesen ruft diese Funktion gar nicht erst auf.
const { idOf } = require('./rentman');

// Reservierung und „Fest planen“ liest die App nicht.
const ARTEN = new Set(['availability', 'draft_planning']);
const KEEP_MS = 7 * 86400000;   // kürzlich abgelaufene bleiben eine Woche für die Admin-Übersicht
const isoOf = v => { const t = Date.parse(v || ''); return Number.isNaN(t) ? null : new Date(t).toISOString(); };
const txt = v => String(v === null || v === undefined ? '' : v).trim();

// lookup: { fn(id) -> { projectId, name } | null, project(id) -> { name, number } | null } (async). Fehler dort lassen
// die Felder leer; der nächste Lauf versucht es erneut. Liefert die ids neu gesehener Einladungen.
async function applyInvitations(db, rows, nowMs, lookup) {
  const at = new Date(nowMs).toISOString();
  const cutoff = new Date(nowMs - KEEP_MS).toISOString();
  const get = db.prepare('SELECT * FROM ei_invitations WHERE id = ?');
  const fresh = [];
  const seen = new Set();
  const list = [];
  for (const r of rows || []) {
    if (!ARTEN.has(r.type)) continue;
    const id = txt(r.id), crew = idOf(r.crewmember), start = isoOf(r.start), end = isoOf(r.end);
    if (!id || !crew || !start || !end || end < cutoff) continue;
    seen.add(id);
    list.push({ r, id, crew, start, end });
  }
  // Funktion und Projekt nur nachschlagen, wenn noch unbekannt (jede Funktion und jedes Projekt einmal je Lauf).
  const fnCache = new Map(), projCache = new Map();
  const once = (cache, key, fn) => {
    if (!cache.has(key)) cache.set(key, Promise.resolve().then(() => fn(key)).catch(() => undefined));
    return cache.get(key);
  };
  const rowsOut = [];
  for (const x of list) {
    const old = get.get(x.id);
    const fnId = idOf(x.r.function);
    let fnName = old && old.function_id === fnId ? old.function_name : null;
    let projectId = old && old.function_id === fnId ? old.project_id : null;
    let projectName = old && old.function_id === fnId ? old.project_name : null;
    let projectNumber = old && old.function_id === fnId ? old.project_number : null;
    if (fnId && (!projectId || !projectName)) {
      const f = await once(fnCache, fnId, lookup.fn);
      if (f) { fnName = f.name || null; projectId = f.projectId || null; }
      if (projectId) {
        const p = await once(projCache, projectId, lookup.project);
        if (p) { projectName = p.name || null; projectNumber = p.number || null; }
      }
    }
    rowsOut.push({ ...x, old, fnId, fnName, projectId, projectName, projectNumber });
  }
  const up = db.prepare(`INSERT INTO ei_invitations (id, crew_id, start, end, expiration, remark, function_id, function_name, project_id,
      project_name, project_number, rentman_answer, rentman_answered_at, first_seen, last_seen, gone)
    VALUES (@id, @crew, @start, @end, @expiration, @remark, @fnId, @fnName, @projectId, @projectName, @projectNumber, @answer, @answeredAt, @at, @at, 0)
    ON CONFLICT(id) DO UPDATE SET crew_id = excluded.crew_id, start = excluded.start, end = excluded.end, expiration = excluded.expiration,
      remark = excluded.remark, function_id = excluded.function_id, function_name = excluded.function_name, project_id = excluded.project_id,
      project_name = excluded.project_name, project_number = excluded.project_number, rentman_answer = excluded.rentman_answer,
      rentman_answered_at = excluded.rentman_answered_at, last_seen = excluded.last_seen, gone = 0, missing = 0`);
  // Wieder aufgetaucht: gelöschte oder zum Löschen vorgemerkte eigene Einträge neu schreiben.
  const revive = db.prepare(`UPDATE ei_avail SET state = 'pending', tries = 0, updated_at = ?,
      rentman_id = CASE WHEN state = 'deleted' THEN NULL ELSE rentman_id END
    WHERE state IN ('delete','deleted') AND id IN (SELECT avail_id FROM ei_answers WHERE invitation_id = ? AND avail_id IS NOT NULL)`);
  db.transaction(() => {
    for (const x of rowsOut) {
      const answered = !!x.r.responded_timestamp;
      up.run({ id: x.id, crew: x.crew, start: x.start, end: x.end, expiration: isoOf(x.r.expiration_date), remark: txt(x.r.remark) || null,
        fnId: x.fnId, fnName: x.fnName, projectId: x.projectId, projectName: x.projectName, projectNumber: x.projectNumber,
        answer: answered ? (x.r.accepted ? 'yes' : 'no') : null, answeredAt: answered ? isoOf(x.r.responded_timestamp) : null, at });
      if (!x.old) fresh.push(x.id);
      else if (x.old.gone) revive.run(at, x.id);
    }
    // Verschwunden: nicht mehr in Rentman. Eigene Einträge, deren Tag noch nicht begonnen hat, kommen weg.
    // Eine leere Liste ist eher ein Lesefehler als „alles zurückgezogen“: dann zählt nichts als fehlend.
    if (!seen.size) return;
    const missing = db.prepare('SELECT id, missing, expiration FROM ei_invitations WHERE gone = 0 AND end >= ?').all(cutoff).filter(r => !seen.has(r.id));
    const countMiss = db.prepare('UPDATE ei_invitations SET missing = missing + 1 WHERE id = ?');
    const markGone = db.prepare('UPDATE ei_invitations SET gone = 1, last_seen = ? WHERE id = ?');
    const toDelete = db.prepare(`UPDATE ei_avail SET state = 'delete', updated_at = ? WHERE state != 'deleted' AND id IN
      (SELECT avail_id FROM ei_answers WHERE invitation_id = ? AND start > ? AND avail_id IS NOT NULL)`);
    for (const r of missing) {
      if (r.missing + 1 < 2) { countMiss.run(r.id); continue; }
      markGone.run(at, r.id);
      if (!r.expiration || r.expiration > at) toDelete.run(at, r.id, at);
    }
  })();
  return fresh;
}

module.exports = { applyInvitations, ARTEN };

// Pushes zur Einteilung: vergleicht je Testperson und Projekt die Einteilung (ea_assignments aus dem Abgleich) mit dem
// zuletzt gemeldeten Stand (ei_notified). Arbeitet nur auf der Datenbank: ein fehlgeschlagener Abgleich ändert nichts.
const { getMeta, setMeta, delMeta } = require('./schema');
const { pilotUsers } = require('./pilot');
const F = require('./format');

const URL = '/employee.html';
// Wirkt der letzte Abgleich vollständig? Hat kein einziges kommendes Event irgendeine Crew, war er eher lückenhaft
// (Rentman lieferte leer): dann wird nichts als ausgetragen gewertet.
const syncLooksComplete = (db, nowIso) => !!db.prepare(`SELECT 1 FROM ea_assignments a JOIN ea_events e ON e.project_id = a.project_id
  WHERE e.gone = 0 AND e.confirmed_seen = 1 AND e.cancelled = 0 AND a.end > ? LIMIT 1`).get(nowIso);
const fingerprint = rows => rows.map(r => `${r.start}|${r.end}`).sort().join(',');

function describe(ev, rows) {
  const first = rows.reduce((m, r) => (!m || r.start < m.start ? r : m), null);
  const last = rows.reduce((m, r) => (!m || r.end > m.end ? r : m), null);
  return [ev.name, F.dayLabel(first.start), first.function_name, `${F.hm(first.start)} bis ${F.hm(last.end)} Uhr`].filter(Boolean).join(', ');
}

async function notifyAssignments(db, nowMs, send) {
  const pilots = pilotUsers(db).filter(u => u.crewId);
  const ids = new Set(pilots.map(u => String(u.id)));
  // Nicht mehr freigeschaltet: Stand vergessen, beim Wiedereinschalten ist die erste Sicht wieder still.
  for (const { key } of db.prepare("SELECT key FROM ei_meta WHERE key LIKE 'seed:%'").all()) {
    const userId = key.slice(5);
    if (ids.has(userId)) continue;
    delMeta(db, key);
    db.prepare('DELETE FROM ei_notified WHERE user_id = ?').run(Number(userId));
  }
  const nowIso = new Date(nowMs).toISOString();
  const upsert = db.prepare(`INSERT INTO ei_notified (user_id, project_id, fp, first_start) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, project_id) DO UPDATE SET fp = excluded.fp, first_start = excluded.first_start`);
  const drop = db.prepare('DELETE FROM ei_notified WHERE user_id = ? AND project_id = ?');
  let sent = 0;
  const complete = syncLooksComplete(db, nowIso);
  for (const u of pilots) {
    // Nur kommende Einteilungen in bestätigten, nicht abgesagten, noch vorhandenen Events.
    const rows = db.prepare(`SELECT a.project_id, a.start, a.end, a.function_name, e.name FROM ea_assignments a
      JOIN ea_events e ON e.project_id = a.project_id
      WHERE a.crew_id = ? AND e.confirmed_seen = 1 AND e.cancelled = 0 AND e.gone = 0`).all(u.crewId);
    const byProject = new Map();
    for (const r of rows) {
      if (!byProject.has(r.project_id)) byProject.set(r.project_id, []);
      byProject.get(r.project_id).push(r);
    }
    for (const [id, list] of byProject) if (list.every(r => r.start <= nowIso)) byProject.delete(id);
    const known = new Map(db.prepare('SELECT * FROM ei_notified WHERE user_id = ?').all(u.id).map(r => [r.project_id, r]));
    const seedKey = `seed:${u.id}`;
    if (!getMeta(db, seedKey)) {
      db.transaction(() => {
        for (const [id, list] of byProject) upsert.run(u.id, id, fingerprint(list), list.map(r => r.start).sort()[0]);
        setMeta(db, seedKey, nowIso);
      })();
      continue;
    }
    for (const [id, list] of byProject) {
      const fp = fingerprint(list), old = known.get(id);
      if (old && old.fp === fp) continue;
      upsert.run(u.id, id, fp, list.map(r => r.start).sort()[0]);
      await send({ user: u.id }, old ? 'Zeit geändert' : 'Du bist eingeteilt', describe({ name: list[0].name }, list), URL);
      sent++;
    }
    for (const [id, old] of known) {
      if (byProject.has(id)) continue;
      if (old.first_start <= nowIso) { drop.run(u.id, id); continue; }
      // Event verschwunden oder abgesagt, oder der Abgleich wirkt lückenhaft: Stand behalten (kommt es zurück, gibt es
      // keinen Push), aber nichts melden.
      const ev = db.prepare('SELECT name, confirmed_seen, cancelled, gone FROM ea_events WHERE project_id = ?').get(id);
      if (!complete || !ev || !ev.confirmed_seen || ev.cancelled || ev.gone) continue;
      drop.run(u.id, id);
      // Nur ein echtes Austragen meldet sich: keine bestätigte Absage der Person.
      const cancelled = db.prepare("SELECT 1 FROM ei_cancellations WHERE user_id = ? AND project_id = ? AND state = 'bestaetigt'").get(u.id, id);
      if (cancelled) continue;
      await send({ user: u.id }, 'Du bist nicht mehr eingeteilt', `${ev.name}, ${F.dayLabel(old.first_start)}`, URL);
      sent++;
    }
  }
  return sent;
}

module.exports = { notifyAssignments, syncLooksComplete };

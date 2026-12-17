// Abgleich der Crew-Planung: schreibt Personen, bestätigte Events und Einteilungen aus Rentman in die eigenen
// Tabellen. Abgeschickte Listen (ea_reports) fasst der Abgleich nie an.
const { getMeta, setMeta } = require('./schema');
const { fetchCrewData, fetchMaterial: fetchMaterialDefault, fetchContact: fetchContactDefault, MATERIAL_V } = require('./rentmanCrew');

const CONFIRMED = /best[aä]tigt|confirmed/i;
const CANCELLED = /abgesagt|storniert|cancel/i;
const INTERVAL_MS = 15 * 60 * 1000;
const DAY_MS = 86400000;
// Zeitraum, den der Abgleich betrachtet. Ältere Events bleiben so stehen, wie sie sind. Einteilungen 90 Tage voraus
// (Einsätze in der App), Kunde, Ort und Material nur für die nächsten 14 Tage (weniger Abfragen bei Rentman).
const BACK_DAYS = 60, ASSIGN_AHEAD_DAYS = 90, DETAIL_AHEAD_DAYS = 14;

const BERLIN_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });
const berlinDay = ms => BERLIN_DAY.format(new Date(ms));
const norm = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

function applySync(db, data, nowMs) {
  const at = new Date(nowMs).toISOString();
  db.transaction(() => {
    if (!getMeta(db, 'ab')) setMeta(db, 'ab', berlinDay(nowMs));
    const upCrew = db.prepare('INSERT INTO ea_crew (id, name, email) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, email = excluded.email');
    for (const c of data.crew) upCrew.run(c.id, c.name, c.email);

    const from = new Date(nowMs - BACK_DAYS * DAY_MS).toISOString(), to = new Date(nowMs + ASSIGN_AHEAD_DAYS * DAY_MS).toISOString();
    const byProject = new Map();
    for (const a of data.assignments) {
      if (a.end < from || a.start > to) continue;
      if (!byProject.has(a.projectId)) byProject.set(a.projectId, []);
      byProject.get(a.projectId).push(a);
    }
    const seen = new Set();
    const getEvent = db.prepare('SELECT confirmed_seen, last_end FROM ea_events WHERE project_id = ?');
    const delAssign = db.prepare('DELETE FROM ea_assignments WHERE project_id = ?');
    const insAssign = db.prepare('INSERT OR IGNORE INTO ea_assignments (project_id, crew_id, start, end, function_name, crew_remark) VALUES (?, ?, ?, ?, ?, ?)');
    // Kunde oder Ort in Rentman entfernt: Name und Anschrift fallen gleich weg. Ein neuer Verweis wird in refreshContacts gelesen.
    const upEvent = db.prepare(`INSERT INTO ea_events (project_id, number, name, status_name, confirmed_seen, cancelled, gone, first_start, last_start, last_end, synced_at, customer_id, location_id)
      VALUES (@id, @number, @name, @status, 1, @cancelled, 0, @first, @lastStart, @lastEnd, @at, @customer, @location)
      ON CONFLICT(project_id) DO UPDATE SET number = excluded.number, name = excluded.name, status_name = excluded.status_name,
        customer_id = excluded.customer_id, location_id = excluded.location_id,
        customer_name = CASE WHEN excluded.customer_id IS NULL THEN NULL ELSE ea_events.customer_name END,
        customer_seen = CASE WHEN excluded.customer_id IS NULL THEN NULL ELSE ea_events.customer_seen END,
        location_name = CASE WHEN excluded.location_id IS NULL THEN NULL ELSE ea_events.location_name END,
        location_address = CASE WHEN excluded.location_id IS NULL THEN NULL ELSE ea_events.location_address END,
        location_seen = CASE WHEN excluded.location_id IS NULL THEN NULL ELSE ea_events.location_seen END,
        confirmed_seen = 1, cancelled = excluded.cancelled, gone = 0,
        first_start = COALESCE(excluded.first_start, ea_events.first_start), last_start = COALESCE(excluded.last_start, ea_events.last_start),
        last_end = COALESCE(excluded.last_end, ea_events.last_end), synced_at = excluded.synced_at`);
    for (const p of data.projects) {
      const known = getEvent.get(p.id);
      const confirmed = CONFIRMED.test(p.statusName || '');
      if (!confirmed && !known) continue;
      seen.add(p.id);
      const rows = byProject.get(p.id) || [];
      if (known && !rows.length && known.last_end && known.last_end < from) continue;
      delAssign.run(p.id);
      for (const a of rows) insAssign.run(p.id, a.crewId, a.start, a.end, a.functionName || null, a.remark || null);
      if (!rows.length && !known) continue;
      const latest = rows.reduce((m, a) => (!m || a.end > m.end ? a : m), null);
      upEvent.run({ id: p.id, number: p.number, name: p.name, status: p.statusName, cancelled: CANCELLED.test(p.statusName || '') ? 1 : 0,
        first: rows.length ? rows.map(a => a.start).sort()[0] : null, lastStart: latest ? latest.start : null, lastEnd: latest ? latest.end : null, at,
        customer: p.customerId || null, location: p.locationId || null });
    }
    // Events im Zeitraum, die Rentman nicht mehr kennt: als verschwunden markieren, Einteilungen weg.
    for (const { project_id: id } of db.prepare('SELECT project_id FROM ea_events WHERE gone = 0 AND (last_end IS NULL OR last_end >= ?)').all(from)) {
      if (seen.has(id)) continue;
      db.prepare('UPDATE ea_events SET gone = 1, synced_at = ? WHERE project_id = ?').run(at, id);
      delAssign.run(id);
    }
    autoMatch(db);
  })();
}

// Konten ohne Rentman-Person bekommen die mit genau gleichem Namen, wenn das auf beiden Seiten eindeutig ist.
// Hat der Admin von Hand zugeordnet (auch „Keine“), bleibt es dabei.
// Ausgeschiedene (users.left_at, Personalakte) zählen nicht.
function autoMatch(db) {
  const users = db.prepare("SELECT id, full_name FROM users WHERE role IN ('employee','admin') AND left_at IS NULL").all();
  const taken = new Set(db.prepare('SELECT rentman_crew_id c FROM users WHERE rentman_crew_id IS NOT NULL AND left_at IS NULL').all().map(r => r.c));
  const crew = db.prepare('SELECT id, name FROM ea_crew').all();
  const count = (list, key) => list.reduce((m, x) => m.set(key(x), (m.get(key(x)) || 0) + 1), new Map());
  const userNames = count(users, u => norm(u.full_name));
  const crewNames = count(crew, c => norm(c.name));
  const set = db.prepare('UPDATE users SET rentman_crew_id = ? WHERE id = ? AND rentman_crew_id IS NULL');
  let n = 0;
  for (const u of db.prepare("SELECT id, full_name FROM users WHERE role IN ('employee','admin') AND rentman_crew_id IS NULL AND rentman_manual = 0 AND left_at IS NULL").all()) {
    const key = norm(u.full_name);
    if (!key || userNames.get(key) !== 1 || crewNames.get(key) !== 1) continue;
    const c = crew.find(x => norm(x.name) === key);
    if (taken.has(c.id)) continue;
    n += set.run(c.id, u.id).changes;
    taken.add(c.id);
  }
  return n;
}

// Material (gebuchte Getränkegruppen) anstehender Events ohne abgeschickte Liste lesen. Ab 24 Stunden vor Beginn
// bei jedem Lauf, sonst höchstens alle 2 Stunden, ab Beginn am letzten Tag nicht mehr. Ein Fehler bei einem Event lässt dessen alten Stand stehen.
const MATERIAL_MAX = 20, MATERIAL_AGE_MS = 2 * 3600 * 1000;
const materialV = text => { try { return (JSON.parse(text) || {}).v || 0; } catch { return 0; } };
async function refreshMaterial(db, fetchMaterial, nowMs, log) {
  const list = db.prepare(`SELECT project_id, first_start, last_start, material_at, material FROM ea_events e
    WHERE confirmed_seen = 1 AND cancelled = 0 AND gone = 0 AND last_end >= ? AND first_start <= ?
      AND NOT EXISTS (SELECT 1 FROM ea_reports r WHERE r.project_id = e.project_id AND r.status IN ('eingegangen', 'ohne'))
    ORDER BY first_start LIMIT ?`).all(new Date(nowMs - 2 * DAY_MS).toISOString(), new Date(nowMs + DETAIL_AHEAD_DAYS * DAY_MS).toISOString(), MATERIAL_MAX);
  const save = db.prepare('UPDATE ea_events SET material = ?, material_at = ? WHERE project_id = ?');
  for (const ev of list) {
    // Ist die Liste schon ausfüllbar (Beginn am letzten Tag), bleibt das gelesene Material stehen.
    // Ausnahme: Material einer älteren Fassung (ohne Pauschal-Erkennung) wird einmal neu gelesen.
    if (ev.material_at && ev.last_start && Date.parse(ev.last_start) <= nowMs && materialV(ev.material) >= MATERIAL_V) continue;
    const near = Date.parse(ev.first_start) <= nowMs + DAY_MS;
    if (!near && ev.material_at && nowMs - Date.parse(ev.material_at) < MATERIAL_AGE_MS) continue;
    try {
      const m = await fetchMaterial(ev.project_id);
      save.run(JSON.stringify(m), new Date(nowMs).toISOString(), ev.project_id);
    } catch (err) {
      log('Eventabschluss: Material nicht lesbar, Projekt', ev.project_id, 'Status', err.status || 'unbekannt');
    }
  }
}

// Kunde und Ort anstehender Events (für „Nächste 7 Tage“ und „Deine Events“). Gelesen wird in jedem Lauf (alle 15 Minuten),
// jeder Kontakt höchstens einmal je Lauf. Ein Fehler lässt den alten Stand stehen, der nächste Lauf versucht es wieder.
const CONTACT_MAX = 30;
async function refreshContacts(db, fetchContact, nowMs, log) {
  const list = db.prepare(`SELECT project_id, customer_id, location_id, customer_seen, location_seen, contacts_at FROM ea_events
    WHERE confirmed_seen = 1 AND cancelled = 0 AND gone = 0 AND last_end >= ? AND first_start <= ?
      AND (customer_id IS NOT NULL OR location_id IS NOT NULL)
    ORDER BY first_start LIMIT ?`).all(new Date(nowMs).toISOString(), new Date(nowMs + DETAIL_AHEAD_DAYS * DAY_MS).toISOString(), CONTACT_MAX);
  const cache = new Map();
  const read = id => {
    if (!cache.has(id)) cache.set(id, fetchContact(id).then(c => ({ ok: true, c }), err => {
      log('Eventabschluss: Kontakt nicht lesbar, Status', err.status || 'unbekannt');
      return { ok: false };
    }));
    return cache.get(id);
  };
  const saveCustomer = db.prepare('UPDATE ea_events SET customer_name = ?, customer_seen = ? WHERE project_id = ?');
  const saveLocation = db.prepare('UPDATE ea_events SET location_name = ?, location_address = ?, location_seen = ? WHERE project_id = ?');
  const done = db.prepare('UPDATE ea_events SET contacts_at = ? WHERE project_id = ?');
  for (const ev of list) {
    let ok = true;
    if (ev.customer_id) {
      const r = await read(ev.customer_id);
      if (r.ok) saveCustomer.run(r.c ? r.c.name : null, ev.customer_id, ev.project_id); else ok = false;
    }
    if (ev.location_id) {
      const r = await read(ev.location_id);
      if (r.ok) saveLocation.run(r.c ? r.c.name : null, r.c ? r.c.address : null, ev.location_id, ev.project_id); else ok = false;
    }
    if (ok) done.run(new Date(nowMs).toISOString(), ev.project_id);
  }
}

function createSync(db, { fetch = fetchCrewData, fetchMaterial = fetchMaterialDefault, fetchContact = fetchContactDefault, now = Date.now, log = console.error } = {}) {
  let running = null;
  let last = { ok: null, at: null };
  async function run() {
    if (running) return running;
    running = (async () => {
      try {
        const data = await fetch();
        applySync(db, data, now());
        await refreshMaterial(db, fetchMaterial, now(), log);
        await refreshContacts(db, fetchContact, now(), log);
        last = { ok: true, at: new Date(now()).toISOString() };
      } catch (err) {
        log('Eventabschluss: Rentman-Abgleich fehlgeschlagen, Status', err.status || 'unbekannt');
        last = { ok: false, at: new Date(now()).toISOString(), error: err.status ? `Rentman antwortet mit Fehler ${err.status}` : 'Rentman nicht erreichbar' };
      }
      return last;
    })().finally(() => { running = null; });
    return running;
  }
  return {
    run,
    last: () => last,
    start() { run(); setInterval(run, INTERVAL_MS).unref(); },
  };
}

module.exports = { applySync, autoMatch, createSync, berlinDay };

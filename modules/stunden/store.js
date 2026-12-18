// Datenzugriff der Stundenerfassung. Die Uhr kommt von außen (nowMs oder opts.now für Monat und Freigabe).
const { berlin, addDays, hoursOf } = require('../eventabschluss/logic');
const R = require('./rules');

const DAY_MS = 86400000;
const OPEN_DAYS = 31;
const OVERDUE_DAYS = 7;
const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const monthName = month => `${MONTH_NAMES[+month.slice(5, 7) - 1]} ${month.slice(0, 4)}`;
const nextMonth = month => {
  const y = +month.slice(0, 4), m = +month.slice(5, 7);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
const prevMonth = month => {
  const y = +month.slice(0, 4), m = +month.slice(5, 7);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

// Freigabe nicht möglich (Antwort 409).
class Conflict extends Error {}

const STALE = 'Die Stunden haben sich inzwischen geändert. Bitte die Seite neu laden.';
const OVERLAP = 'Überschneidet sich mit einem anderen Eintrag.';
const LOG_VERB = { angelegt: 'Eintrag angelegt', geaendert: 'Eintrag geändert', geloescht: 'Eintrag gelöscht' };

// opts.now(): Uhr in ms (Tests: app.locals.stundenNow).
function createStore(db, opts = {}) {
  const clock = () => (opts.now ? opts.now() : Date.now());
  const setting = key => { const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key); return r ? r.value : null; };
  const enabled = () => setting('stunden_aktiv') === '1';
  // Abrechnung nur für Admins: die App rechnet echt, Mitarbeiter sehen nichts (Einstellung stunden_abrechnung).
  const abrechnung = () => setting('stunden_abrechnung') === '1';
  // Echt statt Probe: Schalter an oder Abrechnung. Alles für Mitarbeiter (visibleTo, Erinnerungen) hängt nur am Schalter.
  const live = () => enabled() || abrechnung();
  const testUsers = () => {
    try { const l = JSON.parse(setting('stunden_test_users') || '[]'); return Array.isArray(l) ? l.map(Number) : []; } catch { return []; }
  };
  // Rolle Mitarbeiter, nicht ausgeschieden, und Schalter an oder Testkonto (Testkonten nur in der Probe, nicht bei Abrechnung).
  const visibleTo = userId => {
    const u = db.prepare('SELECT role, left_at FROM users WHERE id = ?').get(userId);
    if (!u || u.role !== 'employee' || u.left_at) return false;
    return enabled() || (!abrechnung() && testUsers().includes(Number(userId)));
  };
  const probeNow = () => (live() ? 0 : 1);
  // Gesperrt durch eine echte Freigabe (immer, auch nach dem Ausschalten) oder bei Schalter aus durch eine Probe-Freigabe.
  const monthLocked = month => !!db.prepare('SELECT 1 FROM st_months WHERE month = ? AND (probe = 0 OR probe = ?)').get(month, probeNow());
  // Tag des Einschaltens (JJJJ-MM-TT) oder null.
  const liveSince = () => (db.prepare("SELECT value FROM st_meta WHERE key = 'live_since'").get() || {}).value || null;
  // Boden für Einteilungen: bei Schalter an der Tag des Einschaltens, außer für Testkonten (die haben schon in der Probe
  // eingetragen). null heißt ohne Boden (Probe, Testkonto oder noch nie eingeschaltet).
  const floorOf = userId => (!live() || testUsers().includes(Number(userId)) ? null : liveSince());
  // „Noch eintragen“ und „fehlt“ zählen ab dem Ersten des Startmonats (der Startmonat wird ganz in der App erfasst).
  const monthFloorOf = userId => { const f = floorOf(userId); return f ? R.monthOf(f) + '-01' : null; };
  // Für Mitarbeiter gilt der Tag, an dem der Schalter zum ersten Mal anging (staff_since). Lief davor die Abrechnung,
  // bleiben die Monate davor Sache der Verwaltung: nichts nachfordern, keine Erinnerung, keine Änderung durch Mitarbeiter.
  const staffSince = () => (db.prepare("SELECT value FROM st_meta WHERE key = 'staff_since'").get() || {}).value || liveSince();
  const staffFloorOf = userId => (floorOf(userId) ? staffSince() : null);
  const staffMonthFloorOf = userId => { const f = staffFloorOf(userId); return f ? R.monthOf(f) + '-01' : null; };
  // Monat vor dem Start für Mitarbeiter (nur ansehen).
  const staffBefore = (userId, day) => { const f = staffMonthFloorOf(userId); return !!f && typeof day === 'string' && day < f; };
  // Erinnerungen erst für Einteilungen, die am Tag des Einschaltens oder später enden.
  const reminderFloor = staffFloorOf;
  // Überschneidet sich [startAt, endAt) mit einem anderen Eintrag der Person? excludeId: der Eintrag selbst beim Ändern.
  const overlaps = (userId, startAt, endAt, excludeId) => !!db.prepare('SELECT 1 FROM st_entries WHERE user_id = ? AND id != ? AND start_at < ? AND end_at > ?')
    .get(userId, excludeId || 0, endAt, startAt);

  const crewOf = userId => { const u = db.prepare('SELECT rentman_crew_id c FROM users WHERE id = ?').get(userId); return u && u.c ? String(u.c) : null; };
  const hasAssignment = (userId, projectId) => {
    const crew = crewOf(userId);
    return !!crew && !!db.prepare(`SELECT 1 FROM ea_assignments a JOIN ea_events e ON e.project_id = a.project_id
      WHERE a.crew_id = ? AND a.project_id = ? AND e.confirmed_seen = 1 AND e.cancelled = 0 AND e.gone = 0`).get(crew, String(projectId));
  };

  // Event, auf das man auch ohne Einteilung Stunden schreiben kann (kurzfristig eingesprungen): bestätigt, nicht abgesagt,
  // in Rentman vorhanden. Liefert Name und die Berliner Tage von Beginn bis Ende (Ende um Mitternacht zählt zum Vortag), sonst null.
  const pickableEvent = projectId => {
    const e = db.prepare(`SELECT project_id, name, first_start, last_end FROM ea_events
      WHERE project_id = ? AND confirmed_seen = 1 AND cancelled = 0 AND gone = 0 AND first_start IS NOT NULL AND last_end IS NOT NULL`).get(String(projectId));
    return e ? { projectId: e.project_id, name: e.name, day: berlin(Date.parse(e.first_start)).day, lastDay: berlin(Date.parse(e.last_end) - 60000).day } : null;
  };
  // Weitere Events für die Auswahl: schon begonnen, Ende in den letzten 31 Tagen (bei Schalter an nicht vor dem Startmonat),
  // neueste zuerst. Events mit eigener offener Einteilung stehen schon unter „Noch eintragen“ und fehlen hier.
  function eventsFor(userId, nowMs) {
    const floor = staffMonthFloorOf(userId);
    const open = new Set(openFor(userId, nowMs).map(o => String(o.projectId)));
    return db.prepare(`SELECT project_id FROM ea_events WHERE confirmed_seen = 1 AND cancelled = 0 AND gone = 0
      AND first_start IS NOT NULL AND last_end IS NOT NULL AND first_start <= ? AND last_end >= ? ORDER BY first_start DESC, project_id`)
      .all(new Date(nowMs).toISOString(), new Date(nowMs - OPEN_DAYS * DAY_MS).toISOString())
      .filter(r => !open.has(String(r.project_id)))
      .map(r => pickableEvent(r.project_id))
      .filter(e => !floor || e.lastDay >= floor);
  }

  // Für den Admin: Events des Monats, die schon begonnen haben (zum Nachtragen für Eingesprungene), neueste zuerst.
  const eventsInMonth = (month, nowMs) => db.prepare(`SELECT project_id FROM ea_events WHERE confirmed_seen = 1 AND cancelled = 0 AND gone = 0
    AND first_start IS NOT NULL AND last_end IS NOT NULL AND first_start <= ? ORDER BY first_start DESC, project_id`)
    .all(new Date(nowMs).toISOString()).map(r => pickableEvent(r.project_id))
    .filter(e => e.day <= R.monthEnd(month) && e.lastDay >= month + '-01');

  const minutesOf = e => Math.round((Date.parse(e.end_at) - Date.parse(e.start_at)) / 60000) - e.pause_min;
  const entriesOf = (userId, month) => entriesBetween(userId, month + '-01', R.monthEnd(month));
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
  // extra: byId (Konto, das geändert hat), detail (kurze Beschreibung für den Verlauf).
  const log = (userId, entryId, month, action, note, byName, nowMs, extra = {}) =>
    db.prepare('INSERT INTO st_log (user_id, entry_id, month, action, note, by_name, at, by_id, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(userId, entryId, month, action, note, byName, new Date(nowMs).toISOString(), extra.byId || null, extra.detail || null);
  // Verlauf der Person im Monat: Änderungen an ihren Einträgen durch andere (Admins), älteste zuerst.
  // Eigene Einträge des Mitarbeiters stehen schon in der Liste und zählen nicht.
  const logOf = (userId, month) => db.prepare(`SELECT at, by_name, note, action, detail FROM st_log WHERE user_id = ? AND month = ?
    AND entry_id IS NOT NULL AND (by_id IS NULL OR by_id != user_id) ORDER BY id`).all(userId, month)
    .map(l => ({ at: l.at, byName: l.by_name || '', note: l.note || null, text: l.detail || LOG_VERB[l.action] || l.action }));

  // Einteilungen der Person je Projekt und Berliner Tag des Beginns (mehrere Schichten am Tag zusammengefasst).
  // keep(startMs, endMs) wählt einzelne Schichten vor dem Zusammenfassen aus.
  function assignmentGroups(userId, keep) {
    const crew = crewOf(userId);
    if (!crew) return [];
    const rows = db.prepare(`SELECT a.project_id, a.start, a.end, e.name FROM ea_assignments a JOIN ea_events e ON e.project_id = a.project_id
      WHERE a.crew_id = ? AND e.confirmed_seen = 1 AND e.cancelled = 0 AND e.gone = 0 ORDER BY a.start`).all(crew);
    const groups = new Map();
    for (const r of rows) {
      const s = Date.parse(r.start), e = Date.parse(r.end);
      if (!keep(s, e)) continue;
      const day = berlin(s).day;
      const key = r.project_id + '|' + day;
      const g = groups.get(key);
      if (!g) groups.set(key, { projectId: r.project_id, day, name: r.name, s, e });
      else { g.s = Math.min(g.s, s); g.e = Math.max(g.e, e); }
    }
    return [...groups.values()].sort((a, b) => a.s - b.s);
  }
  const hasEventEntry = (userId, projectId, day) => !!db.prepare("SELECT 1 FROM st_entries WHERE user_id = ? AND kind = 'event' AND project_id = ? AND day = ?").get(userId, projectId, day);
  const isDismissed = (userId, projectId, day) => !!db.prepare('SELECT 1 FROM st_dismissed WHERE user_id = ? AND project_id = ? AND day = ?').get(userId, projectId, day);

  // Vergangene Einteilungen der letzten 31 Tage ohne Eintrag und ohne Ausblenden, je Projekt und Berliner Tag des Beginns.
  // Bei Schalter an erst ab dem Startmonat (monthFloorOf), damit nichts von vor dem Einschalten nachgefordert wird.
  function openFor(userId, nowMs) {
    const floor = staffMonthFloorOf(userId);
    return assignmentGroups(userId, (s, e) => e < nowMs && s >= nowMs - OPEN_DAYS * DAY_MS && (!floor || berlin(e).day >= floor))
      .filter(g => !hasEventEntry(userId, g.projectId, g.day) && !isDismissed(userId, g.projectId, g.day))
      .map(g => ({ projectId: g.projectId, day: g.day, name: g.name, start: berlin(g.s).hm, end: berlin(g.e).hm, overdue: nowMs >= g.e + OVERDUE_DAYS * DAY_MS }));
  }

  // Markierung "fehlt": Einteilungen des Monats, deren Ende 7 Tage oder länger her ist, ohne Eintrag und ohne Ausblenden.
  function missingFor(userId, month, nowMs) {
    const floor = monthFloorOf(userId);
    return assignmentGroups(userId, (s, e) => !floor || berlin(e).day >= floor)
      .filter(g => R.monthOf(g.day) === month && nowMs - g.e >= OVERDUE_DAYS * DAY_MS)
      .filter(g => !hasEventEntry(userId, g.projectId, g.day) && !isDismissed(userId, g.projectId, g.day))
      .map(g => ({ projectId: g.projectId, day: g.day, name: g.name }));
  }

  // Stand des Überstundenkontos für die Mitarbeiteransicht: null, solange es keinen gibt.
  const overtimeMin = userId => {
    const r = db.prepare('SELECT hours FROM overtime_balances WHERE user_id = ?').get(userId);
    return r ? Math.round(r.hours * 60) : null;
  };
  // Kontostand in Minuten: live aus overtime_balances, bei Probe zusätzlich die Probebuchungen.
  const balanceMin = (userId, probe) => {
    const live = overtimeMin(userId) || 0;
    if (!probe) return live;
    return live + db.prepare('SELECT COALESCE(SUM(min), 0) s FROM st_konto WHERE user_id = ? AND probe = 1').get(userId).s;
  };
  const nameOf = userId => (db.prepare('SELECT full_name n FROM users WHERE id = ?').get(userId) || {}).n || '';
  const isEmployee = userId => { const u = db.prepare('SELECT role FROM users WHERE id = ?').get(userId); return !!u && u.role === 'employee'; };
  const entryById = id => db.prepare('SELECT * FROM st_entries WHERE id = ?').get(id) || null;

  // Regeln: Standardwerte, einzelne Schlüssel über settings.stunden_regeln (JSON) überschreibbar.
  function regeln() {
    let o = null;
    try { o = JSON.parse(setting('stunden_regeln') || 'null'); } catch { o = null; }
    const r = { ...R.DEFAULT_REGELN };
    if (o && Array.isArray(o.minijobCents) && o.minijobCents.length &&
        o.minijobCents.every(x => Array.isArray(x) && typeof x[0] === 'string' && Number.isInteger(x[1]) && x[1] > 0)) r.minijobCents = o.minijobCents;
    if (o && Number.isInteger(o.werkstudentMin) && o.werkstudentMin > 0) r.werkstudentMin = o.werkstudentMin;
    return r;
  }

  const entriesBetween = (userId, from, to) => db.prepare(`SELECT s.*, e.name event_name FROM st_entries s LEFT JOIN ea_events e ON e.project_id = s.project_id
    WHERE s.user_id = ? AND s.day >= ? AND s.day <= ? ORDER BY s.start_at, s.id`).all(userId, from, to);
  const workedOf = (userId, month) => entriesOf(userId, month).reduce((sum, e) => sum + minutesOf(e), 0);

  // Zeit vor Ort laut eingegangener Abschlussliste (gleiches Projekt, gleicher Tag, eigene Crew-id).
  function onSiteOf(projectId, day, crew) {
    if (!projectId || !crew) return null;
    const r = db.prepare("SELECT data FROM ea_reports WHERE project_id = ? AND status = 'eingegangen'").get(String(projectId));
    if (!r || !r.data) return null;
    let data;
    try { data = JSON.parse(r.data); } catch { return null; }
    const t = (Array.isArray(data && data.times) ? data.times : []).find(x => x && String(x.crewId) === crew && x.day === day &&
      typeof x.arrive === 'string' && HM_RE.test(x.arrive) && typeof x.leave === 'string' && HM_RE.test(x.leave));
    return t ? { start: t.arrive, end: t.leave, minutes: hoursOf(day, t.arrive, t.leave) } : null;
  }

  // Einträge des Monats mit Markierungen und Zeit vor Ort, dazu fehlende Einträge. Nur für Admins.
  function detail(userId, month, nowMs) {
    const crew = crewOf(userId);
    const first = month + '-01';
    // Der Vortag zählt mit, damit die Ruhezeit am Monatsersten stimmt.
    const all = entriesBetween(userId, addDays(first, -1), R.monthEnd(month)).map(e => ({
      e, onSite: e.kind === 'event' ? onSiteOf(e.project_id, e.day, crew) : null }));
    const flags = R.flagsFor(all.map(({ e, onSite }) => ({ id: e.id, day: e.day, startAt: e.start_at, endAt: e.end_at, pauseMin: e.pause_min,
      minutes: minutesOf(e), ...(onSite ? { onSiteMin: onSite.minutes } : {}) })));
    // Eingesprungen: Event-Eintrag ohne Einteilung der Person, zum Nachsehen für den Admin.
    const assigned = new Map();
    const isAssigned = pid => { if (!assigned.has(pid)) assigned.set(pid, hasAssignment(userId, pid)); return assigned.get(pid); };
    const entries = all.filter(x => x.e.day >= first).map(x => ({ ...x,
      flags: x.e.kind === 'event' && !isAssigned(x.e.project_id) ? [...flags[x.e.id], 'eingesprungen'] : flags[x.e.id] }));
    return { entries, missing: missingFor(userId, month, nowMs) };
  }
  const flagCount = (userId, month, nowMs) => {
    const d = detail(userId, month, nowMs);
    return d.entries.filter(x => x.flags.length).length + d.missing.length;
  };

  // Kontobewegungen für die Warnungen: Hand- und Startbuchungen einzeln, Freigaben und Rücknahmen je Monat saldiert
  // (eine zurückgenommene Freigabe verschwindet so ganz). Nur bis zum Monatsende, ohne den Monat selbst.
  function ledgerOf(userId, probe, month) {
    const end = R.monthEnd(month);
    const out = [], net = new Map();
    for (const k of db.prepare('SELECT at, min, kind, month FROM st_konto WHERE user_id = ? AND probe = ? ORDER BY at, id').all(userId, probe)) {
      if (k.kind === 'freigabe' || k.kind === 'ruecknahme') {
        if (k.month && k.month !== month) net.set(k.month, (net.get(k.month) || 0) + k.min);
      } else if (k.at <= end) out.push({ at: k.at, min: k.min });
    }
    for (const [m, min] of net) if (min && R.monthEnd(m) <= end) out.push({ at: R.monthEnd(m), min });
    return out;
  }

  // Konten der Monatsliste: aktive Mitarbeiter mit Beschäftigungsart oder Einträgen, Ausgeschiedene mit Einträgen im Monat.
  // Bei Probe nur Testkonten.
  function listUsers(month, probe) {
    const tests = testUsers();
    return db.prepare(`SELECT u.id, u.full_name, u.left_at, p.employment FROM users u LEFT JOIN personal_profiles p ON p.user_id = u.id
      WHERE u.role = 'employee' ORDER BY u.full_name COLLATE NOCASE, u.id`).all()
      .filter(u => !probe || tests.includes(u.id))
      .filter(u => {
        const has = !!db.prepare('SELECT 1 FROM st_entries WHERE user_id = ? AND day >= ? AND day <= ?').get(u.id, month + '-01', R.monthEnd(month));
        return u.left_at ? has : (!!u.employment || has);
      });
  }

  // Vorschlag einer Zeile vor der Freigabe.
  function liveRow(u, month, probe) {
    const wages = db.prepare('SELECT valid_from, cents FROM personal_wages WHERE user_id = ?').all(u.id);
    const { mode, limitMin, missing } = R.limitFor({ employment: u.employment, wages, month, regeln: regeln() });
    const workedMin = workedOf(u.id, month);
    const konto = mode === 'konto';
    const balanceBeforeMin = konto ? balanceMin(u.id, probe) : null;
    const { paidMin, deltaMin } = R.proposePaid({ workedMin, limitMin, balanceMin: konto ? balanceBeforeMin : 0, mode });
    return { userId: u.id, name: u.full_name, employment: u.employment || null, mode, missing, workedMin, limitMin, paidMin,
      deltaMin: konto ? deltaMin : null, balanceBeforeMin, balanceAfterMin: konto ? balanceBeforeMin + deltaMin : null };
  }

  const approvalOf = (month, probe) => db.prepare(`SELECT m.approved_at, m.approved_by, u.full_name by_name FROM st_months m
    LEFT JOIN users u ON u.id = m.approved_by WHERE m.month = ? AND m.probe = ?`).get(month, probe) || null;
  const laterApproved = (month, probe) => db.prepare('SELECT month FROM st_months WHERE probe = ? AND month > ? ORDER BY month LIMIT 1').get(probe, month) || null;
  const approveAction = probe => (probe ? 'probefreigabe' : 'freigabe');

  // Hat ein Admin nach der Freigabe einen Eintrag der Person in diesem Monat geändert?
  function changedAfter(userId, month, probe, approvedAt) {
    const f = db.prepare('SELECT MAX(id) id FROM st_log WHERE month = ? AND action = ? AND entry_id IS NULL').get(month, approveAction(probe));
    if (f && f.id) return !!db.prepare('SELECT 1 FROM st_log WHERE month = ? AND user_id = ? AND entry_id IS NOT NULL AND id > ?').get(month, userId, f.id);
    return !!db.prepare('SELECT 1 FROM st_log WHERE month = ? AND user_id = ? AND entry_id IS NOT NULL AND at > ?').get(month, userId, approvedAt || '');
  }

  // Grund, warum der Monat nicht freigegeben werden kann, oder null. Ohne Prüfung der Personen.
  function approvalBlock(month, probe, nowMs) {
    if (approvalOf(month, probe)) return `${monthName(month)} ist schon freigegeben.`;
    if (!(R.monthEnd(month) < berlin(nowMs).day)) return `${monthName(month)} ist noch nicht vorbei.`;
    const since = probe ? null : liveSince();
    const first = since ? R.monthOf(since) : null;
    if (first && month < first) return `Die Stundenerfassung läuft erst ab ${monthName(first)}. Frühere Monate werden nicht freigegeben.`;
    if (month === first || approvalOf(prevMonth(month), probe)) return null;
    if (!first && !db.prepare('SELECT 1 FROM st_months WHERE probe = ?').get(probe)) return null;
    return `Bitte zuerst ${monthName(prevMonth(month))} freigeben.`;
  }

  // Personen mit fehlenden Angaben in der Personalakte als Text oder null.
  const fehltText = rows => {
    const fehlt = rows.filter(r => r.mode === 'fehlt');
    return fehlt.length ? `Bitte zuerst in der Personalakte ergänzen: ${fehlt.map(r => `${r.name} (${r.missing === 'lohn' ? 'Stundenlohn' : 'Beschäftigungsart'})`).join(', ')}.` : null;
  };

  // Monatsübersicht wie GET /api/admin/stunden. probe: Standard nach Schalter.
  function month(m, probe = probeNow()) {
    const nowMs = clock();
    const a = approvalOf(m, probe);
    const users = listUsers(m, probe);
    let rows;
    if (a) {
      const stored = db.prepare(`SELECT r.*, u.full_name, p.employment FROM st_month_rows r JOIN users u ON u.id = r.user_id
        LEFT JOIN personal_profiles p ON p.user_id = r.user_id WHERE r.month = ? AND r.probe = ?`).all(m, probe);
      const ids = new Set(stored.map(r => r.user_id));
      rows = stored.map(r => {
        const konto = r.mode === 'konto';
        return { userId: r.user_id, name: r.full_name, employment: r.employment || null, mode: r.mode, missing: null, workedMin: r.worked_min,
          limitMin: r.limit_min, paidMin: r.paid_min, deltaMin: r.delta_min, balanceBeforeMin: konto ? r.balance_after_min - r.delta_min : null,
          balanceAfterMin: r.balance_after_min, changedAfterApproval: changedAfter(r.user_id, m, probe, a.approved_at) };
      });
      // Nach der Freigabe nachgetragene Personen: nicht abgerechnet, nur mit gearbeiteten Stunden.
      for (const u of users) {
        if (ids.has(u.id) || !workedOf(u.id, m)) continue;
        const l = liveRow(u, m, probe);
        rows.push({ ...l, paidMin: null, deltaMin: null, balanceBeforeMin: null, balanceAfterMin: null, changedAfterApproval: true });
      }
      rows.sort((x, y) => x.name.localeCompare(y.name, 'de') || x.userId - y.userId);
    } else {
      rows = users.map(u => ({ ...liveRow(u, m, probe), changedAfterApproval: false }));
    }
    rows = rows.map(r => ({ ...r, flags: flagCount(r.userId, m, nowMs),
      warnings: r.mode === 'konto' && r.deltaMin !== null
        ? R.warningsFor({ deltaMin: r.deltaMin, limitMin: r.limitMin, ledger: ledgerOf(r.userId, probe, m), monthEnd: R.monthEnd(m) }) : [] }));
    const later = laterApproved(m, probe);
    // Warum nicht freigegeben werden kann (deutscher Text für die Seite) oder null.
    const blockReason = approvalBlock(m, probe, nowMs) || fehltText(rows);
    return {
      // enabled: echt statt Probe (Schalter an oder Abrechnung nur für Admins).
      month: m, enabled: live(),
      approved: a ? { at: a.approved_at, byName: a.by_name || null, probe: !!probe } : null,
      canApprove: !blockReason, blockReason,
      canRevoke: !!a && !later,
      rows: rows.map(r => ({ userId: r.userId, name: r.name, employment: r.employment, mode: r.mode, missing: r.missing, workedMin: r.workedMin,
        limitMin: r.limitMin, paidMin: r.paidMin, deltaMin: r.deltaMin, balanceBeforeMin: r.balanceBeforeMin, balanceAfterMin: r.balanceAfterMin,
        flags: r.flags, warnings: r.warnings, changedAfterApproval: r.changedAfterApproval })),
    };
  }

  // Echte Buchung ins Überstundenkonto (neuer Stand, Verlauf). Gibt die Push zurück, die nach der Transaktion raus soll.
  function bookLive(userId, deltaMin, note) {
    const newMin = balanceMin(userId, 0) + deltaMin;
    const hours = newMin / 60;
    db.prepare(`INSERT INTO overtime_balances (user_id, hours, updated_at) VALUES (?, ?, datetime('now'))
      ON CONFLICT(user_id) DO UPDATE SET hours = excluded.hours, updated_at = excluded.updated_at`).run(userId, hours);
    db.prepare('INSERT INTO overtime_history (user_id, hours, note) VALUES (?, ?, ?)').run(userId, hours, note);
    const formatted = hours.toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    return { userId, title: 'Überstunden aktualisiert', body: `Dein Überstunden-Stand wurde auf ${formatted} Std. aktualisiert.`, url: '/employee.html' };
  }

  // Freigabe in einer Transaktion. paid: { [userId]: Minuten } für Konto-Personen, sonst Vorschlag.
  // seen: { [userId]: gearbeitete Minuten }, wie der Admin sie gesehen hat; weicht etwas ab (auch eine Person mehr oder
  // weniger), 409 ohne Buchung. Ohne seen keine Prüfung.
  // Wirft Conflict (409) oder R.Invalid (400). Liefert { probe, pushes }.
  function approve(m, paid, by, seen) {
    const isMap = v => v === undefined || v === null || (typeof v === 'object' && !Array.isArray(v));
    if (!isMap(paid)) throw new R.Invalid('Ungültige Angabe zum Auszahlen.');
    if (!isMap(seen)) throw new R.Invalid('Ungültige Angabe zu den Stunden.');
    return db.transaction(() => {
      const probe = probeNow(), nowMs = clock();
      const block = approvalBlock(m, probe, nowMs);
      if (block) throw new Conflict(block);
      const rows = listUsers(m, probe).map(u => liveRow(u, m, probe));
      if (seen && (Object.keys(seen).length !== rows.length ||
          rows.some(r => !Object.prototype.hasOwnProperty.call(seen, String(r.userId)) || seen[r.userId] !== r.workedMin))) throw new Conflict(STALE);
      const fehlt = fehltText(rows);
      if (fehlt) throw new Conflict(fehlt);
      for (const r of rows) {
        if (r.mode !== 'konto' || !paid || !Object.prototype.hasOwnProperty.call(paid, String(r.userId))) continue;
        const v = paid[r.userId];
        const top = r.workedMin + Math.max(r.balanceBeforeMin, 0);
        if (!Number.isInteger(v) || v < 0 || v > top) throw new R.Invalid(`Auszahlen für ${r.name} muss zwischen 0:00 und ${R.fmtMin(top)} h liegen.`);
        r.paidMin = v;
        r.deltaMin = r.workedMin - v;
        r.balanceAfterMin = r.balanceBeforeMin + r.deltaMin;
      }
      const at = new Date(nowMs).toISOString();
      db.prepare('INSERT INTO st_months (month, probe, approved_at, approved_by) VALUES (?, ?, ?, ?)').run(m, probe, at, by.id);
      const insRow = db.prepare(`INSERT INTO st_month_rows (month, probe, user_id, mode, worked_min, limit_min, paid_min, delta_min, balance_after_min)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      const insKonto = db.prepare('INSERT INTO st_konto (user_id, at, min, kind, month, probe) VALUES (?, ?, ?, ?, ?, ?)');
      const pushes = [];
      for (const r of rows) {
        insRow.run(m, probe, r.userId, r.mode, r.workedMin, r.limitMin, r.paidMin, r.deltaMin, r.balanceAfterMin);
        if (r.mode !== 'konto' || !r.deltaMin) continue;
        insKonto.run(r.userId, R.monthEnd(m), r.deltaMin, 'freigabe', m, probe);
        if (!probe) pushes.push(bookLive(r.userId, r.deltaMin, `${monthName(m)}: ${R.fmtMin(Math.abs(r.deltaMin))} h ${r.deltaMin > 0 ? 'aufs' : 'vom'} Konto`));
      }
      log(null, null, m, approveAction(probe), null, by.name, nowMs, { byId: by.id });
      return { probe: !!probe, pushes };
    })();
  }

  // Rücknahme der letzten Freigabe der aktuellen Art; bucht die gespeicherten Bewegungen zurück. Liefert { pushes }.
  function revoke(m, by) {
    return db.transaction(() => {
      const probe = probeNow(), nowMs = clock();
      if (!approvalOf(m, probe)) throw new Conflict(`${monthName(m)} ist nicht freigegeben.`);
      const later = laterApproved(m, probe);
      if (later) throw new Conflict(`Bitte zuerst die Freigabe von ${monthName(later.month)} zurücknehmen.`);
      const insKonto = db.prepare('INSERT INTO st_konto (user_id, at, min, kind, month, probe) VALUES (?, ?, ?, ?, ?, ?)');
      const pushes = [];
      for (const r of db.prepare('SELECT * FROM st_month_rows WHERE month = ? AND probe = ? ORDER BY user_id').all(m, probe)) {
        if (r.mode !== 'konto' || !r.delta_min) continue;
        insKonto.run(r.user_id, R.monthEnd(m), -r.delta_min, 'ruecknahme', m, probe);
        if (!probe) pushes.push(bookLive(r.user_id, -r.delta_min, `Freigabe ${monthName(m)} zurückgenommen`));
      }
      db.prepare('DELETE FROM st_month_rows WHERE month = ? AND probe = ?').run(m, probe);
      db.prepare('DELETE FROM st_months WHERE month = ? AND probe = ?').run(m, probe);
      log(null, null, m, 'ruecknahme', probe ? 'Probe' : null, by.name, nowMs, { byId: by.id });
      return { pushes };
    })();
  }

  const today = () => berlin(clock()).day;

  // Frühester Monat ab dem Start (live_since) vor dem laufenden Berliner Monat, der noch nicht echt freigegeben ist.
  // null bei Schalter aus oder ohne Start. Für den Hinweis „Stunden <Monat> freigeben“ auf der Admin-Startseite.
  function dueMonth() {
    if (!live()) return null;
    const since = liveSince();
    if (!since) return null;
    const current = today().slice(0, 7);
    for (let m = R.monthOf(since); m < current; m = nextMonth(m)) if (!approvalOf(m, 0)) return m;
    return null;
  }
  const setSetting = (key, value) => db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value);

  // Schalter umlegen in einer Transaktion. Einschalten löscht alle Probedaten; beim ersten Mal (live_since noch leer)
  // Starttag merken und je aktivem Mitarbeiter mit Stand ungleich 0 eine Startzeile (probe 0, sonst zählt der Stand doppelt).
  // Ausschalten setzt nur den Schalter, echte Daten bleiben. Liefert die Zahl der gelöschten Probemonate.
  // Echt rechnen beginnen (Einschalten oder Abrechnung): Probedaten löschen; beim ersten Mal (live_since noch leer)
  // Starttag merken und je aktivem Mitarbeiter mit Stand ungleich 0 eine Startzeile (probe 0, sonst zählt der Stand doppelt).
  // Liefert die Zahl der gelöschten Probemonate. Läuft in der Transaktion des Aufrufers.
  function goLive() {
    const removed = db.prepare('DELETE FROM st_months WHERE probe = 1').run().changes;
    db.prepare('DELETE FROM st_month_rows WHERE probe = 1').run();
    db.prepare('DELETE FROM st_konto WHERE probe = 1').run();
    if (!db.prepare("SELECT 1 FROM st_meta WHERE key = 'live_since'").get()) {
      const day = today();
      db.prepare("INSERT INTO st_meta (key, value) VALUES ('live_since', ?)").run(day);
      const ins = db.prepare("INSERT INTO st_konto (user_id, at, min, kind, month, probe) VALUES (?, ?, ?, 'start', NULL, 0)");
      for (const u of db.prepare("SELECT id FROM users WHERE role = 'employee' AND left_at IS NULL ORDER BY id").all()) {
        const min = balanceMin(u.id, 0);
        if (min) ins.run(u.id, day, min);
      }
    }
    return removed;
  }
  // Schalter umlegen in einer Transaktion. Ausschalten setzt nur den Schalter, echte Daten bleiben.
  function setEnabled(on) {
    return db.transaction(() => {
      if (!on) { setSetting('stunden_aktiv', '0'); return 0; }
      const removed = goLive();
      db.prepare("INSERT OR IGNORE INTO st_meta (key, value) VALUES ('staff_since', ?)").run(today());
      setSetting('stunden_aktiv', '1');
      return removed;
    })();
  }
  // Abrechnung nur für Admins an oder aus (wie setEnabled, aber ohne Mitarbeiter).
  function setAbrechnung(on) {
    return db.transaction(() => {
      if (!on) { setSetting('stunden_abrechnung', '0'); return 0; }
      const removed = goLive();
      setSetting('stunden_abrechnung', '1');
      return removed;
    })();
  }

  // Zahl der Probe-Freigaben (beim Einschalten gelöscht).
  const probeMonths = () => db.prepare('SELECT COUNT(*) n FROM st_months WHERE probe = 1').get().n;

  // Testkonten: nur bestehende Mitarbeiterkonten (ganze Zahlen). Wirft R.Invalid.
  function setTestUsers(ids) {
    if (!Array.isArray(ids) || !ids.every(id => Number.isInteger(id) && isEmployee(id))) throw new R.Invalid('Nur Mitarbeiterkonten.');
    setSetting('stunden_test_users', JSON.stringify([...new Set(ids)]));
  }

  // Handänderung am Überstundenkonto bei Schalter an als Kontobewegung merken (overtime_balances schreibt der Aufrufer).
  function bookManual(userId, oldHours, newHours) {
    if (!live()) return;
    const delta = Math.round(Number(newHours) * 60) - Math.round((Number(oldHours) || 0) * 60);
    if (!delta) return;
    db.prepare("INSERT INTO st_konto (user_id, at, min, kind, month, probe) VALUES (?, ?, ?, 'hand', NULL, 0)").run(userId, today(), delta);
  }

  // Aufbewahrung: jüngster Tag mit Eintrag plus 2 Jahre (29.02. wird 28.02.), nur wenn das nach heute liegt.
  // Zählt Einträge ab dem Ersten des Startmonats (live_since), der ganz abgerechnet wird; Testdaten davor sind keine
  // Aufzeichnungen. Nie eingeschaltet: null.
  function keepUntil(userId) {
    const since = liveSince();
    if (!since) return null;
    const r = db.prepare('SELECT MAX(day) d FROM st_entries WHERE user_id = ? AND day >= ?').get(userId, R.monthOf(since) + '-01');
    if (!r || !r.d) return null;
    const y = +r.d.slice(0, 4) + 2;
    let md = r.d.slice(5);
    if (md === '02-29') md = '02-28';
    const until = `${y}-${md}`;
    return until > today() ? until : null;
  }

  // Alle Stundendaten einer Person löschen (läuft in der Lösch-Transaktion des Aufrufers).
  function deleteUser(userId) {
    for (const t of ['st_entries', 'st_dismissed', 'st_month_rows', 'st_konto', 'st_push', 'st_log', 'st_import']) {
      db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(userId);
    }
    const tests = testUsers();
    if (tests.includes(Number(userId))) setSetting('stunden_test_users', JSON.stringify(tests.filter(id => id !== Number(userId))));
  }

  return { setting, enabled, abrechnung, live, setAbrechnung, testUsers, visibleTo, today, dueMonth, setEnabled, setTestUsers, bookManual, keepUntil, deleteUser,
    assignmentGroups, pickableEvent, eventsFor, eventsInMonth, hasEventEntry, isDismissed, probeNow, monthLocked, crewOf, hasAssignment, minutesOf, entriesOf, entryOf, entryById,
    insertEntry, updateEntry, deleteEntry, dismiss, log, logOf, openFor, missingFor, overtimeMin, balanceMin, nameOf, isEmployee, regeln,
    detail, month, approve, revoke, approvalBlock, monthName, liveSince, reminderFloor, staffBefore, overlaps, probeMonths };
}

module.exports = { createStore, Conflict, monthName, OVERLAP, STALE };

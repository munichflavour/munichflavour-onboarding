// Eventabschluss: wer sieht welches Event, Prüfung und Abgabe der Liste, Zusammenfassung für die Rechnung.
// Zeiten liegen als ISO (UTC) in der Datenbank, angezeigt und gerechnet wird in deutscher Zeit.
const { getMeta } = require('./schema');
const OVERDUE_MS = 24 * 3600 * 1000;   // überfällig 1 Tag nach dem Ende des Events

const MIXED = [
  { key: 'cocktails', label: 'Cocktails' },
  { key: 'smoothies', label: 'Smoothies' },
  { key: 'aperitifs', label: 'Aperitifs' },
];
const DRINKS = [
  ['bier', 'Bier'], ['radler', 'Radler'], ['spezi', 'Spezi'], ['kola', 'Kola'], ['limo', 'Limo'], ['schorlen', 'Schorlen'],
  ['icetea', 'Ice Tea'], ['balis', 'Balis'], ['wasser', 'Wasser'], ['wein', 'Wein'], ['prosecco', 'Prosecco'], ['cremant', 'Cremant'],
].map(([key, label]) => ({ key, label }));
const ISSUES = [
  ['mehr_gaeste', 'Mehr Gäste als geplant'], ['barzeit', 'Verlängerte Barzeit'], ['mehrverbrauch', 'Mehrverbrauch als kalkuliert'],
  ['technik', 'Strom / Wasser / Kühlung problematisch'], ['lieferung', 'Lieferengpass / Nachlieferung'],
  ['beschwerde', 'Beschwerde / Reklamation'], ['sonstiges', 'Sonstiges'],
].map(([key, label]) => ({ key, label }));

// ---- Felder beim Verbrauch ----
// Aus dem Rentman-Material des Events (sync.js liest es): je Drinkgruppe eine Gesamtzahl in Stück, in der Gruppe
// „Getränke“ jeder Artikel einzeln in Flaschen, Kaffee und Pauschalen nur als Hinweis (pauschal). Ist nichts erkannt,
// gelten die Standardfelder. „Sonstige Getränke“ gibt es immer; „Diverse Getränke“ nur noch in alten Listen.
const slug = t => String(t).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'feld';
const STANDARD_COUNTS = [
  ...MIXED.map(m => ({ key: `g:${m.key}`, label: m.label, unit: 'Stück', section: 'gesamt' })),
  ...DRINKS.map(d => ({ key: `f:${d.key}`, label: d.label, unit: 'Flaschen', section: 'flaschen' })),
];
// Flaschen werden gezählt, nicht Gläser: Ausschank-Angaben wie „0,2 im Glas“ fallen aus dem Namen, Gläser (Leihmaterial
// in der Gruppe „Getränke“) bekommen kein Zählfeld. Gilt auch für schon gespeichertes Material.
const GLAESER = /gl(ä|ae)ser\b/i;
const bottleLabel = item => String(item)
  .replace(/\(?\s*\d+(?:[,.]\d+)?\s*l?\s+im\s+glas\s*\)?/gi, ' ')
  .replace(/\s+/g, ' ').trim();
const PAUSCHAL = /pauschal/i;
function fieldsFor(ev, report) {
  let groups = [];
  try { groups = ((ev && ev.material ? JSON.parse(ev.material) : null) || {}).groups || []; } catch { groups = []; }
  const known = groups.filter(g => ['gesamt', 'flaschen', 'pauschal'].includes(g.kind));
  let counts = [], pauschal = [];
  if (!known.length) counts = STANDARD_COUNTS.map(c => ({ ...c }));
  else {
    // Gleiche Gruppen oder Artikel (z. B. aus mehreren Unterprojekten) ergeben ein gemeinsames Feld.
    const add = (prefix, label, unit, section) => {
      const key = `${prefix}:${slug(label)}`;
      if (!counts.some(c => c.key === key)) counts.push({ key, label, unit, section });
    };
    for (const g of known.filter(x => x.kind === 'gesamt')) add('g', g.name, 'Stück', 'gesamt');
    const flaschen = known.filter(x => x.kind === 'flaschen');
    for (const g of flaschen) {
      // Auch älteres Material ohne Pauschal-Erkennung: Gruppe oder Artikel mit „Pauschale“ bekommt kein Zählfeld.
      if (PAUSCHAL.test(g.name)) continue;
      for (const item of g.items || []) {
        if (PAUSCHAL.test(item)) { pauschal.push(item); continue; }
        const label = bottleLabel(item);
        if (label && !GLAESER.test(label)) add('f', label, 'Flaschen', 'flaschen');
      }
      pauschal.push(...(g.pauschal || []));
    }
    pauschal.push(...known.filter(x => x.kind === 'pauschal' || (x.kind === 'flaschen' && PAUSCHAL.test(x.name))).map(g => g.name));
    pauschal = [...new Set(pauschal)];
  }
  for (const c of (report && report.counts) || []) {
    if (!counts.some(x => x.key === c.key)) counts.push({ key: c.key, label: c.label, unit: c.unit, section: c.section || (c.unit === 'Stück' ? 'gesamt' : 'flaschen') });
  }
  return { source: known.length ? 'rentman' : 'standard', counts, pauschal, issues: ISSUES };
}

const MAX_COUNT = 100000;
const MAX_OTHER = 10;
const MAX_TIMES = 60;
const MAX_TEXT = 2000;

// ---- Berliner Zeit ----
const PARTS = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function berlin(at) {
  const p = Object.fromEntries(PARTS.formatToParts(new Date(at)).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, wd: p.weekday.replace('.', ''), dm: `${p.day}.${p.month}.`, year: p.year, hm: `${p.hour}:${p.minute}` };
}
const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const dayLabel = day => { const b = berlin(Date.parse(day + 'T12:00:00Z')); return `${b.wd} ${b.dm}`; };

// ---- Sichtbarkeit ----
function crewOf(db, userId) {
  const u = db.prepare('SELECT rentman_crew_id c FROM users WHERE id = ?').get(userId);
  return u && u.c ? u.c : null;
}
function reportOf(db, projectId) {
  const r = db.prepare('SELECT status, by_name, at FROM ea_reports WHERE project_id = ?').get(projectId);
  return r ? { status: r.status, byName: r.by_name, at: r.at } : null;
}
const isDone = report => !!report && report.status !== 'offen';

// Ab wann die Liste ausfüllbar ist: Beginn der ersten Einteilung am letzten Event-Tag (Tag, an dem die zuletzt endende
// Einteilung beginnt). So geht es auch, wenn das Event früher endet oder die letzte Schicht erst spät anfängt.
function fillFrom(db, ev) {
  if (!ev.last_start) return null;
  const day = berlin(ev.last_start).day;
  const starts = db.prepare('SELECT start FROM ea_assignments WHERE project_id = ?').all(ev.project_id)
    .map(r => r.start).filter(st => berlin(st).day === day).sort();
  return starts[0] && starts[0] < ev.last_start ? starts[0] : ev.last_start;
}

// Zustand eines Events zum Zeitpunkt nowMs (für Mitarbeiter und Admin gleich).
function eventState(db, ev, nowMs) {
  const report = reportOf(db, ev.project_id);
  const ab = getMeta(db, 'ab');
  const counts = !ev.cancelled && !ev.gone && !!ev.last_end && (!ab || berlin(ev.last_end).day >= ab);
  const from = counts ? fillFrom(db, ev) : null;
  const fillable = counts && !isDone(report) && !!from && Date.parse(from) <= nowMs;
  const isOpen = fillable && Date.parse(ev.last_end) <= nowMs;
  return {
    projectId: ev.project_id, number: ev.number, name: ev.name,
    start: ev.first_start, end: ev.last_end, cancelled: !!ev.cancelled, gone: !!ev.gone,
    counts, fillable, isOpen, report,
  };
}

// days: wie weit „Deine Events“ reicht (7, für Einsätze in der App 90); hide: Projekte, die nicht mehr erscheinen
// (bestätigte Absage, modules/einsatz).
function eventsForUser(db, userId, nowMs, { days = 7, hide = new Set() } = {}) {
  const crewId = crewOf(db, userId);
  if (!crewId) return { linked: false, open: [], week: [] };
  const rows = db.prepare(`SELECT e.*, a.start my_start, a.end my_end, a.function_name my_fn, a.crew_remark my_remark FROM ea_assignments a
    JOIN ea_events e ON e.project_id = a.project_id
    WHERE a.crew_id = ? AND e.confirmed_seen = 1 ORDER BY a.start`).all(crewId);
  const today = berlin(nowMs).day;
  const last = addDays(today, days);
  const open = new Map();
  const week = [];
  for (const r of rows) {
    if (hide.has(r.project_id)) continue;
    const st = eventState(db, r, nowMs);
    // Unter „Zu erledigen“ schon ab ausfüllbar, nicht erst ab dem geplanten Ende (Events enden manchmal früher).
    if (st.fillable && !open.has(st.projectId)) open.set(st.projectId, { ...st, overdue: Date.parse(st.end) + OVERDUE_MS < nowMs });
    if (r.cancelled || r.gone) continue;
    if (berlin(r.my_end).day >= today && berlin(r.my_start).day <= last) {
      // Für Mitarbeiter ohne Interna: kein Hinweis, wer ein App-Konto hat.
      const info = eventInfo(db, r);
      // self markiert die eigene Person, damit die Startseite sie im Team weglassen kann.
      week.push({ ...st, myStart: r.my_start, myEnd: r.my_end, fn: r.my_fn || null, remark: r.my_remark || null, ...info,
        crew: info.crew.map(({ hasAccount, crewId: id, ...c }) => ({ ...c, self: id === crewId })) });
    }
  }
  return { linked: true, open: [...open.values()].sort((a, b) => a.end.localeCompare(b.end)), week };
}

function crewList(db, projectId) {
  // Ausgeblendet zählt nur, solange die Person kein App-Konto hat; mit Konto steht sie wieder in der Auftragszeit.
  return db.prepare(`SELECT a.crew_id crewId, COALESCE(c.name, 'Unbekannt') name, a.start, a.end,
      CASE WHEN COALESCE(c.ignored, 0) = 1 AND NOT EXISTS (SELECT 1 FROM users u WHERE u.rentman_crew_id = a.crew_id AND u.left_at IS NULL) THEN 1 ELSE 0 END ignored
    FROM ea_assignments a LEFT JOIN ea_crew c ON c.id = a.crew_id WHERE a.project_id = ? ORDER BY a.start, c.name`).all(projectId)
    .map(c => ({ ...c, ignored: c.ignored === 1 }));
}

// Event mit Einteilungen, nur für Eingeteilte (sonst null). Für Admins ohne Prüfung: eventDetail.
function eventForUser(db, userId, projectId, nowMs) {
  const crewId = crewOf(db, userId);
  if (!crewId) return null;
  const mine = db.prepare('SELECT 1 FROM ea_assignments WHERE project_id = ? AND crew_id = ?').get(String(projectId), crewId);
  if (!mine) return null;
  return eventDetail(db, projectId, nowMs);
}
function eventDetail(db, projectId, nowMs) {
  const ev = db.prepare('SELECT * FROM ea_events WHERE project_id = ? AND confirmed_seen = 1').get(String(projectId));
  if (!ev) return null;
  return { event: eventState(db, ev, nowMs), crew: crewList(db, ev.project_id) };
}

// ---- Prüfen der Eingaben ----
function count(v) {
  if (v === '' || v === null || v === undefined) return 0;
  const s = String(v).trim();
  if (s === '') return 0;
  if (!/^\d+$/.test(s)) return NaN;
  const n = Number(s);
  return n <= MAX_COUNT ? n : NaN;
}
const str = v => (typeof v === 'string' ? v.trim() : v === null || v === undefined ? '' : String(v).trim());
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function validateReport(input, fields) {
  const fail = error => ({ ok: false, error });
  if (!input || typeof input !== 'object') return fail('Die Angaben fehlen.');
  const f = { ...(fields || fieldsFor(null)) };
  // Felder, die das Formular beim Öffnen gezeigt hat, gelten weiter, auch wenn sich das Material seitdem geändert hat.
  // So geht keine eingetippte Zahl verloren. Nur saubere Schlüssel, kurze Bezeichnungen und bekannte Einheiten.
  const shown = Array.isArray(input.shown) ? input.shown.slice(0, 100) : [];
  f.counts = [...f.counts];
  for (const c of shown) {
    if (!c || !/^[gf]:[a-z0-9-]{1,80}$/.test(String(c.key)) || f.counts.some(x => x.key === c.key)) continue;
    const label = str(c.label), unit = c.unit === 'Stück' ? 'Stück' : c.unit === 'Flaschen' ? 'Flaschen' : null;
    if (!label || label.length > 100 || !unit) continue;
    f.counts.push({ key: c.key, label, unit, section: unit === 'Stück' ? 'gesamt' : 'flaschen' });
  }
  const src = input.counts && typeof input.counts === 'object' ? input.counts : {};
  const counts = [];
  // Jedes Zählfeld ist Pflicht (0 erlaubt); nur „Sonstige Getränke“ darf leer bleiben.
  for (const c of f.counts) {
    if (str(src[c.key]) === '') return fail(`Verbrauch: Bitte bei „${c.label}“ eine Zahl eintragen, auch 0.`);
    const n = count(src[c.key]);
    if (Number.isNaN(n)) return fail(`${c.label}: bitte eine ganze Zahl ab 0 eintragen.`);
    if (n > 0) counts.push({ key: c.key, label: c.label, unit: c.unit, section: c.section, n });
  }
  const dn = count(input.diverse && input.diverse.n), dText = str(input.diverse && input.diverse.text);
  if (Number.isNaN(dn)) return fail('Diverse Getränke: bitte eine ganze Zahl ab 0 eintragen.');
  if (dText.length > 100) return fail('Diverse Getränke: Angabe zu lang.');
  const diverse = dn > 0 || dText ? { n: dn, text: dText } : null;

  const other = [];
  for (const row of Array.isArray(input.other) ? input.other : []) {
    const label = str(row && row.label), qty = str(row && row.qty);
    if (!label && !qty) continue;
    if (!label) return fail('Sonstige Getränke: Bitte eintragen, welches Getränk.');
    if (label.length > 100 || qty.length > 50) return fail('Sonstige Getränke: Eintrag zu lang.');
    other.push({ label, qty });
  }
  if (other.length > MAX_OTHER) return fail(`Sonstige Getränke: höchstens ${MAX_OTHER} Zeilen.`);

  const times = [];
  const rawTimes = Array.isArray(input.times) ? input.times : [];
  if (rawTimes.length > MAX_TIMES) return fail('Zu viele Personen.');
  for (const t of rawTimes) {
    const name = str(t && t.name);
    if (!name) return fail('Auftragszeit: Bitte bei jeder Person einen Namen eintragen.');
    if (name.length > 100) return fail('Auftragszeit: Name zu lang.');
    const day = str(t.day), arrive = str(t.arrive), leave = str(t.leave);
    if (!DAY.test(day) || Number.isNaN(Date.parse(day + 'T00:00:00Z'))) return fail(`Auftragszeit ${name}: Datum fehlt.`);
    if (!TIME.test(arrive) || !TIME.test(leave)) return fail(`Auftragszeit ${name}: Bitte Ankunft und Abfahrt als Uhrzeit eintragen.`);
    times.push({ name, crewId: t.crewId ? String(t.crewId) : null, day, arrive, leave });
  }

  const iss = input.issues || {};
  if (iss.any !== true && iss.any !== false) return fail('Besonderheiten: Bitte Nein oder Ja wählen.');
  const text = str(iss.text);
  if (text.length > MAX_TEXT) return fail(`Was war los: höchstens ${MAX_TEXT} Zeichen.`);
  let list = [];
  if (iss.any) {
    const given = Array.isArray(iss.list) ? iss.list : [];
    if (given.some(k => !ISSUES.some(i => i.key === k))) return fail('Besonderheiten: unbekannte Auswahl.');
    list = ISSUES.map(i => i.key).filter(k => given.includes(k));
    if (!text) return fail('Bitte kurz beschreiben, was los war.');
  }
  return { ok: true, data: { counts, diverse, pauschal: [...f.pauschal], other, times, issues: { any: iss.any, list, text } } };
}

// Zeitpunkt einer Berliner Uhrzeit an einem Tag (berücksichtigt Sommer- und Winterzeit).
const BERLIN_PARTS = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
function berlinOffset(ms) {
  const p = Object.fromEntries(BERLIN_PARTS.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(ms / 60000) * 60000;
}
function berlinMs(day, hm) {
  const guess = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10), +hm.slice(0, 2), +hm.slice(3, 5));
  return guess - berlinOffset(guess - berlinOffset(guess));
}

// Tatsächlich gearbeitete Minuten zwischen Ankunft und Abfahrt; liegt die Abfahrt vor der Ankunft, ist es der
// nächste Tag. Gleiche Uhrzeiten zählen 0. In der Nacht der Zeitumstellung zählt die echte Zeit, nicht die Uhr.
function hoursOf(day, arrive, leave) {
  if (arrive === leave) return 0;
  const leaveDay = leave < arrive ? addDays(day, 1) : day;
  return Math.round((berlinMs(leaveDay, leave) - berlinMs(day, arrive)) / 60000);
}
const fmtMinutes = min => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')} h`;

// ---- Abgabe ----
function submitReport(db, projectId, data, user, nowMs) {
  const at = new Date(nowMs).toISOString();
  return db.transaction(() => {
    const ev = db.prepare('SELECT * FROM ea_events WHERE project_id = ?').get(String(projectId));
    const existing = db.prepare('SELECT * FROM ea_reports WHERE project_id = ?').get(String(projectId));
    if (existing && existing.status !== 'offen') return { conflict: { byName: existing.by_name, at: existing.at } };
    const snapshot = JSON.stringify({ name: ev.name, number: ev.number, start: ev.first_start, end: ev.last_end });
    db.prepare(`INSERT INTO ea_reports (project_id, status, data, snapshot, by_user, by_name, at, reason)
      VALUES (?, 'eingegangen', ?, ?, ?, ?, ?, NULL)
      ON CONFLICT(project_id) DO UPDATE SET status = 'eingegangen', data = excluded.data, snapshot = excluded.snapshot,
        by_user = excluded.by_user, by_name = excluded.by_name, at = excluded.at, reason = NULL`)
      .run(String(projectId), JSON.stringify(data), snapshot, user.id, user.name, at);
    db.prepare("INSERT INTO ea_history (project_id, action, by_user, by_name, at, before) VALUES (?, 'abgeschickt', ?, ?, ?, ?)")
      .run(String(projectId), user.id, user.name, at, existing ? JSON.stringify(existing) : null);
    return { ok: true };
  }).immediate();
}

// ---- Zusammenfassung ----
// Gegliedert für die Ansicht im Admin (Abschnitte mit Zeilen); summaryText ist dieselbe Liste als Text zum Kopieren.
function summaryParts({ data, snapshot, byName, at }) {
  const start = snapshot.start ? berlin(snapshot.start) : null;
  const filled = byName && at ? (b => `${byName} am ${b.dm} um ${b.hm}`)(berlin(at)) : null;
  const counts = data.counts || [];
  const row = c => ({ label: c.label, value: `${c.n} ${c.unit}` });
  const flaschen = counts.filter(c => c.unit !== 'Stück').map(row);
  const d = data.diverse;
  if (d && (d.n || d.text)) flaschen.push({ label: `Diverse Getränke${d.text ? ` (${d.text})` : ''}`, value: `${d.n} Flaschen` });
  const times = data.times || [];
  const multiDay = new Set(times.map(t => t.day)).size > 1;
  let total = 0;
  const zeiten = times.map(t => {
    const min = hoursOf(t.day, t.arrive, t.leave);
    total += min;
    return { name: t.name, day: multiDay ? dayLabel(t.day) : null, from: t.arrive, to: t.leave, duration: fmtMinutes(min) };
  });
  const iss = data.issues || {};
  return {
    head: { name: snapshot.name, date: start ? `${start.wd} ${start.dm}${start.year}` : null, number: snapshot.number || null, filled },
    stueck: counts.filter(c => c.unit === 'Stück').map(row),
    flaschen,
    sonstige: (data.other || []).map(o => ({ label: o.label, value: o.qty || '' })),
    pauschal: [...(data.pauschal || [])],
    zeiten,
    total: times.length > 1 ? fmtMinutes(total) : null,
    issues: { any: !!iss.any, list: ISSUES.filter(i => (iss.list || []).includes(i.key)).map(i => i.label), text: iss.text || '' },
  };
}

function summaryText({ data, snapshot, byName, at }) {
  const lines = [];
  const start = snapshot.start ? berlin(snapshot.start) : null;
  lines.push([snapshot.name, start ? `${start.wd} ${start.dm}${start.year}` : null, snapshot.number ? `Rentman-Projekt ${snapshot.number}` : null].filter(Boolean).join(', '));
  if (byName && at) { const b = berlin(at); lines.push(`Ausgefüllt von ${byName} am ${b.dm} um ${b.hm}`); }
  lines.push('');
  const counts = data.counts || [];
  const fmt = c => `${c.label} ${c.n} ${c.unit}`;
  const mixed = counts.filter(c => c.unit === 'Stück').map(fmt);
  const drinks = counts.filter(c => c.unit !== 'Stück').map(fmt);
  const d = data.diverse;
  if (d && (d.n || d.text)) drinks.push(`Diverse Getränke ${d.n} Flaschen${d.text ? ` (${d.text})` : ''}`);
  const other = (data.other || []).map(o => (o.qty ? `${o.label} ${o.qty}` : o.label));
  if (!mixed.length && !drinks.length && !other.length) lines.push('Verbrauch: nichts eingetragen');
  if (mixed.length) lines.push(`Verbrauch: ${mixed.join(', ')}`);
  if (drinks.length) lines.push(`Getränke: ${drinks.join(', ')}`);
  if ((data.pauschal || []).length) lines.push(`Pauschal: ${data.pauschal.join(', ')}`);
  if (other.length) lines.push(`Sonstige Getränke: ${other.join(', ')}`);
  const times = data.times || [];
  if (!times.length) lines.push('Zeiten: keine');
  else {
    const multiDay = new Set(times.map(t => t.day)).size > 1;
    let total = 0;
    const parts = times.map(t => {
      const min = hoursOf(t.day, t.arrive, t.leave);
      total += min;
      return `${t.name}${multiDay ? ' ' + dayLabel(t.day) : ''} ${t.arrive} bis ${t.leave} (${fmtMinutes(min)})`;
    });
    if (times.length > 1) parts.push(`zusammen ${fmtMinutes(total)}`);
    lines.push(`Zeiten: ${parts.join(', ')}`);
  }
  const iss = data.issues || {};
  if (!iss.any) lines.push('Besonderheiten: keine');
  else {
    const labels = ISSUES.filter(i => (iss.list || []).includes(i.key)).map(i => i.label);
    lines.push(`Besonderheiten: ${labels.length ? labels.join(', ') : 'ja'}`);
  }
  if (iss.text) lines.push(`„${iss.text}“`);
  return lines.join('\n');
}

// Infos zu einem Event für die Startseiten: Kunde, Ort, Team (je Person erste bis letzte Einteilung) und die Namen der
// gebuchten Getränkegruppen, soweit schon aus Rentman gelesen. hasAccount nur für Admins.
function eventInfo(db, ev) {
  const crew = db.prepare(`SELECT a.crew_id crewId, COALESCE(c.name, 'Unbekannt') name, MIN(a.start) start, MAX(a.end) end,
      EXISTS (SELECT 1 FROM users u WHERE u.rentman_crew_id = a.crew_id AND u.left_at IS NULL) hasAccount
    FROM ea_assignments a LEFT JOIN ea_crew c ON c.id = a.crew_id WHERE a.project_id = ?
    GROUP BY a.crew_id ORDER BY MIN(a.start), c.name`).all(ev.project_id);
  let material = null;
  try {
    const m = JSON.parse(ev.material || 'null');
    // Nur die Namen der gebuchten Gruppen; Pauschalen (z. B. „Auftragspauschale“) sind keine Getränke und fallen weg.
    if (m && Array.isArray(m.groups)) material = m.groups.map(g => String(g.name)).filter(n => !/pauschal/i.test(n));
  } catch { material = null; }
  return {
    customer: ev.customer_name || null,
    location: ev.location_name || ev.location_address ? { name: ev.location_name || null, address: ev.location_address || null } : null,
    crew: crew.map(c => ({ name: c.name, start: c.start, end: c.end, hasAccount: c.hasAccount === 1, crewId: c.crewId })),
    material,
  };
}

// Admin-Startseite: bestätigte Events, die noch nicht vorbei sind und bis zum Ende des 7. Tages (Berliner Zeit) beginnen.
// Mit Status, Team (Einteilung, App-Konto ja/nein) und dem gebuchten Material, soweit schon aus Rentman gelesen.
function weekForAdmin(db, nowMs) {
  const last = addDays(berlin(nowMs).day, 7);
  const rows = db.prepare(`SELECT * FROM ea_events WHERE confirmed_seen = 1 AND cancelled = 0 AND gone = 0
    AND first_start IS NOT NULL AND last_end > ? ORDER BY first_start`).all(new Date(nowMs).toISOString());
  return rows.filter(ev => berlin(ev.first_start).day <= last).map(ev => {
    const info = eventInfo(db, ev);
    // Jede Schicht einzeln: Die Karte „Als Nächstes“ zeigt bei mehrtägigen Events nur Zeiten und Team des Tages.
    const shifts = db.prepare(`SELECT COALESCE(c.name, 'Unbekannt') name, a.start, a.end,
        EXISTS (SELECT 1 FROM users u WHERE u.rentman_crew_id = a.crew_id AND u.left_at IS NULL) hasAccount
      FROM ea_assignments a LEFT JOIN ea_crew c ON c.id = a.crew_id WHERE a.project_id = ? ORDER BY a.start, c.name`).all(ev.project_id);
    return { projectId: ev.project_id, number: ev.number, name: ev.name, status: ev.status_name,
      start: ev.first_start, end: ev.last_end, ...info, crew: info.crew.map(({ crewId, ...c }) => c),
      shifts: shifts.map(x => ({ name: x.name, start: x.start, end: x.end, hasAccount: x.hasAccount === 1 })) };
  });
}

module.exports = {
  MIXED, DRINKS, ISSUES, OVERDUE_MS, berlin, addDays, fieldsFor,
  eventsForUser, eventForUser, eventDetail, eventState, crewList, weekForAdmin,
  validateReport, hoursOf, fmtMinutes, submitReport, summaryText, summaryParts,
};

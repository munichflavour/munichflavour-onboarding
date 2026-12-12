// Crew-Planung aus Rentman lesen (nur GET über modules/catering/rentman.js). normalizeRentman ist rein und getestet,
// fetchCrewData holt die Rohdaten. Erwartete Endpunkte laut Rentman-Doku: /crew, /projectcrew (Einteilung einer
// Person in eine Funktion), /projectfunctions (Funktion mit Verweis aufs Projekt), /projects, /subprojects (Status),
// /statuses. diagnoseCrew zeigt im Live-Betrieb nur die Feldnamen, nie Werte.
const rentman = require('../catering/rentman');

const idOf = ref => (ref === null || ref === undefined ? null : String(ref).split('/').pop() || null);
const iso = v => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};
const crewName = c => (String(c.displayname || '').trim() || [c.firstname, c.lastname].map(v => String(v || '').trim()).filter(Boolean).join(' ')).trim();

function normalizeRentman({ crew = [], crewRows = [], functions = [], projects = [], subprojects = [], statuses = [] }) {
  const statusName = Object.fromEntries(statuses.map(s => [String(s.id), s.name]));
  const statusOf = {};
  for (const sp of subprojects) if (sp.project && sp.status) statusOf[idOf(sp.project)] = statusName[idOf(sp.status)] || null;
  const projectById = new Map(projects.map(p => [String(p.id), p]));
  const fnById = new Map(functions.map(f => [String(f.id), f]));
  const outCrew = crew.map(c => ({ id: String(c.id), name: crewName(c) || `Person ${c.id}`, email: c.email ? String(c.email).trim().toLowerCase() : null }));
  const outProjects = projects.map(p => ({ id: String(p.id), number: p.number === null || p.number === undefined ? null : String(p.number),
    name: String(p.name || '').trim() || `Projekt ${p.id}`, statusName: statusOf[String(p.id)] || null }));
  const assignments = [];
  for (const r of crewRows) {
    const crewId = idOf(r.crewmember);
    const fn = fnById.get(idOf(r.function));
    if (!crewId || !fn) continue;
    const projectId = idOf(fn.project);
    const p = projectById.get(projectId);
    if (!p) continue;
    // Zeiten: eigene, sonst die der Funktion, sonst die des Projekts.
    const pick = [[r.planperiod_start, r.planperiod_end], [fn.planperiod_start, fn.planperiod_end], [p.planperiod_start, p.planperiod_end]]
      .map(([a, b]) => [iso(a), iso(b)]).find(([a, b]) => a && b);
    if (!pick) continue;
    assignments.push({ projectId, crewId, start: pick[0], end: pick[1] });
  }
  return { crew: outCrew, projects: outProjects, assignments };
}

async function fetchRaw() {
  const [crew, crewRows, functions, projects, subprojects, statuses] = await Promise.all([
    rentman.getAll('/crew'),
    rentman.getAll('/projectcrew'),
    rentman.getAll('/projectfunctions'),
    rentman.getAll('/projects', { fields: 'id,number,name,planperiod_start,planperiod_end' }),
    rentman.getAll('/subprojects', { fields: 'id,project,status' }),
    rentman.getAll('/statuses'),
  ]);
  return { crew, crewRows, functions, projects, subprojects, statuses };
}

async function fetchCrewData() {
  return normalizeRentman(await fetchRaw());
}

// Für die Prüfung im Live-Betrieb: Anzahl und Feldnamen je Abfrage, keine Werte.
async function diagnoseCrew() {
  const raw = await fetchRaw();
  const out = {};
  for (const [k, rows] of Object.entries(raw)) out[k] = { count: rows.length, fields: rows[0] ? Object.keys(rows[0]).sort() : [] };
  const n = normalizeRentman(raw);
  out.ergebnis = { personen: n.crew.length, projekte: n.projects.length, einteilungen: n.assignments.length,
    bestaetigt: n.projects.filter(p => /best[aä]tigt|confirmed/i.test(p.statusName || '')).length,
    status: [...new Set(n.projects.map(p => p.statusName).filter(Boolean))].sort() };
  return out;
}

module.exports = { normalizeRentman, fetchCrewData, diagnoseCrew };

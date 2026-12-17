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
    name: String(p.name || '').trim() || `Projekt ${p.id}`, statusName: statusOf[String(p.id)] || null,
    customerId: idOf(p.customer), locationId: idOf(p.location) }));
  const assignments = [];
  for (const r of crewRows) {
    // Planungsentwurf (in Rentman für die Crew unsichtbar) ist noch keine Einteilung. Ohne Angabe gilt sie als sichtbar.
    if (r.visible === false) continue;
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
    // Funktion und Bemerkung für die Crew (eigene, sonst die der Funktion). remark_planner ist nur für Planer und wird nie gelesen.
    const txtOrNull = v => (String(v === null || v === undefined ? '' : v).trim() || null);
    assignments.push({ projectId, crewId, start: pick[0], end: pick[1],
      functionName: txtOrNull(fn.name), remark: txtOrNull(r.remark) || txtOrNull(fn.remark_crew) });
  }
  return { crew: outCrew, projects: outProjects, assignments };
}

// ---- Material eines Projekts: welche Getränke gab es? ----
// Erkennung wie im Kartengenerator (tools/cocktailkarte/cocktailkarte.py). Eine Gruppe gilt als gebucht, wenn sie oben
// eine Zeile mit Menge über 0 hat. Arten: flaschen (Gruppe „Getränke“, jeder Artikel einzeln, Abrechnung nach Verbrauch),
// gesamt (Cocktails, Smoothies, Shakes, Hot Drinks, Tee usw.: eine Gesamtzahl je Gruppe), pauschal (Kaffee: nicht zählen).
const plain = t => String(t || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const GRUPPE_ESSEN = /^catering\b/i;
const GRUPPE_DRINKS = /cocktail|longdrink|aperitif|\bdrinks?\b|smoothie|matcha|shake|shot|slush|limonade|spritz|bowle/i;
const GRUPPE_HEISS = /^(hot\s*drinks?|hei(ß|ss)getränke?|te[ea]\b|tee\b)/i;
const GRUPPE_KAFFEE = /^(kaffee|coffee)/i;
const GRUPPE_FLASCHEN = /getr[aä]nke|softdrink|\bbier|\bwein|weine\b|sekt|prosecco|wasser/i;
// „Pauschale“ im Namen von Gruppe oder Artikel: wird pauschal abgerechnet, die Crew zählt nichts.
const PAUSCHAL = /pauschal/i;
// Fassung des gespeicherten Materials: 2 = mit Pauschal-Erkennung, 3 = Hot Drinks und Tee gezählt (mit Mindest- und
// Höchstmenge verkauft). Älteres Material liest sync.js einmal neu.
const MATERIAL_V = 3;
// „-optional-“ vorn oder hinten fällt weg (z. B. „Optional - Getränke“, „Smoothies -optional-“).
const groupLabel = name => plain(name).replace(/\s*-?\s*optional\s*-?\s*$/i, '').replace(/^\s*-?\s*optional\s*-?\s*/i, '').trim();
// Reihenfolge zählt: Essen nie; Hot Drinks/Tee gezählt; Cocktails & Co. vor Kaffee (Kaffee-Cocktails werden gezählt).
function groupKind(name) {
  if (GRUPPE_ESSEN.test(name)) return null;
  if (PAUSCHAL.test(name)) return 'pauschal';
  if (GRUPPE_HEISS.test(name)) return 'gesamt';
  if (GRUPPE_DRINKS.test(name)) return 'gesamt';
  if (GRUPPE_KAFFEE.test(name)) return 'pauschal';
  if (GRUPPE_FLASCHEN.test(name)) return 'flaschen';
  return null;
}

function normalizeMaterial(rows = [], groups = []) {
  const all = [], out = [];
  for (const g of groups) {
    const url = `/projectequipmentgroup/${g.id}`;
    const name = groupLabel(g.name);
    let kind = groupKind(name);
    const blocks = rows.filter(r => !r.parent && r.equipment_group === url && (Number(r.quantity) || 0) > 0);
    // Eine Drinkgruppe, in der nur Pauschalen gebucht sind (z. B. „Cocktail Pauschale“), wird nicht gezählt.
    if (kind === 'gesamt' && blocks.length && blocks.every(b => PAUSCHAL.test(plain(b.name)))) kind = 'pauschal';
    all.push({ name, kind, booked: blocks.length > 0 });
    if (!kind || !blocks.length) continue;
    const items = [], pauschal = [];
    if (kind === 'flaschen') {
      const seen = new Set();
      const keep = (list, n) => { if (n && !seen.has(n.toLowerCase())) { seen.add(n.toLowerCase()); list.push(n); } };
      for (const b of blocks) {
        // Ein pauschaler Block zählt als Ganzes nicht, auch nicht die Artikel darunter.
        if (PAUSCHAL.test(plain(b.name))) { keep(pauschal, plain(b.name)); continue; }
        const children = rows.filter(r => r.parent === `/projectequipment/${b.id}`);
        for (const r of children.length ? children : [b]) {
          const n = plain(r.name);
          keep(PAUSCHAL.test(n) ? pauschal : items, n);
        }
      }
    }
    out.push(pauschal.length ? { name, kind, items, pauschal } : { name, kind, items });
  }
  return { v: MATERIAL_V, groups: out, all };
}

async function fetchMaterial(projectId) {
  if (!/^\d+$/.test(String(projectId))) throw new Error('Projekt-ID muss eine Zahl sein');
  const [rows, groups] = await Promise.all([
    rentman.getAll(`/projects/${projectId}/projectequipment`),
    rentman.getAll(`/projects/${projectId}/projectequipmentgroup`),
  ]);
  return normalizeMaterial(rows, groups);
}

async function fetchRaw() {
  const [crew, crewRows, functions, projects, subprojects, statuses] = await Promise.all([
    rentman.getAll('/crew'),
    rentman.getAll('/projectcrew'),
    rentman.getAll('/projectfunctions'),
    rentman.getAll('/projects', { fields: 'id,number,name,planperiod_start,planperiod_end,customer,location' }),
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

// ---- Kunde und Ort: ein Kontakt aus Rentman ----
// Name wie in Rentman angezeigt; Anschrift aus der Besuchsanschrift, wenn Straße oder Ort gefüllt sind, sonst Postanschrift.
const txt = v => String(v === null || v === undefined ? '' : v).trim();
function normalizeContact(c) {
  if (!c) return null;
  const name = txt(c.displayname) || txt(c.name) || [txt(c.firstname), txt(c.surname || c.lastname)].filter(Boolean).join(' ');
  const p = txt(c.visit_street) || txt(c.visit_city) ? 'visit' : 'mailing';
  const street = [txt(c[`${p}_street`]), txt(c[`${p}_number`])].filter(Boolean).join(' ');
  const city = [txt(c[`${p}_postalcode`]), txt(c[`${p}_city`])].filter(Boolean).join(' ');
  return { name: name || null, address: [street, city].filter(Boolean).join(', ') || null };
}
async function fetchContact(id) {
  return normalizeContact((await rentman.get(`/contacts/${encodeURIComponent(id)}`)).data);
}

module.exports = { normalizeContact, fetchContact, normalizeRentman, fetchCrewData, diagnoseCrew, normalizeMaterial, fetchMaterial, MATERIAL_V };

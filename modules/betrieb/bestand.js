// Bestandsaufnahme der Rentman-Daten (Phase 0 der Rentman-Ablösung): Welche Listen gibt es, wie viele Einträge,
// welche Felder sind wirklich gefüllt? Nur lesend (get aus modules/catering/rentman.js).
// Der Bericht soll keine Namen und keine Beträge enthalten: Zu jedem Feld stehen nur Füllgrad und Art. Werte gibt es
// ausschließlich für die hier freigegebenen Felder (values: Status, Arten, Gruppen), und auch dort nur, wenn derselbe
// Text mindestens MIN_COUNT-mal vorkommt (ein einmal getippter Name bleibt so draußen) und mit ersetzten Ziffernfolgen.
// Nummern nur als Muster (pattern: Ziffern werden 9, Buchstaben A), Datumsfelder nur als Zeitraum in Monaten, bei
// Personenlisten (personen) nur für Anlage und Änderung (kein Geburtsmonat). Zusatzfelder (custom) werden einzeln
// gezählt, immer ohne Werte. Die Freigaben stehen zur Kontrolle noch einmal in test/betrieb-bestand.test.js.
const PAGE = 300;
const MAX_VALUES = 30;
const MAX_PATTERNS = 10;
const MAX_VALUE_CHARS = 40;
const MIN_COUNT = 3;
const RANGE_PERSONEN = new Set(['created', 'modified']);

// minCount: 1 nur für Listen, die das Büro selbst als Auswahl angelegt hat (jede Zeile gibt es dort nur einmal).
const ENDPOINTS = [
  { path: '/contacts', values: ['type', 'country'], personen: true },
  { path: '/contactpersons', personen: true },
  { path: '/equipment', values: ['type', 'rental_sales', 'unit'] },
  { path: '/equipmentsetscontent' },
  { path: '/projects', pattern: ['number'] },
  { path: '/subprojects' },
  { path: '/statuses', values: ['name'], minCount: 1 },
  { path: '/projecttypes', values: ['name'], minCount: 1 },
  { path: '/projectequipmentgroup' },
  { path: '/projectequipment' },
  { path: '/projectfunctions', values: ['name'] },
  { path: '/projectcrew' },
  { path: '/crew', personen: true },
  { path: '/timeregistration' },
  { path: '/crewavailability' },
  { path: '/quotes', pattern: ['number'] },
  { path: '/invoices', pattern: ['number'] },
  { path: '/invoicelines' },
  { path: '/taxclasses', values: ['name'], minCount: 1 },
  { path: '/folders' },
  { path: '/stockmovements' },
  { path: '/serialnumbers' },
  { path: '/vehicles' },
  { path: '/projectvehicles' },
];

// Eigene Meldungen, die der Entwickler lesen darf (nie Adresse, Token oder Inhalt einer Anfrage).
class BestandError extends Error {}
const ABGELEHNT = 'Rentman hat den Zugang abgelehnt.';
const AUSFALL = 'Rentman antwortet gerade nicht. Bitte später erneut versuchen.';
const LEER = 'Rentman hat keine Liste geliefert. Bitte später erneut versuchen.';

const isFilled = v => {
  if (v === null || v === undefined || v === '') return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === 'object') return Object.values(v).some(isFilled);
  return true;
};
const DATE = /^(19|20)\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])([T ]\d{2}:\d{2}.*)?$/;
const kindOf = v => {
  if (Array.isArray(v)) return 'liste';
  if (typeof v === 'object') return 'objekt';
  if (typeof v === 'boolean') return 'ja/nein';
  if (typeof v === 'number') return 'zahl';
  if (/^\/[a-z_]+\/\d+$/i.test(v)) return 'verweis';
  if (DATE.test(v)) return 'datum';
  return 'text';
};
const clean = v => String(v).replace(/\s+/g, ' ').trim();
// Freigegebene Werte bleiben kurz. Was wie eine E-Mail-Adresse aussieht, wird nie gezeigt; ab vier Ziffern in Folge
// (auch mit Leerzeichen, Punkt, Komma, Schrägstrich oder Bindestrich dazwischen) stehen nur noch Neunen da.
const shownValue = (s) => {
  if (s.includes('@')) return '(ausgeblendet)';
  const masked = s.replace(/\d(?:[ .,/-]?\d){3,}/g, m => m.replace(/\d/g, '9'));
  return masked.length > MAX_VALUE_CHARS ? masked.slice(0, MAX_VALUE_CHARS - 1) + '…' : masked;
};
const patternOf = v => String(v).replace(/\p{N}/gu, '9').replace(/\p{L}/gu, 'A').slice(0, MAX_VALUE_CHARS);
const top = (entries, max, key) => entries
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'))
  .slice(0, max).map(([k, anzahl]) => ({ [key]: k, anzahl }));

// Sammelt seitenweise, ohne die Zeilen zu behalten (Projektmaterial kann sehr viele Zeilen haben).
function createProfiler({ values = [], pattern = [], minCount = MIN_COUNT, personen = false } = {}) {
  const fields = new Map();
  let count = 0;
  // nested: Zusatzfeld unterhalb von custom. Dort gibt es nie Werte, Muster oder Zeiträume.
  const entry = (name, nested) => {
    if (!fields.has(name)) {
      fields.set(name, { filled: 0, kinds: new Set(), values: !nested && values.includes(name) ? new Map() : null,
        patterns: !nested && pattern.includes(name) ? new Map() : null,
        ranged: !nested && (!personen || RANGE_PERSONEN.has(name)), min: null, max: null });
    }
    return fields.get(name);
  };
  function note(name, v, nested) {
    const f = entry(name, nested);
    if (!isFilled(v)) return;
    f.filled += 1;
    const kind = kindOf(v);
    f.kinds.add(kind);
    if (kind === 'datum' && f.ranged) {
      const month = v.slice(0, 7);
      if (!f.min || month < f.min) f.min = month;
      if (!f.max || month > f.max) f.max = month;
    }
    const scalar = kind !== 'liste' && kind !== 'objekt';
    if (f.values && scalar) { const k = clean(v); f.values.set(k, (f.values.get(k) || 0) + 1); }
    if (f.patterns && scalar) { const k = patternOf(v); f.patterns.set(k, (f.patterns.get(k) || 0) + 1); }
  }
  function add(rows) {
    for (const row of rows || []) {
      if (!row || typeof row !== 'object') continue;
      count += 1;
      for (const [name, v] of Object.entries(row)) {
        note(name, v, false);
        if (name === 'custom' && v && typeof v === 'object' && !Array.isArray(v)) {
          for (const [key, inner] of Object.entries(v)) note(`custom.${key}`, inner, true);
        }
      }
    }
  }
  function result() {
    return {
      count,
      fields: [...fields.entries()].map(([name, f]) => {
        const kind = f.kinds.size === 0 ? 'leer' : f.kinds.size === 1 ? [...f.kinds][0] : 'gemischt';
        const out = { name, filled: f.filled, pct: count ? Math.round((f.filled / count) * 100) : 0, kind };
        if (f.values) {
          // Gezählt wird der ungekürzte Text; gezeigt nur, was oft genug vorkommt, gekürzt und ohne Ziffernfolgen.
          const often = [...f.values.entries()].filter(([, n]) => n >= minCount);
          out.values = top(often, MAX_VALUES, 'wert').map(v => ({ wert: shownValue(v.wert), anzahl: v.anzahl }));
          out.verschiedene = f.values.size;
        }
        if (f.patterns) out.patterns = top([...f.patterns.entries()], MAX_PATTERNS, 'muster');
        if (kind === 'datum' && f.min) out.range = [f.min, f.max];
        return out;
      }),
    };
  }
  return { add, result };
}

function profile(rows, opts) {
  const p = createProfiler(opts);
  p.add(rows);
  return p.result();
}

const statusOf = (err) => {
  const s = err && err.status;
  return Number.isInteger(s) && s >= 100 && s <= 599 ? s : null;
};

// Liest alle Endpunkte nacheinander. 404: die Liste gibt es in diesem Rentman-Konto nicht. 401 (und 403, bevor etwas
// gelesen wurde): Abbruch.
// Andere Fehler stehen beim Endpunkt, der Rest läuft weiter. Antwortet Rentman aber gar nicht (keine Antwort, 429,
// 5xx) schon bei der ersten Liste oder dreimal in Folge, endet der Lauf mit einer Meldung: Ein Ausfall soll weder
// über eine Stunde dauern noch einen brauchbaren Bericht ersetzen. max begrenzt die Zeilen je Endpunkt.
async function runBestand({ get, max = 30000, endpoints = ENDPOINTS, now = () => new Date().toISOString(), onProgress } = {}) {
  const out = [];
  let reihe = 0;
  for (const ep of endpoints) {
    if (onProgress) onProgress(ep.path);
    const profiler = createProfiler(ep);
    let read = 0, cut = false, failure = null;
    try {
      for (let offset = 0; ; offset += PAGE) {
        const body = await get(ep.path, { limit: PAGE, offset });
        const data = (body && Array.isArray(body.data) ? body.data : []);
        const room = max - read;
        profiler.add(data.length > room ? data.slice(0, room) : data);
        read += Math.min(data.length, room);
        if (data.length > room) { cut = true; break; }
        if (data.length < PAGE) break;
        if (read >= max) {
          // Obergrenze genau erreicht: nachsehen, ob es noch mehr gibt, damit „abgeschnitten“ stimmt.
          const more = await get(ep.path, { limit: 1, offset: read });
          cut = !!(more && Array.isArray(more.data) && more.data.length);
          break;
        }
      }
    } catch (err) {
      const status = statusOf(err);
      // 401: der Schlüssel gilt nicht. 403 ganz am Anfang ebenso; nach einer gelesenen Liste heißt 403 nur, dass
      // diese eine Liste für das Konto gesperrt ist (sie steht dann als Fehler im Bericht).
      if (status === 401 || (status === 403 && !out.some(e => e.status === 'ok'))) throw new BestandError(ABGELEHNT);
      failure = status === 404 ? { status: 'nicht verfügbar' } : { status: 'fehler', fehler: status ? `Fehler ${status}` : 'nicht erreichbar' };
      const ausfall = status === null || status === 429 || status >= 500;
      reihe = ausfall ? reihe + 1 : 0;
      if (ausfall && (reihe >= 3 || !out.some(e => e.status === 'ok'))) throw new BestandError(AUSFALL);
    }
    if (failure) out.push({ path: ep.path, ...failure });
    else {
      reihe = 0;
      out.push({ path: ep.path, status: 'ok', ...profiler.result(), ...(cut ? { abgeschnitten: true } : {}) });
    }
  }
  if (!out.some(e => e.status === 'ok')) throw new BestandError(LEER);
  return { at: now(), endpoints: out };
}

const deDate = iso => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

// Klartext zum Kopieren (für die Besprechung des Berichts).
function reportText(report) {
  if (!report) return '';
  const lines = [`Bestandsaufnahme Rentman vom ${deDate(report.at)}`, ''];
  for (const ep of report.endpoints || []) {
    if (ep.status !== 'ok') {
      lines.push(`${ep.path}: ${ep.status}${ep.fehler ? ` (${ep.fehler})` : ''}`, '');
      continue;
    }
    lines.push(`${ep.path}: ${ep.count} Datensätze${ep.abgeschnitten ? ' (mehr vorhanden, nur diese gelesen)' : ''}`);
    for (const f of ep.fields) {
      let line = `  ${f.name}: ${f.pct} % ${f.kind}`;
      if (f.values && f.values.length) {
        line += `, Werte: ${f.values.map(v => `${v.wert} (${v.anzahl})`).join(', ')}`;
        if (f.verschiedene > f.values.length) line += `, und ${f.verschiedene - f.values.length} weitere`;
      }
      if (f.patterns && f.patterns.length) line += `, Muster: ${f.patterns.map(p => `${p.muster} (${p.anzahl})`).join(', ')}`;
      if (f.range) line += `, ${f.range[0]} bis ${f.range[1]}`;
      lines.push(line);
    }
    lines.push('');
  }
  return lines.join('\n').trimEnd() + '\n';
}

module.exports = { ENDPOINTS, BestandError, profile, createProfiler, runBestand, reportText };

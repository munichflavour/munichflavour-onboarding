// Bestandsaufnahme der Rentman-Daten (Phase 0 der Rentman-Ablösung): Welche Listen gibt es, wie viele Einträge,
// welche Felder sind wirklich gefüllt? Nur lesend (get aus modules/catering/rentman.js).
// Der Bericht enthält keine Namen und keine Beträge: Zu jedem Feld stehen nur Füllgrad und Art. Werte gibt es
// ausschließlich für die hier freigegebenen Felder (values: Status, Arten, Gruppen), Nummern nur als Muster
// (pattern: Ziffern werden 9, Buchstaben A), Datumsfelder nur als Zeitraum in Monaten.
const PAGE = 300;
const MAX_VALUES = 30;
const MAX_PATTERNS = 10;
const MAX_VALUE_CHARS = 40;

const ENDPOINTS = [
  { path: '/contacts', values: ['type', 'country'] },
  { path: '/contactpersons' },
  { path: '/equipment', values: ['type', 'rental_sales', 'unit'] },
  { path: '/equipmentsetscontent' },
  { path: '/projects', pattern: ['number'] },
  { path: '/subprojects' },
  { path: '/statuses', values: ['name'] },
  { path: '/projecttypes', values: ['name'] },
  { path: '/projectequipmentgroup' },
  { path: '/projectequipment' },
  { path: '/projectfunctions', values: ['name'] },
  { path: '/projectcrew' },
  { path: '/crew' },
  { path: '/timeregistration' },
  { path: '/crewavailability' },
  { path: '/quotes', pattern: ['number'] },
  { path: '/invoices', pattern: ['number'] },
  { path: '/invoicelines' },
  { path: '/taxclasses', values: ['name'] },
  { path: '/folders', values: ['name'] },
  { path: '/stockmovements' },
  { path: '/serialnumbers' },
  { path: '/vehicles' },
  { path: '/projectvehicles' },
];

const isFilled = v => {
  if (v === null || v === undefined || v === '') return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === 'object') return Object.keys(v).length > 0;
  return true;
};
const kindOf = v => {
  if (Array.isArray(v)) return 'liste';
  if (typeof v === 'object') return 'objekt';
  if (typeof v === 'boolean') return 'ja/nein';
  if (typeof v === 'number') return 'zahl';
  if (/^\/[a-z_]+\/\d+$/i.test(v)) return 'verweis';
  if (/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}.*)?$/.test(v)) return 'datum';
  return 'text';
};
// Freigegebene Werte bleiben kurz; alles, was wie eine E-Mail-Adresse aussieht, wird nie gezeigt.
const shownValue = v => {
  const s = String(v).replace(/\s+/g, ' ').trim();
  if (s.includes('@')) return '(ausgeblendet)';
  return s.length > MAX_VALUE_CHARS ? s.slice(0, MAX_VALUE_CHARS - 1) + '…' : s;
};
const patternOf = v => String(v).replace(/\p{N}/gu, '9').replace(/\p{L}/gu, 'A').slice(0, MAX_VALUE_CHARS);
const top = (map, max, key) => [...map.entries()]
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'))
  .slice(0, max).map(([k, anzahl]) => ({ [key]: k, anzahl }));

// Sammelt seitenweise, ohne die Zeilen zu behalten (Projektmaterial kann sehr viele Zeilen haben).
function createProfiler({ values = [], pattern = [] } = {}) {
  const fields = new Map();
  let count = 0;
  const entry = name => {
    if (!fields.has(name)) {
      fields.set(name, { filled: 0, kinds: new Set(), values: values.includes(name) ? new Map() : null,
        patterns: pattern.includes(name) ? new Map() : null, min: null, max: null });
    }
    return fields.get(name);
  };
  function add(rows) {
    for (const row of rows || []) {
      if (!row || typeof row !== 'object') continue;
      count += 1;
      for (const [name, v] of Object.entries(row)) {
        const f = entry(name);
        if (!isFilled(v)) continue;
        f.filled += 1;
        const kind = kindOf(v);
        f.kinds.add(kind);
        if (kind === 'datum') {
          const month = v.slice(0, 7);
          if (!f.min || month < f.min) f.min = month;
          if (!f.max || month > f.max) f.max = month;
        }
        const scalar = kind !== 'liste' && kind !== 'objekt';
        if (f.values && scalar) { const k = shownValue(v); f.values.set(k, (f.values.get(k) || 0) + 1); }
        if (f.patterns && scalar) { const k = patternOf(v); f.patterns.set(k, (f.patterns.get(k) || 0) + 1); }
      }
    }
  }
  function result() {
    return {
      count,
      fields: [...fields.entries()].map(([name, f]) => {
        const kind = f.kinds.size === 0 ? 'leer' : f.kinds.size === 1 ? [...f.kinds][0] : 'gemischt';
        const out = { name, filled: f.filled, pct: count ? Math.round((f.filled / count) * 100) : 0, kind };
        if (f.values) { out.values = top(f.values, MAX_VALUES, 'wert'); out.verschiedene = f.values.size; }
        if (f.patterns) out.patterns = top(f.patterns, MAX_PATTERNS, 'muster');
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

// Liest alle Endpunkte nacheinander. 404: die Liste gibt es in diesem Rentman-Konto nicht. 401/403: Abbruch.
// Andere Fehler stehen beim Endpunkt, der Rest läuft weiter. max begrenzt die Zeilen je Endpunkt.
async function runBestand({ get, max = 30000, endpoints = ENDPOINTS, now = () => new Date().toISOString(), onProgress } = {}) {
  const out = [];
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
      const status = err && err.status;
      if (status === 401 || status === 403) throw new Error('Rentman hat den Zugang abgelehnt.');
      failure = status === 404 ? { status: 'nicht verfügbar' } : { status: 'fehler', fehler: status ? `Fehler ${status}` : 'nicht erreichbar' };
    }
    if (failure) out.push({ path: ep.path, ...failure });
    else out.push({ path: ep.path, status: 'ok', ...profiler.result(), ...(cut ? { abgeschnitten: true } : {}) });
  }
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

module.exports = { ENDPOINTS, profile, createProfiler, runBestand, reportText };

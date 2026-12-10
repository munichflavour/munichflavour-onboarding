'use strict';

// Reine Funktionen: Netlify-Meldung auslesen und Vorschläge für das Rentman-Projekt machen.
// Nichts hier greift auf Datenbank oder Netzwerk zu und nichts wirft bei unerwarteten Daten.

const MAX_VALUE = 5000;
const MAX_FIELDS = 60;
const SKIP_KEYS = new Set(['ip', 'user_agent', 'referrer']);

function toText(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(toText).filter(Boolean).join(', ');
  if (typeof v === 'object') {
    try { return JSON.stringify(v); } catch { return ''; }
  }
  return String(v);
}

function parseNetlifyPayload(body) {
  const b = body && typeof body === 'object' ? body : {};
  const raw = [];
  if (Array.isArray(b.ordered_human_fields)) {
    for (const f of b.ordered_human_fields) {
      if (!f || typeof f !== 'object') continue;
      const key = toText(f.name);
      raw.push({ key, label: toText(f.title) || key, value: toText(f.value) });
    }
  } else if (b.data && typeof b.data === 'object') {
    for (const [key, value] of Object.entries(b.data)) {
      raw.push({ key, label: key, value: toText(value) });
    }
  }
  const fields = raw
    .filter((f) => !SKIP_KEYS.has(f.key.toLowerCase()))
    .slice(0, MAX_FIELDS)
    .map((f) => ({ key: f.key, label: f.label, value: f.value.slice(0, MAX_VALUE) }));
  const created = typeof b.created_at === 'string' && !Number.isNaN(Date.parse(b.created_at))
    ? b.created_at : new Date().toISOString();
  return {
    netlifyId: toText(b.id),
    formName: toText(b.form_name),
    receivedAt: created,
    fields,
  };
}

function normLabel(label) {
  return String(label || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// Bezeichnung (klein, Leerzeichen vereinheitlicht) -> Feld in normalize()
const LABELS = {
  'name': 'name', 'name oder firma': 'name',
  'email': 'email', 'e mail': 'email', 'e-mail': 'email',
  'telefon': 'telefon',
  'datum': 'datumText',
  'uhrzeit': 'uhrzeit',
  'gäste': 'gaeste', 'gaeste': 'gaeste',
  'anlass': 'anlass',
  'straße und hausnummer': 'strasseHausnr', 'strasse und hausnummer': 'strasseHausnr',
  'plz': 'plz',
  'ort': 'ort',
  'veranstaltungsadresse': 'adresseFreitext',
  'bar': 'bars',
  'getränke': 'getraenke', 'getraenke': 'getraenke',
  'branding': 'branding',
  'nachricht': 'nachricht',
  'aufmerksam durch': 'aufmerksamDurch',
  'sprache': 'sprache',
};

function cleanValue(v) {
  const t = String(v == null ? '' : v).trim();
  return t === '–' || t === '-' ? '' : t;
}

function splitMulti(v) {
  return v.split(',').map((s) => s.trim()).filter(Boolean);
}

function normalize(fields) {
  const out = {
    name: '', email: '', telefon: '', datumText: '', uhrzeit: '', gaeste: null, anlass: '',
    strasseHausnr: '', plz: '', ort: '', adresseFreitext: '', bars: [], getraenke: [],
    branding: '', nachricht: '', aufmerksamDurch: '', sprache: '', weitere: [],
  };
  for (const f of Array.isArray(fields) ? fields : []) {
    if (!f) continue;
    const label = normLabel(f.label);
    const value = cleanValue(f.value);
    if (label === 'subject') continue;
    const target = LABELS[label];
    if (!target) {
      if (value) out.weitere.push({ label: String(f.label || '').trim(), value });
      continue;
    }
    if (!value) continue;
    if (target === 'bars' || target === 'getraenke') out[target].push(...splitMulti(value));
    else if (target === 'gaeste') {
      // Tausenderpunkte verstehen („ca. 1.000“), bei Spannen („150-200“) zählt die erste Zahl.
      const m = value.match(/\d{1,3}(?:\.\d{3})+(?![\d.])|\d+/);
      out.gaeste = m ? parseInt(m[0].replace(/\./g, ''), 10) : null;
    } else if (!out[target]) out[target] = value;
  }
  return out;
}

function isoDate(d, m, y) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseDateRange(text) {
  text = String(text == null ? '' : text);
  // Kurzform „12.-13.6.2027“: Tag, Bindestrich, Tag.Monat.Jahr
  const kurz = text.match(/(?<![\d.])(\d{1,2})\.\s*[-–]\s*(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (kurz) {
    const start = isoDate(+kurz[1], +kurz[3], +kurz[4]);
    const end = isoDate(+kurz[2], +kurz[3], +kurz[4]);
    if (start) return { start, end };
  }
  // Start ohne Jahr „12.6. - 13.6.2027“: Jahr vom Enddatum, über Silvester ein Jahr früher.
  const ohneJahr = text.match(/(?<![\d.])(\d{1,2})\.(\d{1,2})\.\s*[-–]\s*(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (ohneJahr) {
    const [, d1, m1, d2, m2, y] = ohneJahr.map(Number);
    const end = isoDate(d2, m2, y);
    const start = isoDate(d1, m1, y) && end && isoDate(d1, m1, y) > end ? isoDate(d1, m1, y - 1) : isoDate(d1, m1, y);
    if (start && end) return { start, end };
  }
  const found = [];
  const re = /(\d{1,2})\.(\d{1,2})\.(\d{4})|(\d{4})-(\d{2})-(\d{2})/g;
  let m;
  while ((m = re.exec(String(text == null ? '' : text))) && found.length < 2) {
    found.push(m[1] ? isoDate(+m[1], +m[2], +m[3]) : isoDate(+m[6], +m[5], +m[4]));
  }
  const start = found[0] || null;
  if (!start) return { start: null, end: null };
  return { start, end: found[1] || null };
}

function splitStreet(text) {
  const t = String(text == null ? '' : text).trim();
  const m = t.match(/^(.*?\S)\s+(\d+\s*[a-zA-Z]?(?:\s*[-–/]\s*\d+\s*[a-zA-Z]?)?)$/);
  if (!m) return { strasse: t, hausnummer: '' };
  return { strasse: m[1], hausnummer: m[2] };
}

const COMPANY_RE = /(^|[\s,(])(gmbh|mbh|ag|kg|ohg|gbr|ug|se|kgaa|b\.?\s?v\.?|e\.?\s?v\.?|ltd\.?|llc|inc\.?|co\.?|corp\.?|s\.?a\.?r\.?l\.?|stiftung)([\s,.)]|$)/i;

function guessKind(name) {
  return COMPANY_RE.test(String(name || '')) ? 'company' : 'private';
}

// „Firma GmbH, Anna Muster“ (auch umgekehrt, mit ; / oder Gedankenstrich mit Leerzeichen):
// genau zwei Teile, genau einer davon sieht nach Firma aus. Sonst null.
function splitFirmaPerson(name) {
  const parts = String(name || '').trim().split(/\s*[,;/]\s*|\s+[-–]\s+/);
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [a, b] = parts.map(t => t.replace(/\s+/g, ' ').trim());
  const fa = guessKind(a) === 'company', fb = guessKind(b) === 'company';
  if (fa === fb) return null;
  return fa ? { firma: a, person: b } : { firma: b, person: a };
}

// Text für die Projektnotiz in Rentman, im Aufbau der Vorlagen-Notiz. Rentman lässt Notizen über die API
// nicht schreiben, der Admin kopiert den Text. Leere Angaben entfallen, die Überschriften bleiben.
function noteText(n) {
  const ort = n.strasseHausnr ? [n.strasseHausnr, [n.plz, n.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')
    : n.adresseFreitext || [n.plz, n.ort].filter(Boolean).join(' ');
  const hinweise = [
    n.bars.length ? `Bar: ${n.bars.join(', ')}` : '',
    n.getraenke.length ? `Getränke: ${n.getraenke.join(', ')}` : '',
    n.branding ? `Branding: ${n.branding}` : '',
    ...n.weitere.map(w => `${w.label}: ${w.value}`),
  ];
  if (n.nachricht) hinweise.push('Nachricht des Kunden:', n.nachricht.replace(/\r\n?/g, '\n'));
  const teil = (titel, zeilen) => [titel, ...zeilen.filter(Boolean)].join('\n');
  return [
    teil('Personenanzahl ca.', [n.gaeste != null ? String(n.gaeste) : '']),
    teil('Event', [n.anlass, [n.datumText, n.uhrzeit].filter(Boolean).join(', '), ort]),
    teil('Hinweise', hinweise),
  ].join('\n\n');
}

function splitPersonName(name) {
  const t = String(name || '').trim().replace(/\s+/g, ' ');
  const i = t.lastIndexOf(' ');
  if (i < 0) return { vorname: '', nachname: t };
  return { vorname: t.slice(0, i), nachname: t.slice(i + 1) };
}

function suggestProjectName(kunde, anlass) {
  const k = String(kunde || '').trim();
  const a = String(anlass || '').trim();
  return k && a ? `${k} - ${a}` : k || a;
}

// Einzige Stelle, die Bar-Angaben aus dem Formular den Rentman-Vorlagen zuordnet.
const BAR_TEMPLATES = {
  'schwarze bar': 'Schwarze Bar',
  'wohnbar': 'WohnBar',
  'holzbar urban': 'HolzBar urban',
  'holzbar rustikal': (gaeste) => (gaeste == null ? null : gaeste >= 100 ? 'HolzBar groß' : 'HolzBar klein'),
};

function key(s) {
  return String(s || '').toLowerCase().replace(/\s+/g, '');
}

function suggestTemplate({ bars, getraenke, gaeste } = {}, templates) {
  const list = Array.isArray(templates) ? templates : [];
  const byName = (name) => {
    if (!name) return null;
    const hit = list.find((t) => key(t && t.name) === key(name));
    return hit ? hit.id : null;
  };
  const b = Array.isArray(bars) ? bars : [];
  if (b.length > 1) return null;
  if (b.length === 1) {
    const entry = Object.entries(BAR_TEMPLATES).find(([k]) => key(k) === key(b[0]));
    if (!entry) return byName(b[0]);
    const target = typeof entry[1] === 'function' ? entry[1](gaeste) : entry[1];
    return byName(target);
  }
  const g = Array.isArray(getraenke) ? getraenke : [];
  return g.some((x) => key(x) === 'kaffee') ? byName('Kaffee') : null;
}

module.exports = {
  parseNetlifyPayload, normalize, parseDateRange, splitStreet, guessKind,
  splitPersonName, splitFirmaPerson, noteText, suggestProjectName, suggestTemplate, BAR_TEMPLATES,
};

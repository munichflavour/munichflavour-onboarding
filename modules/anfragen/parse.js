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
  'veranstaltungsadresse': 'adresseFreitext', 'veranstaltungsort': 'veranstaltungsort',
  'bar': 'bars',
  'getränke': 'getraenke', 'getraenke': 'getraenke',
  'branding': 'branding',
  'nachricht': 'nachricht',
  'aufmerksam durch': 'aufmerksamDurch',
  'sprache': 'sprache',
  // Rückruf-Formular
  'grund': 'grund', 'notiz': 'notiz', 'seite': 'seite',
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
    strasseHausnr: '', plz: '', ort: '', adresseFreitext: '', veranstaltungsort: '', bars: [], getraenke: [],
    branding: '', nachricht: '', aufmerksamDurch: '', sprache: '', grund: '', notiz: '', seite: '', weitere: [],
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
// Veranstaltungsort (Freitext, freiwillig): Die Adressfelder des Formulars sind die Kundenadresse. Leer oder
// „gleich wie Adresse“ heißt: Die Veranstaltung ist an der Kundenadresse.
const SAME_RE = [
  /^(=|dito|ditto|identisch|gleich|selbe|dieselbe|s\.?\s*o\.?|siehe oben|wie oben|adresse oben|same\b.*)$/,
  /\b(gleich|selb|dieselb|identisch)\w*\b.*\b(adresse|anschrift|ort|oben)\b/,
  /\b(siehe|s\.|wie)\s*(oben|adresse|anschrift|angegeben|kundenadresse|rechnungsadresse|firmenadresse)\b/,
  /\bbei (uns|mir)\b/, /\bzu ?hause\b|\bdaheim\b/,
  /firmengel[äa]nde|\bunser(e|em|er)? (büro|firma|räume|office|haus|garten)\b/,
];
function sameAsAddress(text) {
  const t = String(text || '').toLowerCase().replace(/\s+/g, ' ').replace(/^[\s.,;:!]+|[\s,;:!]+$/g, '').trim();
  if (!t || t.length > 40 || /\d/.test(t)) return false;   // eine echte Adresse hat Ziffern
  return SAME_RE.some(re => re.test(t));
}

// „Schloss Beispiel, Am Park 3, 82000 Musterdorf“ oder wie im Platzhalter der Website „Location, Straße, Ort“
// -> Name, Straße, Hausnummer, PLZ, Ort. Was sich nicht sicher zuordnen lässt, bleibt im Namen.
const STREET_WORD = /(stra(ß|ss)e|str\.|weg|platz|allee|gasse|ring|damm|ufer|steig|anger|markt|berg|park|hof|chaussee|zeile|bogen|feld|graben|steg|winkel|leite|pfad)\b/i;
function looksLikeStreet(part, first) {
  if (!/^\D+\s\d+\s*[a-zA-Z]?$/.test(part)) return false;
  return !first || STREET_WORD.test(part);   // „Halle 7, Messe …“ ist keine Straße
}
function parseLocationText(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const leer = { name: t, strasse: '', hausnummer: '', plz: '', ort: '' };
  const m = t.match(/^(.*?)[\s,]*\b(\d{5})\s+([^,\d][^,]*)$/);
  if (m) {
    const teile = m[1].split(',').map(x => x.trim()).filter(Boolean);
    let strasse = { strasse: '', hausnummer: '' };
    if (teile.length && /\d/.test(teile[teile.length - 1])) strasse = splitStreet(teile.pop());
    return { name: teile.join(', '), strasse: strasse.strasse, hausnummer: strasse.hausnummer, plz: m[2], ort: m[3].trim() };
  }
  const teile = t.split(',').map(x => x.trim()).filter(Boolean);
  // ohne PLZ: Straße mit Hausnummer als vorletzter Teil, danach der Ort
  if (teile.length >= 2 && !/\d/.test(teile[teile.length - 1]) && looksLikeStreet(teile[teile.length - 2], teile.length === 2)) {
    const ort = teile.pop();
    const strasse = splitStreet(teile.pop());
    return { name: teile.join(', '), strasse: strasse.strasse, hausnummer: strasse.hausnummer, plz: '', ort };
  }
  return leer;
}

function customerAddress(n) {
  return n.strasseHausnr ? [n.strasseHausnr, [n.plz, n.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')
    : n.adresseFreitext || [n.plz, n.ort].filter(Boolean).join(' ');
}

function eventLocation(n) {
  const text = String(n.veranstaltungsort || '').trim();
  if (text && !sameAsAddress(text)) return { art: 'eigener', text, ...parseLocationText(text) };
  return { art: customerAddress(n) ? 'kunde' : 'keiner', text };
}

function noteText(n) {
  const kundeAdresse = customerAddress(n);
  const loc = eventLocation(n);
  const ort = loc.art === 'eigener' ? loc.text : kundeAdresse;
  const hinweise = [
    n.bars.length ? `Bar: ${n.bars.join(', ')}` : '',
    n.getraenke.length ? `Getränke: ${n.getraenke.join(', ')}` : '',
    n.branding ? `Branding: ${n.branding}` : '',
    n.grund ? `Rückruf wegen: ${n.grund}` : '',
    ...n.weitere.map(w => `${w.label}: ${w.value}`),
  ];
  if (n.nachricht) hinweise.push('Nachricht des Kunden:', n.nachricht.replace(/\r\n?/g, '\n'));
  if (n.notiz) hinweise.push('Notiz des Kunden:', n.notiz.replace(/\r\n?/g, '\n'));
  const teil = (titel, zeilen) => [titel, ...zeilen.filter(Boolean)].join('\n');
  return [
    teil('Personenanzahl ca.', [n.gaeste != null ? String(n.gaeste) : '']),
    teil('Event', [n.anlass, [n.datumText, n.uhrzeit].filter(Boolean).join(', '), ort]),
    loc.art === 'eigener' && kundeAdresse ? teil('Kunde', [kundeAdresse]) : null,
    teil('Hinweise', hinweise),
  ].filter(x => x != null).join('\n\n');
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
  splitPersonName, splitFirmaPerson, noteText, suggestProjectName, sameAsAddress, parseLocationText, eventLocation, suggestTemplate, BAR_TEMPLATES,
};

'use strict';
// Admin-Seite „Stunden“ (modules/stunden): je Monat eine Zeile pro Person mit Art, gearbeitet, Grenze, auszahlen und
// Kontobewegung, aufklappbar mit allen Einträgen, Markierungen (nur hier, rot) und Zeit vor Ort laut Abschlussliste.
// Eintrag ändern oder nachtragen im Fenster (im freigegebenen Monat mit Pflichtvermerk), Monat freigeben oder
// zurücknehmen, Summen kopieren, PDF, „Aus Rentman übernehmen“. Oben nur für den Inhaber: Schalter „Stundenerfassung“,
// „Abrechnung ohne Mitarbeiter“ und Testkonten.
// Sichtbar laut GET /api/admin/stunden/status (Schalter an oder Abrechnung: Freigabe Personal, sonst nur der Inhaber). #JJJJ-MM öffnet einen Monat.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

const $ = id => document.getElementById(id);
const root = $('saRoot');
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const FAIL = 'Das hat nicht geklappt. Bitte noch einmal versuchen.';
const OFFLINE = 'Keine Verbindung. Bitte noch einmal versuchen, sobald du online bist.';
const EMPLOYMENT = { minijob: 'Minijob', werkstudent: 'Werkstudent', aushilfe: 'Aushilfe', vollzeit: 'Vollzeit', teilzeit: 'Teilzeit' };
const FLAG_TEXT = { ueber10: 'über 10 h', pause: 'Pause zu kurz', ruhezeit: 'Ruhezeit unter 11 h', vorort: 'kürzer als vor Ort', eingesprungen: 'nicht eingeteilt' };
const WARN_TEXT = {
  ueber50: 'Mehr als 50 % der Grenze aufs Konto. Bitte mit dem Steuerberater klären.',
  alt12: 'Stunden älter als 12 Monate auf dem Konto. Bitte mit dem Steuerberater klären.',
};

let status = null;          // GET /api/admin/stunden/status
let data = null;            // GET /api/admin/stunden?month=
let summen = null;          // Text von /summen zum Kopieren (vorab geladen, damit das Kopieren im Klick passiert)
let viewMonth = null;
let employees = [];         // nur Inhaber: Mitarbeiterkonten für die Testkonten
const expanded = new Set(); // aufgeklappte Personen (userId)
const details = new Map();  // userId -> Antwort von /person/:userId für viewMonth
let paidDraft = {};         // userId -> eingegebener Text „auszahlen“ (bis zur Freigabe)
let form = null;            // offenes Eintragsfenster
let confirmState = null;    // offene Bestätigung
let opener = null;          // { el, sel }: Fokus kehrt nach dem Fenster dorthin zurück
let importResult = null;    // { month, ...Antwort von POST /rentman }: Ergebnis des letzten Übernehmens

// Gesetzliche Mindestpause und Dauer wie in public/js/stunden.js (Mitarbeiterseite) und modules/stunden/rules.js.
const minPause = minutes => (minutes > 540 ? 45 : minutes > 360 ? 30 : 0);
const toMin = hm => (/^\d{2}:\d{2}$/.test(hm || '') ? +hm.slice(0, 2) * 60 + +hm.slice(3, 5) : null);
// Dauer brutto; Ende vor Beginn heißt Folgetag, Ende gleich Beginn lehnt der Server ab.
const grossOf = (start, end) => {
  const s = toMin(start), e = toMin(end);
  if (s === null || e === null || s === e) return null;
  return e > s ? e - s : e + 1440 - s;
};
// Stunden:Minuten, Vorzeichen nur mit ASCII-Minus; signed zeigt immer „+“ oder „-“ (außer 0:00).
const fmt = min => { const a = Math.abs(Math.round(min)); return `${min < 0 ? '-' : ''}${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`; };
const signed = min => (min > 0 ? `+${fmt(min)}` : fmt(min));
// „40:00“, „40“ oder „40:5“ nicht: Stunden ganz, Minuten zweistellig. null bei ungültiger Eingabe.
const parseHm = text => {
  const m = /^\s*(\d{1,3})(?::([0-5]\d))?\s*$/.exec(text || '');
  return m ? +m[1] * 60 + (m[2] ? +m[2] : 0) : null;
};
const monthName = m => `${MONTHS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
const shiftMonth = (m, d) => {
  const dt = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + d, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
};
const berlinMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date()).slice(0, 7);
const dayLabel = day => `${WEEKDAYS[new Date(day + 'T00:00:00Z').getUTCDay()]} ${day.slice(8, 10)}.${day.slice(5, 7)}.`;
const dateDe = iso => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const ico = name => svgIcon(name, 18, 'aria-hidden="true"');
const entryTitle = e => (e.kind === 'event' ? e.eventName || 'Event' : e.label || 'Sonstiges');
const kontoRow = r => r.mode === 'konto';
const editable = () => data && !data.approved;

// Abruf mit JSON-Antwort. 401 führt zur Anmeldung. Liefert { ok, status, body } oder { ok: false, offline: true }.
async function api(url, opts = {}) {
  let res;
  try {
    res = await fetch(url, { ...opts, headers: { Accept: 'application/json', ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) } });
  } catch { return { ok: false, offline: true, body: {} }; }
  if (res.status === 401) { location.href = '/login.html'; return { ok: false, status: 401, body: {} }; }
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body: body || {} };
}
const errorText = r => (r.offline ? OFFLINE : (r.body && r.body.error) || FAIL);

const head = () => '<div class="page-head"><p class="page-meta">Team</p><h2 class="page-title">Stunden</h2></div>';
function showPageError(text) {
  const el = $('saPageError');
  if (el) el.innerHTML = text ? `<div class="alert alert-error" role="alert">${escHtml(text)}</div>` : '';
}

// ===== Laden =====
async function init() {
  const s = await api('/api/admin/stunden/status');
  if (!s.ok) {
    root.innerHTML = `${head()}<p class="ms-empty">${escHtml(s.status === 403 ? 'Diese Seite ist nur für Admins.' : errorText(s))}</p>`;
    return;
  }
  status = s.body;
  if (!status.visible) {
    root.innerHTML = `${head()}<p class="ms-empty" id="saDenied">Die Stunden sehen Admins mit der Freigabe „Personal“. Solange die Stundenerfassung aus ist, nur der Inhaber.</p>`;
    return;
  }
  if (status.owner) {
    const e = await api('/api/admin/employees');
    employees = e.ok && Array.isArray(e.body) ? e.body.filter(u => u.role === 'employee' && !u.left_at)
      .sort((a, b) => String(a.full_name).localeCompare(String(b.full_name), 'de')) : [];
  }
  const hash = location.hash.slice(1);
  await loadMonth(MONTH_RE.test(hash) ? hash : status.due || berlinMonth());
}

async function reloadStatus() {
  const s = await api('/api/admin/stunden/status');
  if (s.ok) status = s.body;
}

// Monat laden. Ein anderer Monat klappt alles zu und verwirft Eingaben; derselbe Monat lädt die offenen Personen neu.
async function loadMonth(month) {
  const [m, sum] = await Promise.all([api(`/api/admin/stunden?month=${encodeURIComponent(month)}`),
    fetch(`/api/admin/stunden/summen?month=${encodeURIComponent(month)}`, { headers: { Accept: 'text/plain' } })
      .then(r => (r.ok ? r.text() : null)).catch(() => null)]);
  if (!m.ok) {
    if (data) { showPageError(errorText(m)); return; }
    root.innerHTML = `${head()}<p class="ms-empty">${escHtml(m.status === 403 ? 'Kein Zugriff auf die Stunden.' : 'Konnte nicht geladen werden. Bitte später noch einmal versuchen.')}</p>`;
    return;
  }
  if (month !== viewMonth) { expanded.clear(); paidDraft = {}; importResult = null; }
  details.clear();
  data = m.body;
  data.rows.forEach(r => { r.userId = Number(r.userId); });
  summen = sum;
  viewMonth = data.month;
  if (location.hash.slice(1) !== viewMonth) history.replaceState(null, '', `#${viewMonth}`);
  const ids = [...expanded].filter(id => data.rows.some(r => r.userId === id));
  expanded.clear();
  ids.forEach(id => expanded.add(id));
  await Promise.all(ids.map(loadDetail));
  render();
}

async function loadDetail(userId) {
  const r = await api(`/api/admin/stunden/person/${userId}?month=${encodeURIComponent(viewMonth)}`);
  details.set(userId, r.ok ? r.body : { error: errorText(r) });
}

window.addEventListener('hashchange', () => {
  const h = location.hash.slice(1);
  if (status && status.visible && MONTH_RE.test(h) && h !== viewMonth) loadMonth(h);
});

// ===== Anzeige =====
function render() {
  const prev = shiftMonth(viewMonth, -1), next = shiftMonth(viewMonth, 1);
  const atNow = viewMonth >= berlinMonth();
  root.innerHTML = `${head()}
    ${status.owner ? switchArea() : ''}
    <nav class="ms-monthbar" aria-label="Monat wählen">
      <button class="ms-month-btn" type="button" id="saPrev" aria-label="Vormonat, ${escHtml(monthName(prev))}"><span aria-hidden="true">‹</span> ${MONTHS_SHORT[+prev.slice(5, 7) - 1]}</button>
      <span class="ms-month-name" id="saMonthName" aria-live="polite">${escHtml(monthName(viewMonth))}</span>
      <button class="ms-month-btn" type="button" id="saNext" aria-label="Nächster Monat, ${escHtml(monthName(next))}" ${atNow ? 'disabled' : ''}>${MONTHS_SHORT[+next.slice(5, 7) - 1]} <span aria-hidden="true">›</span></button>
    </nav>
    ${data.enabled ? '' : `<div class="sa-probe" id="saProbe">${ico('alert')}<p><strong>Probe</strong> Die Stundenerfassung ist aus. Hier stehen nur die Testkonten.
      Eine Probe-Freigabe rechnet und sperrt wie echt, bucht aber nichts ins Überstundenkonto und schickt keine Mitteilung.</p></div>`}
    ${status.abrechnung && !status.enabled ? `<div class="sa-probe" id="saAbrechnungInfo">${ico('alert')}<p><strong>Abrechnung ohne Mitarbeiter</strong> Die Mitarbeiter
      sehen die Stundenerfassung noch nicht und tragen in Rentman ein. Mit „Aus Rentman übernehmen“ holst du ihre Stunden hierher.</p></div>` : ''}
    ${importBox()}
    ${approvedBox()}
    ${table()}
    <div id="saPageError"></div>
    ${actions()}`;
  bind();
}

function switchArea() {
  const on = status.enabled;
  const tests = new Set((status.testUsers || []).map(u => u.id));
  const checks = employees.length
    ? employees.map(e => `<label class="sa-check"><input type="checkbox" data-user="${Number(e.id)}" ${tests.has(e.id) ? 'checked' : ''}><span>${escHtml(e.full_name)}</span></label>`).join('')
    : '<p class="ms-empty">Noch keine Mitarbeiterkonten.</p>';
  return `<section class="sa-switch" id="saSwitch" aria-labelledby="saSwitchTitle">
    <h3 id="saSwitchTitle">Stundenerfassung</h3>
    <label class="sa-switch-row" id="saEnabledRow" for="saEnabled">
      <span class="sa-switch-info"><span class="sa-switch-title">Für alle Mitarbeiter</span>
        <span class="sa-switch-sub">${on ? 'An: Alle Mitarbeiter sehen „Meine Stunden“ und bekommen Erinnerungen.' : 'Aus: Nur die Testkonten sehen „Meine Stunden“. Freigaben sind Probe.'}</span></span>
      <span class="switch"><input type="checkbox" id="saEnabled" ${on ? 'checked' : ''}><span class="switch-slider"></span></span>
    </label>
    <label class="sa-switch-row" id="saAbrechnungRow" for="saAbrechnung">
      <span class="sa-switch-info"><span class="sa-switch-title">Abrechnung ohne Mitarbeiter</span>
        <span class="sa-switch-sub">${status.abrechnung ? 'An: Du rechnest echt ab, Stunden aus Rentman. Mitarbeiter sehen nichts.' : 'Aus: Ohne Schalter oben rechnet die Seite nur zur Probe.'}</span></span>
      <span class="switch"><input type="checkbox" id="saAbrechnung" ${status.abrechnung ? 'checked' : ''}><span class="switch-slider"></span></span>
    </label>
    <div class="sa-test">
      <p class="sa-test-title" id="saTestTitle">Testkonten: sehen „Meine Stunden“ schon vor dem Einschalten</p>
      <div class="sa-checks" id="saTestUsers" role="group" aria-labelledby="saTestTitle">${checks}</div>
      <div class="sa-save"><button class="btn btn-secondary" type="button" id="saTestSave">Testkonten speichern</button><span class="sa-ok" id="saTestOk" role="status"></span></div>
    </div>
  </section>`;
}

function approvedBox() {
  const a = data.approved;
  if (!a) return '';
  const by = [a.at ? `am ${dateDe(a.at)}` : '', a.byName ? `von ${a.byName}` : ''].filter(Boolean).join(' ');
  return `<div class="ms-locked sa-locked" id="saLocked">${ico('lock')}<span>
      <span class="sa-locked-chip">${statusChip('done', a.probe ? 'Probe freigegeben' : 'Freigegeben')}</span>
      <span class="ms-locked-sub">${escHtml(by ? `${by}. ` : '')}${a.probe ? 'Probe: nichts ins Überstundenkonto gebucht.' : 'Einträge gesperrt, Mehr- und Fehlstunden im Überstundenkonto gebucht.'}
        Änderungen an Einträgen nur noch mit Vermerk.</span></span></div>`;
}

const COLS = ['Name', 'Art', 'Gearbeitet', 'Grenze', 'Auszahlen', 'Konto', 'Markierungen'];
function table() {
  if (!data.rows.length) {
    return `<p class="ms-empty" id="saEmpty">${data.enabled ? 'In diesem Monat gibt es keine Personen mit Stunden oder Beschäftigungsart.' : 'In diesem Monat hat kein Testkonto Stunden. Testkonten wählst du oben.'}</p>`;
  }
  return `<table class="sa-table" id="saTable">
    <thead><tr>${COLS.map((c, i) => `<th scope="col" class="${i >= 2 && i <= 5 ? 'num' : ''}">${c}</th>`).join('')}</tr></thead>
    <tbody>${data.rows.map(rowHtml).join('')}</tbody></table>`;
}

function rowHtml(r) {
  const open = expanded.has(r.userId);
  const art = r.employment ? EMPLOYMENT[r.employment] || r.employment : 'fehlt';
  const missing = r.mode === 'fehlt';
  const fehltText = r.missing === 'lohn' ? 'Stundenlohn fehlt' : 'Beschäftigungsart fehlt';
  const limit = r.mode === 'konto' ? fmt(r.limitMin) : missing ? '?' : '-';
  let paid;
  if (r.mode === 'konto' && editable()) {
    const v = paidDraft[r.userId] !== undefined ? paidDraft[r.userId] : r.paidMin === null ? '' : fmt(r.paidMin);
    paid = `<input type="text" class="sa-paid" data-user="${r.userId}" value="${escHtml(v)}" inputmode="text" autocomplete="off" spellcheck="false"
      aria-label="Auszahlen für ${escHtml(r.name)} in Stunden und Minuten">`;
  } else if (r.mode === 'konto' || r.mode === 'aushilfe') paid = r.paidMin === null ? '<span class="sa-muted">offen</span>' : fmt(r.paidMin);
  else paid = missing ? '?' : '<span class="sa-muted">fest</span>';
  const konto = missing ? `<a class="sa-fehlt" href="/personal.html#${r.userId}">${statusChip('open', fehltText)}</a>` : `<span class="sa-konto" data-konto="${r.userId}">${kontoText(r, r.paidMin)}</span>`;
  const flags = r.flags ? statusChip('open', plural(r.flags, 'Markierung', 'Markierungen')) : '';
  const sub = r.changedAfterApproval ? '<span class="sa-name-sub">nach der Freigabe geändert</span>' : '';
  const warn = (r.warnings || []).map(w => WARN_TEXT[w]).filter(Boolean);
  return `<tr class="sa-row${open ? ' sa-open' : ''}" data-user="${r.userId}">
      <td class="sa-name"><button type="button" class="sa-toggle" aria-expanded="${open}" aria-controls="saDetail-${r.userId}">
        <span class="sa-chev" aria-hidden="true">›</span><span class="sa-name-text">${escHtml(r.name)}${sub}</span></button></td>
      <td data-label="Art">${missing && !r.employment ? '<span class="sa-muted">?</span>' : escHtml(art)}</td>
      <td class="num" data-label="Gearbeitet">${fmt(r.workedMin)}</td>
      <td class="num" data-label="Grenze">${limit}</td>
      <td class="num" data-label="Auszahlen">${paid}</td>
      <td class="num sa-konto-cell${missing ? ' sa-wide' : ''}" data-label="Konto">${konto}</td>
      <td class="sa-flags${r.flags ? '' : ' sa-empty-cell'}" data-label="Markierungen">${flags}</td>
    </tr>
    ${warn.length ? `<tr class="sa-warn-row" data-warn="${r.userId}"><td colspan="7">${warn.map(w => `<p class="sa-warn">${ico('alert')}<span>${escHtml(w)}</span></p>`).join('')}</td></tr>` : ''}
    ${open ? `<tr class="sa-detail-row"><td colspan="7"><div class="sa-detail" id="saDetail-${r.userId}">${detailHtml(r)}</div></td></tr>` : ''}`;
}

// Konto: Bewegung und neuer Stand (nur Minijob und Werkstudent). paidMin: aktueller Wert für die Vorschau.
function kontoText(r, paidMin) {
  if (r.mode !== 'konto') return '<span class="sa-muted">-</span>';
  if (r.deltaMin === null && data.approved) return '<span class="sa-muted">nicht abgerechnet</span>';
  if (paidMin === null || paidMin === undefined || r.balanceBeforeMin === null) return '<span class="sa-muted">-</span>';
  const delta = data.approved ? r.deltaMin : r.workedMin - paidMin;
  const after = data.approved ? r.balanceAfterMin : r.balanceBeforeMin + delta;
  return `<span class="sa-delta">${signed(delta)}</span> <span class="sa-arrow" aria-label="neuer Stand">→</span> <span class="sa-after">${fmt(after)}</span>`;
}

function detailHtml(r) {
  const d = details.get(r.userId);
  if (!d) return '<div style="padding:16px;"><span class="spinner"></span></div>';
  if (d.error) return `<div class="alert alert-error" role="alert">${escHtml(d.error)}</div>`;
  const entries = d.entries.map(e => {
    const flags = (e.flags || []).map(f => statusChip('open', FLAG_TEXT[f] || f)).join('');
    const parts = [`${e.start} bis ${e.end}`];
    if (e.pauseMin) parts.push(`Pause ${e.pauseMin} min`);
    // Kommentar (aus Rentman) bei Event-Einträgen; bei Sonstiges ist er schon der Titel.
    const remark = e.kind === 'event' && e.label ? `<div class="sa-entry-remark">„${escHtml(e.label)}“</div>` : '';
    const onSite = e.onSite ? `<span class="sa-onsite">vor Ort ${escHtml(e.onSite.start)} bis ${escHtml(e.onSite.end)}</span>` : '';
    return `<div class="sa-entry">
      <div class="sa-entry-day">${escHtml(dayLabel(e.day))}</div>
      <div class="sa-entry-info"><div class="sa-entry-title">${escHtml(entryTitle(e))}</div>
        <div class="sa-entry-sub">${parts.map(x => `<span class="sa-nowrap">${escHtml(x)}</span>`).join(', ')}${onSite ? `, ${onSite}` : ''}</div>
        ${remark}${flags ? `<div class="sa-entry-flags">${flags}</div>` : ''}</div>
      <div class="sa-entry-end"><span class="ms-entry-min">${fmt(e.minutes)} h</span>
        <button class="btn btn-secondary btn-sm sa-edit" type="button" data-edit="${Number(e.id)}" data-user="${r.userId}"
          aria-label="Ändern: ${escHtml(entryTitle(e))}, ${escHtml(dayLabel(e.day))}">${ico('edit')}<span class="ms-edit-text">Ändern</span></button></div>
    </div>`;
  }).join('');
  const missing = (d.missing || []).map((m, i) => `<div class="sa-entry">
      <div class="sa-entry-day">${escHtml(dayLabel(m.day))}</div>
      <div class="sa-entry-info"><div class="sa-entry-title">${escHtml(m.name)}</div>
        <div class="sa-entry-sub">Eingeteilt, aber nichts eingetragen</div><div class="sa-entry-flags">${statusChip('open', 'fehlt')}</div></div>
      <div class="sa-entry-end"><button class="btn btn-secondary btn-sm" type="button" data-fill="${i}" data-user="${r.userId}"
        aria-label="Nachtragen: ${escHtml(m.name)}, ${escHtml(dayLabel(m.day))}">Nachtragen</button></div>
    </div>`).join('');
  const empty = !entries && !missing ? '<p class="ms-empty">In diesem Monat nichts eingetragen.</p>' : '';
  return `${empty}${entries}${missing}${logHtml(d.log)}
    <div class="sa-detail-actions"><button class="btn btn-secondary" type="button" data-add="${r.userId}">${ico('plus')}Eintrag nachtragen</button></div>`;
}

// Verlauf: Änderungen der Admins an den Einträgen der Person in diesem Monat (nur wenn vorhanden).
function logHtml(log) {
  if (!Array.isArray(log) || !log.length) return '';
  return `<div class="sa-log"><p class="sa-log-title">Verlauf</p><ul class="sa-log-list">${log.map(l => `<li class="sa-log-item">
      <span class="sa-log-meta">${escHtml([dateDe(l.at), l.byName].filter(Boolean).join(', '))}</span>
      <span class="sa-log-text">${escHtml(l.text || '')}</span>
      ${l.note ? `<span class="sa-log-note">Vermerk: ${escHtml(l.note)}</span>` : ''}</li>`).join('')}</ul></div>`;
}

function actions() {
  let main = '';
  const a = data.approved;
  if (a) {
    main = data.canRevoke ? '<button class="btn btn-secondary" type="button" id="saRevoke">Freigabe zurücknehmen</button>' : '';
  } else if (data.canApprove) {
    main = `<button class="btn btn-primary" type="button" id="saApprove">${data.enabled ? 'Monat freigeben' : 'Probe-Freigabe'}</button>`;
  } else {
    main = data.blockReason ? `<p class="sa-blocked" id="saBlocked">${escHtml(data.blockReason)}</p>` : '';
  }
  return `<div class="sa-actions">
    <div class="sa-tools">
      <button class="btn btn-secondary" type="button" id="saCopy" ${summen === null ? 'disabled' : ''}>${ico('clipboard')}Summen kopieren</button>
 ${data.enabled && !a ? `<button class="btn btn-secondary" type="button" id="saRentman">${ico('inbox')}Aus Rentman übernehmen</button>` : ''}
      <a class="btn btn-secondary" id="saPdf" href="/api/admin/stunden/pdf?month=${encodeURIComponent(viewMonth)}" download>${ico('fileText')}PDF</a>
      <span class="sa-ok sa-copied" id="saCopied" role="status"></span>
    </div>
    <div class="sa-main">${main}</div>
  </div>`;
}

function bind() {
  $('saPrev').addEventListener('click', () => loadMonth(shiftMonth(viewMonth, -1)));
  $('saNext').addEventListener('click', () => { if (viewMonth < berlinMonth()) loadMonth(shiftMonth(viewMonth, 1)); });
  root.querySelectorAll('.sa-toggle').forEach(b => b.addEventListener('click', () => toggle(Number(b.closest('tr').dataset.user))));
  root.querySelectorAll('.sa-paid').forEach(inp => inp.addEventListener('input', () => {
    const id = Number(inp.dataset.user);
    paidDraft[id] = inp.value;
    const r = data.rows.find(x => x.userId === id);
    const el = root.querySelector(`[data-konto="${id}"]`);
    if (r && el) el.innerHTML = kontoText(r, parseHm(inp.value));
  }));
  root.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
    const d = details.get(Number(b.dataset.user));
    const entry = d && d.entries ? d.entries.find(e => String(e.id) === b.dataset.edit) : null;
    if (entry) openForm(Number(b.dataset.user), { entry });
  }));
  root.querySelectorAll('[data-fill]').forEach(b => b.addEventListener('click', () => {
    const d = details.get(Number(b.dataset.user));
    openForm(Number(b.dataset.user), { missing: d.missing[+b.dataset.fill] });
  }));
  root.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => openForm(Number(b.dataset.add), {})));
  if ($('saApprove')) $('saApprove').addEventListener('click', askApprove);
  if ($('saRevoke')) $('saRevoke').addEventListener('click', askRevoke);
  $('saCopy').addEventListener('click', copySums);
  if ($('saRentman')) $('saRentman').addEventListener('click', askImport);
  if (status.owner) {
    $('saEnabled').addEventListener('click', e => { e.preventDefault(); askSwitch(!status.enabled); });
    $('saAbrechnung').addEventListener('click', e => { e.preventDefault(); askAbrechnung(!status.abrechnung); });
    $('saTestSave').addEventListener('click', saveTestUsers);
  }
}

async function toggle(userId) {
  if (expanded.has(userId)) { expanded.delete(userId); render(); focusToggle(userId); return; }
  expanded.add(userId);
  render();
  await loadDetail(userId);
  render();
  focusToggle(userId);
}
function focusToggle(userId) {
  const b = root.querySelector(`tr.sa-row[data-user="${userId}"] .sa-toggle`);
  if (b) b.focus();
}

// ===== Summen kopieren =====
async function copySums() {
  const out = $('saCopied');
  showPageError('');
  if (summen === null) { showPageError(FAIL); return; }
  try {
    if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('kein Zugriff');
    await navigator.clipboard.writeText(summen);
    out.textContent = 'Kopiert';
    setTimeout(() => { if (out.isConnected) out.textContent = ''; }, 3000);
  } catch {
    showPageError('Kopieren geht in diesem Browser nicht. Bitte das PDF nehmen.');
  }
}

// ===== Freigabe =====
// Auszahlen aus den Feldern lesen und prüfen (Grenzen wie am Server). Liefert { paid } oder { error }.
function readPaid() {
  const paid = {};
  for (const r of data.rows.filter(kontoRow)) {
    const inp = root.querySelector(`.sa-paid[data-user="${r.userId}"]`);
    if (!inp) continue;
    const v = parseHm(inp.value);
    const top = r.workedMin + Math.max(r.balanceBeforeMin || 0, 0);
    if (v === null) return { error: `Auszahlen für ${r.name} bitte als Stunden:Minuten angeben, zum Beispiel 40:00.`, input: inp };
    if (v < 0 || v > top) return { error: `Auszahlen für ${r.name} muss zwischen 0:00 und ${fmt(top)} h liegen.`, input: inp };
    paid[r.userId] = v;
  }
  return { paid };
}

function askApprove() {
  showPageError('');
  const p = readPaid();
  if (p.error) { showPageError(p.error); p.input.focus(); return; }
  const people = data.rows.length;
  const marks = data.rows.reduce((s, r) => s + (r.flags || 0), 0);
  const probe = !data.enabled;
  const counts = `<p><strong>${escHtml(plural(people, 'Person', 'Personen'))}, ${escHtml(plural(marks, 'Markierung', 'Markierungen'))}.</strong>
    ${marks ? 'Bitte die Markierungen vorher ansehen.' : ''}</p>`;
  // Warnungen je Person (zum Beispiel mehr als 50 % aufs Konto), damit sie vor der Freigabe niemand übersieht.
  const warnings = data.rows.flatMap(r => (r.warnings || []).filter(w => WARN_TEXT[w]).map(w => `${r.name}: ${WARN_TEXT[w]}`));
  const warnHtml = warnings.length ? `<ul class="sa-confirm-warn">${warnings.map(w => `<li>${escHtml(w)}</li>`).join('')}</ul>` : '';
  // Gesehene Stunden je Person: Hat sich inzwischen etwas geändert, lehnt der Server ab (409, Seite neu laden).
  const seen = Object.fromEntries(data.rows.map(r => [r.userId, r.workedMin]));
  const text = probe
    ? `${counts}${warnHtml}<p>Probe: Es wird nichts ins echte Überstundenkonto gebucht, und niemand bekommt eine Mitteilung.
        Die Einträge der Testkonten sind danach gesperrt, bis du die Probe-Freigabe zurücknimmst.</p>`
    : `${counts}${warnHtml}<p>Danach sind alle Einträge des Monats gesperrt. Mehr- und Fehlstunden werden ins Überstundenkonto gebucht,
        die Mitarbeiter bekommen eine Mitteilung.</p>`;
  openConfirm({
    title: probe ? `Probe-Freigabe ${monthName(viewMonth)}?` : `${monthName(viewMonth)} freigeben?`,
    html: text, ok: probe ? 'Probe-Freigabe' : 'Monat freigeben',
    run: async () => {
      const r = await api('/api/admin/stunden/freigabe', { method: 'POST', body: JSON.stringify({ month: viewMonth, paid: p.paid, seen }) });
      if (!r.ok) return errorText(r);
      paidDraft = {};
      await Promise.all([loadMonth(viewMonth), reloadStatus()]);
      return null;
    },
    after: () => $('saRevoke') || $('saCopy'),
  });
}

function askRevoke() {
  const probe = data.approved && data.approved.probe;
  openConfirm({
    title: `Freigabe ${monthName(viewMonth)} zurücknehmen?`,
    html: probe ? '<p>Die Probe-Freigabe wird gelöscht, die Einträge sind wieder offen.</p>'
      : '<p>Die Kontobewegungen dieses Monats werden im Überstundenkonto zurückgebucht, die Einträge sind wieder offen.</p>',
    ok: 'Zurücknehmen',
    run: async () => {
      const r = await api(`/api/admin/stunden/freigabe/${encodeURIComponent(viewMonth)}`, { method: 'DELETE' });
      if (!r.ok) return errorText(r);
      await Promise.all([loadMonth(viewMonth), reloadStatus()]);
      return null;
    },
    after: () => $('saApprove') || $('saCopy'),
  });
}

// ===== Schalter und Testkonten (nur Inhaber) =====
function askSwitch(on) {
  const n = Number(status.probeMonths) || 0;
  const probeText = n ? `${n === 1 ? '1 Probe-Freigabe wird' : `${n} Probe-Freigaben werden`} gelöscht, mit ihren Probebuchungen.`
    : 'Probe-Freigaben zum Löschen gibt es keine.';
  openConfirm({
    title: on ? 'Stundenerfassung einschalten?' : 'Stundenerfassung ausschalten?',
    html: on
      ? `<p><strong>Beim ersten Einschalten am besten am 1. eines Monats.</strong> Die Mitarbeiter tragen dann alle Stunden dieses Monats
         in der App ein. Der Monat, in dem du einschaltest, ist der erste, den du freigibst.</p>
         <p>${escHtml(probeText)} Einträge der Testkonten bleiben.</p>
         <p>Ab dann sehen alle Mitarbeiter die Seite „Meine Stunden“, tragen ihre Stunden ein und bekommen Erinnerungen.
         Freigaben buchen dann echt ins Überstundenkonto.</p>`
      : '<p>Mitarbeiter sehen „Meine Stunden“ dann nicht mehr (außer Testkonten). Echte Freigaben und Buchungen bleiben.</p>',
    ok: on ? 'Einschalten' : 'Ausschalten',
    run: async () => {
      const r = await api('/api/admin/stunden/schalter', { method: 'PUT', body: JSON.stringify({ enabled: on }) });
      if (!r.ok) return errorText(r);
      await reloadStatus();
      await loadMonth(viewMonth);
      const ok = $('saTestOk');
      if (ok && on && r.body.removedProbe) ok.textContent = `${plural(r.body.removedProbe, 'Probe-Freigabe', 'Probe-Freigaben')} gelöscht`;
      return null;
    },
    after: () => $('saEnabled'),
  });
}

function askAbrechnung(on) {
  openConfirm({
    title: on ? 'Abrechnung ohne Mitarbeiter einschalten?' : 'Abrechnung ohne Mitarbeiter ausschalten?',
    html: on
      ? `<p>Du rechnest ab dem laufenden Monat echt ab: Freigaben buchen ins Überstundenkonto. Die Mitarbeiter sehen davon nichts,
         bekommen keine Erinnerungen und tragen weiter in Rentman ein. Ihre Stunden holst du mit „Aus Rentman übernehmen“.</p>
         <p>Später schaltest du die Stundenerfassung oben für alle ein. Der Startmonat bleibt dabei derselbe.</p>`
      : '<p>Ist die Stundenerfassung nicht für alle an, rechnet die Seite danach nur noch zur Probe. Echte Freigaben und Buchungen bleiben.</p>',
    ok: on ? 'Einschalten' : 'Ausschalten',
    run: async () => {
      const r = await api('/api/admin/stunden/abrechnung', { method: 'PUT', body: JSON.stringify({ enabled: on }) });
      if (!r.ok) return errorText(r);
      await reloadStatus();
      await loadMonth(viewMonth);
      return null;
    },
    after: () => $('saAbrechnung'),
  });
}

// ===== Aus Rentman übernehmen =====
function askImport() {
  openConfirm({
    title: `Stunden ${monthName(viewMonth)} aus Rentman übernehmen?`,
    html: `<p>Holt alle Zeiteinträge „Gearbeitet“ aus Rentman für ${escHtml(monthName(viewMonth))}. Die gesetzliche Pause wird wie
      überall abgezogen. Events erkennt die App an der Einteilung oder am Kommentar, sonst steht der Eintrag unter Sonstiges.</p>
      <p>Du kannst das mehrmals machen. Schon übernommene Einträge kommen nicht doppelt, in Rentman geänderte werden angepasst.
      Was du hier in der App geändert hast, bleibt.</p>`,
    ok: 'Übernehmen',
    run: async () => {
      const r = await api('/api/admin/stunden/rentman', { method: 'POST', body: JSON.stringify({ month: viewMonth }) });
      if (!r.ok) return errorText(r);
      const month = viewMonth;
      await loadMonth(viewMonth);
      importResult = { month, ...r.body };
      render();
      return null;
    },
    after: () => $('saImportTitle') || $('saRentman'),
  });
}

function importBox() {
  const r = importResult;
  if (!r || r.month !== viewMonth) return '';
  const counts = [
    plural(r.neu, 'Eintrag neu', 'Einträge neu'),
    r.angepasst ? `${r.angepasst} angepasst` : '',
    r.entfernt ? `${r.entfernt} entfernt` : '',
    r.unveraendert ? `${r.unveraendert} unverändert` : '',
  ].filter(Boolean).join(', ');
  const list = (r.uebersprungen || []).map(u => `<li>${escHtml(u.name)}, ${escHtml(dayLabel(u.day))}: ${escHtml(u.grund)}</li>`).join('');
  const ohne = (r.ohneKonto || []).length
    ? `<p class="sa-import-note">Ohne App-Konto, nicht übernommen: ${escHtml(r.ohneKonto.join(', '))}.</p>` : '';
  const andere = r.andereArten
    ? `<p class="sa-import-note">${escHtml(plural(r.andereArten, 'Eintrag', 'Einträge'))} mit Urlaub, Krankheit oder Korrektur nicht übernommen.</p>` : '';
  return `<section class="sa-import" id="saImport" aria-labelledby="saImportTitle">
    <h3 id="saImportTitle" tabindex="-1">Aus Rentman übernommen</h3>
    <p class="sa-import-counts">${escHtml(counts)}.</p>
    ${list ? `<p class="sa-import-note">Nicht übernommen:</p><ul class="sa-import-list">${list}</ul>` : ''}
    ${ohne}${andere}
  </section>`;
}

async function saveTestUsers() {
  const btn = $('saTestSave'), ok = $('saTestOk');
  const userIds = [...root.querySelectorAll('#saTestUsers input[data-user]')].filter(i => i.checked).map(i => Number(i.dataset.user));
  btn.disabled = true;
  ok.textContent = '';
  showPageError('');
  const r = await api('/api/admin/stunden/testkonten', { method: 'PUT', body: JSON.stringify({ userIds }) });
  btn.disabled = false;
  if (!r.ok) { showPageError(errorText(r)); return; }
  await reloadStatus();
  await loadMonth(viewMonth);
  if ($('saTestOk')) $('saTestOk').textContent = 'Gespeichert';
  if ($('saTestSave')) $('saTestSave').focus();
}

// ===== Fenster: Fokus =====
function rememberOpener() {
  const el = document.activeElement;
  let sel = null;
  if (el && el.dataset) {
    if (el.dataset.edit) sel = `[data-edit="${el.dataset.edit}"]`;
    else if (el.dataset.add) sel = `[data-add="${el.dataset.add}"]`;
    else if (el.dataset.fill !== undefined && el.dataset.user) sel = `[data-add="${el.dataset.user}"]`;
    else if (el.id) sel = `#${el.id}`;
  }
  opener = { el, sel };
}
function restoreFocus(fallback) {
  const o = opener;
  opener = null;
  let target = o && o.el && document.body.contains(o.el) ? o.el : o && o.sel ? root.querySelector(o.sel) : null;
  if (!target && fallback) target = fallback();
  if (target) target.focus();
}
function focusables(box) {
  return [...box.querySelectorAll('button, input, select, textarea, a[href]')].filter(el => {
    if (el.disabled || el.closest('.hidden')) return false;
    if (el.type === 'radio' && !el.checked && box.querySelector(`input[name="${el.name}"]:checked`)) return false;
    return true;
  });
}
function trapTab(e, box) {
  const list = focusables(box);
  if (!list.length) return;
  const first = list[0], last = list[list.length - 1];
  const inside = box.contains(document.activeElement);
  if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus(); }
}

// ===== Bestätigung =====
// opts: title, html (nur eigene Texte, Namen escaped), ok, run() → Fehlertext oder null, after() → Fokusziel nach Erfolg.
function openConfirm(opts) {
  rememberOpener();
  confirmState = opts;
  $('saConfirmTitle').textContent = opts.title;
  $('saConfirmText').innerHTML = opts.html;
  $('saConfirmError').innerHTML = '';
  $('saConfirmOk').textContent = opts.ok;
  $('saConfirmOk').disabled = false;
  $('saConfirm').classList.remove('hidden');
  $('saConfirmCancel').focus();
}
function closeConfirm(restore = true) {
  $('saConfirm').classList.add('hidden');
  const st = confirmState;
  confirmState = null;
  if (restore) restoreFocus();
  return st;
}
async function runConfirm() {
  const st = confirmState;
  if (!st) return;
  const btn = $('saConfirmOk');
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Einen Moment …';
  const err = await st.run().catch(() => FAIL);
  btn.textContent = label;
  btn.disabled = false;
  if (err) { $('saConfirmError').innerHTML = `<div class="alert alert-error" role="alert">${escHtml(err)}</div>`; return; }
  closeConfirm(false);
  restoreFocus(st.after);
}
$('saConfirmCancel').addEventListener('click', () => closeConfirm());
$('saConfirmOk').addEventListener('click', runConfirm);

// ===== Fenster: Eintrag ändern oder nachtragen =====
// Gleiche Regeln wie das Formular der Mitarbeiter (public/js/stunden.js): Event mit Tag aus der Einteilung,
// Pause mit dem gesetzlichen Mindestwert vorbelegt, bis sie von Hand geändert wird; Ende vor Beginn heißt Folgetag.
function eventChoices(userId, entry) {
  const d = details.get(userId);
  const list = (d && d.missing ? d.missing : []).map(m => ({ value: `${m.projectId}|${m.day}`, projectId: m.projectId, name: m.name, day: m.day, group: 'mine' }));
  // Weitere Events des Monats: für Personen, die kurzfristig eingesprungen sind.
  for (const e of d && d.events ? d.events : []) list.push({ value: `${e.projectId}|weitere`, projectId: e.projectId, name: e.name, day: e.day, lastDay: e.lastDay, group: 'other' });
  if (entry && entry.kind === 'event' && !list.some(c => c.value === `${entry.projectId}|${entry.day}`)) {
    list.unshift({ value: `${entry.projectId}|${entry.day}`, projectId: entry.projectId, name: entry.eventName || 'Event', day: entry.day, group: 'mine' });
  }
  return list;
}

const choiceText = c => (c.group === 'other' && c.lastDay && c.lastDay !== c.day
  ? `${c.name}, ${dayLabel(c.day)} bis ${dayLabel(c.lastDay)}` : `${c.name}, ${dayLabel(c.day)}`);
const choiceOptions = list => list.map(c => `<option value="${escHtml(c.value)}">${escHtml(choiceText(c))}</option>`).join('');
// Ohne weitere Events eine schlichte Liste, sonst in zwei Gruppen.
function eventOptions(choices) {
  const mine = choices.filter(c => c.group === 'mine'), other = choices.filter(c => c.group === 'other');
  if (!other.length) return choiceOptions(mine);
  return (mine.length ? `<optgroup label="Eingeteilt">${choiceOptions(mine)}</optgroup>` : '') +
    `<optgroup label="Weitere Events (eingesprungen)">${choiceOptions(other)}</optgroup>`;
}

function openForm(userId, { entry, missing }) {
  rememberOpener();
  const r = data.rows.find(x => x.userId === userId);
  form = { userId, entry: entry || null, pauseTouched: !!entry };
  form.choices = eventChoices(userId, entry);
  $('saEvent').innerHTML = eventOptions(form.choices);
  $('saKindEvent').disabled = !form.choices.length;
  const kind = entry ? entry.kind : missing ? 'event' : 'sonstiges';
  $(kind === 'event' && form.choices.length ? 'saKindEvent' : 'saKindOther').checked = true;
  $('saLabel').value = entry && entry.kind === 'sonstiges' ? entry.label || '' : '';
  $('saModalTitle').textContent = entry ? 'Eintrag ändern' : 'Eintrag nachtragen';
  $('saModalPerson').textContent = r ? r.name : '';
  $('saError').innerHTML = '';
  $('saNote').value = '';
  // Im freigegebenen Monat Pflichtvermerk (der Server prüft auch den Zielmonat).
  const locked = !!data.approved || !!(entry && entry.locked);
  $('saNoteGroup').classList.toggle('hidden', !locked);
  form.noteRequired = locked;
  $('saDeleteBox').classList.toggle('hidden', !entry);
  $('saDelete').textContent = 'Löschen';
  delete $('saDelete').dataset.armed;
  $('saDay').max = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
  if (entry) {
    if (entry.kind === 'event') $('saEvent').value = `${entry.projectId}|${entry.day}`;
    $('saDay').value = entry.day;
    $('saStart').value = entry.start;
    $('saEnd').value = entry.end;
    $('saPause').value = String(entry.pauseMin);
  } else {
    if (missing) $('saEvent').value = `${missing.projectId}|${missing.day}`;
    $('saDay').value = missing ? missing.day : lastDayOfView();
    $('saStart').value = '';
    $('saEnd').value = '';
    $('saPause').value = '0';
  }
  syncKind();
  updateDuration();
  $('saModal').classList.remove('hidden');
  const first = focusables($('saModal'))[0];
  if (first) first.focus();
}

// Ohne Vorgabe: letzter Tag des Monats, im laufenden Monat heute.
function lastDayOfView() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
  if (today.slice(0, 7) === viewMonth) return today;
  const [y, m] = viewMonth.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function presetFromEvent() {
  const c = form.choices.find(x => x.value === $('saEvent').value);
  if (c) $('saDay').value = c.day;
}
function presetPause() {
  if (form.pauseTouched) return;
  const gross = grossOf($('saStart').value, $('saEnd').value);
  $('saPause').value = String(gross === null ? 0 : minPause(gross));
}
function syncKind() {
  const isEvent = $('saKindEvent').checked;
  $('saEventGroup').classList.toggle('hidden', !isEvent);
  $('saLabelGroup').classList.toggle('hidden', isEvent);
}
function updateDuration() {
  const gross = grossOf($('saStart').value, $('saEnd').value);
  const given = Number($('saPause').value || 0);
  const el = $('saDuration');
  if (gross === null || !Number.isFinite(given)) { el.innerHTML = ''; return; }
  // Die gesetzliche Pause wird immer abgezogen, auch wenn weniger eingetragen ist (der Server macht es genauso).
  const legal = minPause(gross), pause = Math.max(given, legal);
  if (gross - pause <= 0) { el.innerHTML = ''; return; }
  const next = toMin($('saEnd').value) < toMin($('saStart').value);
  const notes = [given < legal ? `mit ${legal} min gesetzlicher Pause` : '', next ? 'Ende am nächsten Tag' : ''].filter(Boolean);
  el.innerHTML = `<span class="ms-duration-label">Dauer</span> <strong>${fmt(gross - pause)} h</strong>${notes.map(n => ` <span class="ms-duration-note">${n}</span>`).join('')}`;
}

function closeForm(restore = true) {
  $('saModal').classList.add('hidden');
  const f = form;
  form = null;
  if (restore) restoreFocus();
  return f;
}
const formError = text => { $('saError').innerHTML = text ? `<div class="alert alert-error" role="alert">${escHtml(text)}</div>` : ''; };

async function saveForm() {
  const kind = $('saKindEvent').checked ? 'event' : 'sonstiges';
  const day = $('saDay').value, start = $('saStart').value, end = $('saEnd').value;
  const pauseRaw = $('saPause').value.trim();
  const note = $('saNote').value.trim();
  if (!day) return formError('Bitte den Tag angeben.');
  if (!start || !end) return formError('Bitte Beginn und Ende angeben.');
  if (pauseRaw && !/^\d+$/.test(pauseRaw)) return formError('Die Pause bitte in ganzen Minuten angeben.');
  if (form.noteRequired && !note) { formError('Bitte einen Vermerk angeben.'); $('saNote').focus(); return; }
  const body = { day, start, end, pauseMin: Math.max(pauseRaw ? Number(pauseRaw) : 0, minPause(grossOf(start, end) || 0)), kind };
  if (note) body.note = note;
  if (kind === 'event') {
    const c = form.choices.find(x => x.value === $('saEvent').value);
    if (!c) return formError('Bitte ein Event wählen.');
    body.projectId = c.projectId;
  } else {
    body.label = $('saLabel').value.trim();
    if (!body.label) return formError('Bitte kurz sagen, was gemacht wurde.');
  }
  const entry = form.entry;
  if (!entry) body.userId = form.userId;
  const btn = $('saSave');
  btn.disabled = true;
  btn.textContent = 'Wird gespeichert …';
  const r = await api(entry ? `/api/admin/stunden/eintrag/${entry.id}` : '/api/admin/stunden/eintrag', { method: entry ? 'PUT' : 'POST', body: JSON.stringify(body) });
  btn.disabled = false;
  btn.textContent = 'Speichern';
  if (!r.ok) { formError(errorText(r)); return; }
  const userId = form.userId;
  closeForm(false);
  expanded.add(userId);
  await loadMonth(viewMonth);
  restoreFocus(() => root.querySelector(`tr.sa-row[data-user="${userId}"] .sa-toggle`));
}

// Löschen fragt im Fenster einmal nach („Wirklich löschen“); im freigegebenen Monat mit Vermerk.
async function removeEntry() {
  const btn = $('saDelete');
  const note = $('saNote').value.trim();
  if (form.noteRequired && !note) { formError('Bitte einen Vermerk angeben.'); $('saNote').focus(); return; }
  if (!btn.dataset.armed) { btn.dataset.armed = '1'; btn.textContent = 'Wirklich löschen'; return; }
  btn.disabled = true;
  const r = await api(`/api/admin/stunden/eintrag/${form.entry.id}${note ? `?note=${encodeURIComponent(note)}` : ''}`, { method: 'DELETE' });
  btn.disabled = false;
  if (!r.ok) { formError(errorText(r)); return; }
  const userId = form.userId;
  closeForm(false);
  await loadMonth(viewMonth);
  restoreFocus(() => root.querySelector(`[data-add="${userId}"]`) || root.querySelector(`tr.sa-row[data-user="${userId}"] .sa-toggle`));
}

$('saForm').addEventListener('submit', e => { e.preventDefault(); saveForm(); });
$('saCancel').addEventListener('click', () => closeForm());
$('saDelete').addEventListener('click', removeEntry);
$('saKindEvent').addEventListener('change', () => { syncKind(); presetFromEvent(); updateDuration(); });
$('saKindOther').addEventListener('change', syncKind);
$('saEvent').addEventListener('change', () => { presetFromEvent(); updateDuration(); });
['saStart', 'saEnd'].forEach(id => $(id).addEventListener('input', () => { presetPause(); updateDuration(); }));
$('saPause').addEventListener('input', () => { if (form) form.pauseTouched = true; updateDuration(); });
document.addEventListener('keydown', e => {
  const box = form ? $('saModal') : confirmState ? $('saConfirm') : null;
  if (!box) return;
  if (e.key === 'Escape') { if (form) closeForm(); else closeConfirm(); }
  else if (e.key === 'Tab') trapTab(e, box);
});

init();

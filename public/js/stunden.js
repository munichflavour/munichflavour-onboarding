'use strict';
// Meine Stunden: Mitarbeiter tragen ihre Arbeitszeit ein (GET/POST/PUT/DELETE /api/me/stunden, „Nicht gearbeitet“
// über /api/me/stunden/ausblenden). Monatsleiste, Kopfzahlen „Bisher“ und „Konto“ (nur mit Kontostand), „Noch eintragen“
// aus der Crew-Planung und „Eingetragen“. Bewusst ohne Markierungen oder Warnungen (lange Tage, Pause, Ruhezeit
// sieht nur der Admin). Nach der Freigabe des Monats nur noch lesen.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

const root = document.getElementById('stRoot');
const $ = id => document.getElementById(id);
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const FAIL = 'Das hat nicht geklappt. Bitte noch einmal versuchen.';
const OFFLINE = 'Keine Verbindung. Bitte noch einmal versuchen, sobald du online bist.';

let data = null;          // Antwort von GET /api/me/stunden
let nowMonth = null;      // laufender Monat laut Server (weiter vor geht es nicht)
let viewMonth = null;
let form = null;          // { entry } beim Bearbeiten, sonst {}
let pauseTouched = false; // Pause von Hand geändert: nicht mehr vorbelegen
let opener = null;        // Knopf, der das Fenster geöffnet hat (Fokus kehrt dorthin zurück)

// Gesetzliche Mindestpause wie modules/stunden/rules.js (minPause): über 360 min Dauer 30 min, über 540 min 45 min.
// Sie wird immer abgezogen, mehr Pause bleibt stehen.
const minPause = minutes => (minutes > 540 ? 45 : minutes > 360 ? 30 : 0);
const fmtDur = min => { const a = Math.abs(Math.round(min)); return `${min < 0 ? '-' : ''}${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')} h`; };
const monthName = m => `${MONTHS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
const shiftMonth = (m, d) => {
  const dt = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + d, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
};
const dayLabel = day => `${WEEKDAYS[new Date(day + 'T00:00:00Z').getUTCDay()]} ${day.slice(8, 10)}.${day.slice(5, 7)}.`;
const span = (start, end) => `${start} bis ${end}`;
const toMin = hm => (/^\d{2}:\d{2}$/.test(hm || '') ? +hm.slice(0, 2) * 60 + +hm.slice(3, 5) : null);
// Dauer brutto in Minuten; Ende vor Beginn heißt Folgetag. Ende gleich Beginn lehnt der Server ab
// (rules.js entryTimes: „Ende und Beginn dürfen nicht gleich sein.“), daher hier keine Dauer.
const grossOf = (start, end) => {
  const s = toMin(start), e = toMin(end);
  if (s === null || e === null || s === e) return null;
  return e > s ? e - s : e + 1440 - s;
};
const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ico = name => svgIcon(name, 18, 'aria-hidden="true"');

async function load(month) {
  let res = null;
  try { res = await fetch('/api/me/stunden' + (month ? `?month=${encodeURIComponent(month)}` : ''), { headers: { Accept: 'application/json' } }); } catch { res = null; }
  // Antwort immer ganz lesen (auch Fehler), sonst bleibt die Anfrage im Browser offen.
  const body = res ? await res.json().catch(() => null) : null;
  if (res && res.status === 401) { location.href = '/login.html'; return; }
  if (res && res.status === 404) {
    root.innerHTML = `${head()}<p class="ms-empty">Die Stundenerfassung ist für dich noch nicht freigeschaltet.</p>`;
    return;
  }
  if (!res || !res.ok || !body) {
    if (data) { showPageError(res ? FAIL : OFFLINE); return; }
    root.innerHTML = `${head()}<p class="ms-empty">Konnte nicht geladen werden. Bitte später noch einmal versuchen.</p>`;
    return;
  }
  data = body;
  if (!nowMonth) nowMonth = data.month;
  viewMonth = data.month;
  render();
}

const head = () => '<div class="page-head"><p class="page-meta">Arbeitszeit</p><h2 class="page-title">Meine Stunden</h2></div>';

function showPageError(text) {
  const el = $('stPageError');
  if (el) el.innerHTML = text ? `<div class="alert alert-error" role="alert">${escHtml(text)}</div>` : '';
}

function render() {
  const prev = shiftMonth(viewMonth, -1), next = shiftMonth(viewMonth, 1);
  const atNow = viewMonth >= nowMonth;
  const konto = typeof data.balanceMin === 'number'
    ? `<div class="ms-figure"><span class="ms-figure-label">Konto</span><span class="ms-figure-value" id="stKonto">${fmtDur(data.balanceMin)}</span></div>` : '';
  const action = data.office
    ? `<p class="ms-locked" id="stLocked">${ico('lock')}<span><strong>Über die Verwaltung</strong><span class="ms-locked-sub">Diesen Monat rechnet die Verwaltung ab.</span></span></p>`
    : data.locked
    ? `<p class="ms-locked" id="stLocked">${ico('lock')}<span><strong>Freigegeben</strong><span class="ms-locked-sub">Änderungen nur noch über die Verwaltung.</span></span></p>`
    : `<button class="btn btn-primary ms-add" type="button" id="stAdd">${ico('plus')}Stunden eintragen</button>`;
  root.innerHTML = `${head()}
    <nav class="ms-monthbar" aria-label="Monat wählen">
      <button class="ms-month-btn" type="button" id="stPrev" aria-label="Vormonat, ${escHtml(monthName(prev))}"><span aria-hidden="true">‹</span> ${MONTHS_SHORT[+prev.slice(5, 7) - 1]}</button>
      <span class="ms-month-name" id="stMonthName" aria-live="polite">${escHtml(monthName(viewMonth))}</span>
      <button class="ms-month-btn" type="button" id="stNext" aria-label="Nächster Monat, ${escHtml(monthName(next))}" ${atNow ? 'disabled' : ''}>${MONTHS_SHORT[+next.slice(5, 7) - 1]} <span aria-hidden="true">›</span></button>
    </nav>
    <div class="ms-figures">
      <div class="ms-figure"><span class="ms-figure-label">Bisher</span><span class="ms-figure-value" id="stTotal">${fmtDur(data.totalMin)}</span></div>
      ${konto}
    </div>
    <div class="ms-action">${action}</div>
    <div id="stPageError"></div>
    <section class="ms-section" aria-labelledby="stOpenTitle"><h3 id="stOpenTitle">Noch eintragen</h3><div id="stOpen">${openRows()}</div></section>
    <section class="ms-section" aria-labelledby="stEntriesTitle"><h3 id="stEntriesTitle">Eingetragen</h3><div id="stEntries">${entryRows()}</div></section>`;
  bind();
}

function openRows() {
  if (!data.open.length) return '<p class="ms-empty">Nichts offen.</p>';
  // Im freigegebenen Monat lässt sich nichts mehr eintragen; „Nicht gearbeitet“ bleibt.
  const closed = o => data.locked && o.day.slice(0, 7) === viewMonth;
  return data.open.map((o, i) => `<div class="ms-open-row ${o.overdue ? 'st-row-open' : 'st-row-todo'}">
      <div class="ms-open-info"><div class="ms-open-title">${escHtml(o.name)}</div>
        <div class="ms-open-sub">${escHtml(dayLabel(o.day))}, geplant ${escHtml(span(o.start, o.end))}</div>
        ${o.overdue ? statusChip('open', 'überfällig') : ''}</div>
      <div class="ms-open-actions">
        ${closed(o) ? '' : `<button class="btn btn-accent btn-sm" type="button" data-fill="${i}" aria-label="Eintragen: ${escHtml(o.name)}">Eintragen</button>`}
        <button class="btn btn-secondary btn-sm" type="button" data-dismiss="${i}" aria-label="Nicht gearbeitet: ${escHtml(o.name)}">Nicht gearbeitet</button>
      </div></div>`).join('');
}

const entryTitle = e => (e.kind === 'event' ? e.eventName || 'Event' : e.label || 'Sonstiges');
function entryRows() {
  if (!data.entries.length) return '<p class="ms-empty">In diesem Monat noch nichts eingetragen.</p>';
  const list = [...data.entries].sort((a, b) => (b.day + b.start).localeCompare(a.day + a.start));
  return `<div class="row-list">${list.map(e => `<div class="ms-entry">
      <div class="ms-entry-day">${escHtml(dayLabel(e.day))}</div>
      <div class="ms-entry-info"><div class="ms-entry-title">${escHtml(entryTitle(e))}</div>
        <div class="ms-entry-sub">${escHtml(span(e.start, e.end))}${e.pauseMin ? `, <span class="ms-nowrap">Pause ${e.pauseMin} min</span>` : ''}</div></div>
      <div class="ms-entry-end"><span class="ms-entry-min">${fmtDur(e.minutes)}</span>
        ${e.locked ? '' : `<button class="btn btn-secondary btn-sm ms-edit" type="button" data-edit="${e.id}" aria-label="Bearbeiten: ${escHtml(entryTitle(e))}, ${escHtml(dayLabel(e.day))}">${ico('edit')}<span class="ms-edit-text">Bearbeiten</span></button>`}</div>
    </div>`).join('')}</div>`;
}

function bind() {
  $('stPrev').addEventListener('click', () => load(shiftMonth(viewMonth, -1)));
  $('stNext').addEventListener('click', () => { if (viewMonth < nowMonth) load(shiftMonth(viewMonth, 1)); });
  if ($('stAdd')) $('stAdd').addEventListener('click', () => openForm({}));
  root.querySelectorAll('[data-fill]').forEach(b => b.addEventListener('click', () => openForm({ open: data.open[+b.dataset.fill] })));
  root.querySelectorAll('[data-dismiss]').forEach(b => b.addEventListener('click', () => dismiss(data.open[+b.dataset.dismiss], b)));
  root.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => openForm({ entry: data.entries.find(e => String(e.id) === b.dataset.edit) })));
}

async function dismiss(o, btn) {
  btn.disabled = true;
  showPageError('');
  try {
    const res = await fetch('/api/me/stunden/ausblenden', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ projectId: o.projectId, day: o.day }) });
    if (res.status === 401) { location.href = '/login.html'; return; }
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { showPageError(out.error || FAIL); btn.disabled = false; return; }
    await load(viewMonth);
  } catch {
    showPageError(OFFLINE);
    btn.disabled = false;
  }
}

// ===== Formular (Fenster) =====
// Auswahl „Event“: die offenen Einteilungen, dann weitere Events zum Einspringen (ohne geplante Zeiten),
// beim Bearbeiten zusätzlich das Event des Eintrags.
function eventChoices(entry) {
  const list = data.open.map(o => ({ value: `${o.projectId}|${o.day}`, projectId: o.projectId, name: o.name, day: o.day, start: o.start, end: o.end, group: 'mine' }));
  for (const e of data.events || []) list.push({ value: `${e.projectId}|weitere`, projectId: e.projectId, name: e.name, day: e.day, lastDay: e.lastDay, group: 'other' });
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
  return (mine.length ? `<optgroup label="Deine Einteilungen">${choiceOptions(mine)}</optgroup>` : '') +
    `<optgroup label="Weitere Events (eingesprungen)">${choiceOptions(other)}</optgroup>`;
}

function openForm({ entry, open }) {
  opener = document.activeElement;
  form = { entry: entry || null };
  const choices = eventChoices(entry);
  form.choices = choices;
  $('stEvent').innerHTML = eventOptions(choices);
  $('stKindEvent').disabled = !choices.length;
  // Neu ohne offene Einteilung: eher Lager oder Büro, also Sonstiges. Einspringen wählt man bewusst.
  const kind = entry ? entry.kind : open || data.open.length ? 'event' : 'sonstiges';
  $(kind === 'event' ? 'stKindEvent' : 'stKindOther').checked = true;
  $('stLabel').value = entry && entry.kind === 'sonstiges' ? entry.label || '' : '';
  $('stDay').max = localDay();
  $('stError').innerHTML = '';
  $('stModalTitle').textContent = entry ? 'Eintrag ändern' : 'Stunden eintragen';
  $('stDeleteBox').classList.toggle('hidden', !entry);
  $('stDelete').textContent = 'Löschen';
  delete $('stDelete').dataset.armed;
  if (entry) {
    if (entry.kind === 'event') $('stEvent').value = `${entry.projectId}|${entry.day}`;
    syncEventHint();
    $('stDay').value = entry.day;
    $('stStart').value = entry.start;
    $('stEnd').value = entry.end;
    $('stPause').value = String(entry.pauseMin);
    pauseTouched = true;
  } else if (kind === 'event') {
    if (open) $('stEvent').value = `${open.projectId}|${open.day}`;
    pauseTouched = false;
    presetFromEvent();
  } else {
    $('stDay').value = defaultDay();
    $('stStart').value = '';
    $('stEnd').value = '';
    $('stPause').value = '0';
    pauseTouched = false;
  }
  syncKind();
  updateDuration();
  $('stModal').classList.remove('hidden');
  const first = focusables()[0];
  if (first) first.focus();
}

// Ohne Event: heute, beim Blick in einen früheren Monat dessen letzter Tag.
function defaultDay() {
  const today = localDay();
  if (viewMonth && today.slice(0, 7) !== viewMonth && viewMonth < today.slice(0, 7)) {
    const [y, m] = viewMonth.split('-').map(Number);
    return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  }
  return today;
}

// Event gewählt: Tag, Beginn und Ende aus der Planung, Pause mit dem gesetzlichen Mindestwert.
function presetFromEvent() {
  const c = form.choices.find(x => x.value === $('stEvent').value);
  syncEventHint();
  if (!c) return;
  $('stDay').value = c.day;
  // Eingeteilt: Zeiten aus der Planung. Eingesprungen: keine geplanten Zeiten, also leer lassen.
  $('stStart').value = c.start || '';
  $('stEnd').value = c.end || '';
  pauseTouched = false;
  presetPause();
}

// Hinweis unter der Auswahl, wenn ein Event ohne eigene Einteilung gewählt ist.
function syncEventHint() {
  const c = form && form.choices.find(x => x.value === $('stEvent').value);
  $('stEventHint').classList.toggle('hidden', !c || c.group !== 'other');
}

function presetPause() {
  if (pauseTouched) return;
  const gross = grossOf($('stStart').value, $('stEnd').value);
  $('stPause').value = String(gross === null ? 0 : minPause(gross));
}

function syncKind() {
  const isEvent = $('stKindEvent').checked;
  $('stEventGroup').classList.toggle('hidden', !isEvent);
  $('stLabelGroup').classList.toggle('hidden', isEvent);
}

function updateDuration() {
  const gross = grossOf($('stStart').value, $('stEnd').value);
  const given = Number($('stPause').value || 0);
  const el = $('stDuration');
  if (gross === null || !Number.isFinite(given)) { el.innerHTML = ''; return; }
  // Die gesetzliche Pause wird immer abgezogen, auch wenn weniger eingetragen ist (der Server macht es genauso).
  const legal = minPause(gross), pause = Math.max(given, legal);
  if (gross - pause <= 0) { el.innerHTML = ''; return; }
  const next = toMin($('stEnd').value) < toMin($('stStart').value);
  const notes = [given < legal ? `mit ${legal} min gesetzlicher Pause` : '', next ? 'Ende am nächsten Tag' : ''].filter(Boolean);
  el.innerHTML = `<span class="ms-duration-label">Dauer</span> <strong>${fmtDur(gross - pause)}</strong>${notes.map(n => ` <span class="ms-duration-note">${n}</span>`).join('')}`;
}

// Fenster schließen. restore = false: der Aufrufer lädt neu und gibt den Fokus danach mit restoreFocus() zurück.
function closeForm(restore = true) {
  $('stModal').classList.add('hidden');
  form = null;
  if (restore) restoreFocus();
}

// Fokus zurück an den Knopf, der das Fenster geöffnet hat; ist er nach dem Neuladen weg, an „Stunden eintragen“
// (im freigegebenen Monat an die Monatsleiste).
function restoreFocus() {
  const target = opener && document.body.contains(opener) ? opener : $('stAdd') || $('stPrev');
  opener = null;
  if (target) target.focus();
}

// Bedienbare Elemente im Fenster in Tab-Reihenfolge (von einer Radiogruppe nur die gewählte Option).
function focusables() {
  return [...$('stModal').querySelectorAll('button, input, select, textarea, a[href]')].filter(el => {
    if (el.disabled || el.closest('.hidden')) return false;
    if (el.type === 'radio' && !el.checked && document.querySelector(`input[name="${el.name}"]:checked`)) return false;
    return true;
  });
}

// Tab bleibt im Fenster.
function trapTab(e) {
  const list = focusables();
  if (!list.length) return;
  const first = list[0], last = list[list.length - 1];
  const inside = $('stModal').contains(document.activeElement);
  if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus(); }
}

const formError = text => { $('stError').innerHTML = text ? `<div class="alert alert-error" role="alert">${escHtml(text)}</div>` : ''; };

async function save() {
  const kind = $('stKindEvent').checked ? 'event' : 'sonstiges';
  const day = $('stDay').value, start = $('stStart').value, end = $('stEnd').value;
  const pauseRaw = $('stPause').value.trim();
  if (!day) return formError('Bitte den Tag angeben.');
  if (!start || !end) return formError('Bitte Beginn und Ende angeben.');
  if (pauseRaw && !/^\d+$/.test(pauseRaw)) return formError('Die Pause bitte in ganzen Minuten angeben.');
  const body = { day, start, end, pauseMin: Math.max(pauseRaw ? Number(pauseRaw) : 0, minPause(grossOf(start, end) || 0)), kind };
  if (kind === 'event') {
    const c = form.choices.find(x => x.value === $('stEvent').value);
    if (!c) return formError('Bitte ein Event wählen.');
    body.projectId = c.projectId;
  } else {
    body.label = $('stLabel').value.trim();
    if (!body.label) return formError('Bitte kurz sagen, was du gemacht hast.');
  }
  const entry = form.entry;
  const btn = $('stSave');
  btn.disabled = true;
  btn.textContent = 'Wird gespeichert …';
  try {
    const res = await fetch(entry ? `/api/me/stunden/${entry.id}` : '/api/me/stunden', { method: entry ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
    if (res.status === 401) { location.href = '/login.html'; return; }
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { formError(out.error || FAIL); return; }
    closeForm(false);
    await load(day.slice(0, 7));
    restoreFocus();
  } catch {
    formError(OFFLINE);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Speichern';
  }
}

// Löschen fragt im Fenster einmal nach („Wirklich löschen“).
async function remove() {
  const btn = $('stDelete');
  if (!btn.dataset.armed) { btn.dataset.armed = '1'; btn.textContent = 'Wirklich löschen'; return; }
  const entry = form.entry;
  btn.disabled = true;
  try {
    const res = await fetch(`/api/me/stunden/${entry.id}`, { method: 'DELETE', headers: { Accept: 'application/json' } });
    if (res.status === 401) { location.href = '/login.html'; return; }
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { formError(out.error || FAIL); return; }
    closeForm(false);
    await load(viewMonth);
    restoreFocus();
  } catch {
    formError(OFFLINE);
  } finally {
    btn.disabled = false;
  }
}

$('stForm').addEventListener('submit', e => { e.preventDefault(); save(); });
$('stCancel').addEventListener('click', closeForm);
$('stDelete').addEventListener('click', remove);
$('stKindEvent').addEventListener('change', () => { syncKind(); presetFromEvent(); updateDuration(); });
$('stKindOther').addEventListener('change', syncKind);
$('stEvent').addEventListener('change', () => { presetFromEvent(); updateDuration(); });
['stStart', 'stEnd'].forEach(id => $(id).addEventListener('input', () => { presetPause(); updateDuration(); }));
$('stPause').addEventListener('input', () => { pauseTouched = true; updateDuration(); });
document.addEventListener('keydown', e => {
  if (!form) return;
  if (e.key === 'Escape') closeForm();
  else if (e.key === 'Tab') trapTab(e);
});

load();

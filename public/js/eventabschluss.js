'use strict';
// Abschlussliste eines Events: Verbrauch, Auftragszeit, Besonderheiten. Mitarbeiter füllen sie noch vor Ort aus,
// der Admin kann dieselbe Seite zum Bearbeiten nutzen. Eingaben bleiben als Entwurf im Browser, bis sie abgeschickt sind.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

const projectId = new URLSearchParams(location.search).get('id') || '';
const root = document.getElementById('eaRoot');
const MAX_OTHER = 10;
let detail = null, isAdmin = false, state = null, days = [];
const draftKey = () => `ea-entwurf-${projectId}`;

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (res.status === 401) { location.href = '/login.html'; return null; }
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

function message(title, text) {
  root.innerHTML = `<div class="ea-head"><h2 class="page-title">${escHtml(title)}</h2></div><p class="ea-note">${escHtml(text)}</p>`;
}

async function init() {
  const me = await getJson('/api/me');
  if (!me) return;
  isAdmin = me.ok && me.data.role === 'admin';
  const back = document.getElementById('backLink');
  // Oben rechts immer zur eigenen Startseite; Admins kommen aus den Eventabschlüssen und haben dorthin „‹ Eventabschlüsse“.
  back.href = isAdmin ? '/admin.html' : '/employee.html';
  const r = await getJson(`/api/eventabschluss/event/${encodeURIComponent(projectId)}`);
  if (!r) return;
  if (r.status === 404) return message('Nicht gefunden', 'Dieses Event gibt es für dich nicht. Vielleicht wurde die Einteilung in Rentman geändert.');
  if (!r.ok) return message('Fehler', 'Die Liste konnte nicht geladen werden. Bitte später noch einmal versuchen.');
  detail = r.data;
  render();
}

// Rücksprung nach dem Abschicken und „‹ Eventabschlüsse“ (nur Admins): die Liste des Events in den Eventabschlüssen.
const listUrl = () => `/admin.html#eventabschluss=${encodeURIComponent(projectId)}`;
function head() {
  const e = detail.event;
  return `${isAdmin ? `<a class="ea-crumb" href="${listUrl()}">‹ Eventabschlüsse</a>` : ''}<div class="ea-head"><p class="page-meta">Abschlussliste</p><h2 class="page-title">${escHtml(e.name)}</h2>
    <p class="page-meta">${escHtml(eaDay(e.start))}${e.number ? ', Rentman ' + escHtml(e.number) : ''}</p></div>`;
}

function render() {
  const rep = detail.report;
  const done = rep && rep.status !== 'offen';
  if (done && !(isAdmin && rep.status === 'eingegangen')) return renderRead();
  if (!isAdmin && !detail.event.fillable) {
    root.innerHTML = head() + '<p class="ea-note">Die Liste kann erst am letzten Event-Tag ausgefüllt werden.</p>';
    return;
  }
  state = initialState();
  days = [...new Set(detail.crew.map(c => eaIsoDay(c.start)).concat(state.times.map(t => t.day)))].sort();
  renderForm();
}

function renderRead() {
  const rep = detail.report;
  const text = rep.status === 'ohne'
    ? `Diese Liste wurde vom Admin ohne Angaben geschlossen${rep.reason ? ': ' + rep.reason : '.'}`
    : `Ausgefüllt von ${rep.byName || 'jemandem'} um ${eaTime(rep.at)}.`;
  root.innerHTML = head() + `<div class="ea-info" role="status">${escHtml(text)}</div>`
    + (detail.summary ? `<pre class="ea-summary">${escHtml(detail.summary)}</pre>` : '');
}

// ---- Daten ----
// Namen aus der Crew-Planung, Zeiten trägt das Team selbst ein (geplant ist nicht gearbeitet).
// Ausgeblendete Rentman-Personen (Platzhalter wie „Aushilfe“) kommen nicht in die Liste.
function fromCrew() {
  return detail.crew.filter(c => !c.ignored).map(c => ({ name: c.name, crewId: c.crewId, day: eaIsoDay(c.start), arrive: '', leave: '' }));
}
function initialState() {
  const blank = { counts: {}, other: [{ label: '', qty: '' }],
    times: fromCrew(), issues: { any: null, list: [], text: '' } };
  const base = detail.report && detail.report.data ? toForm(detail.report.data) : blank;
  if (isAdmin) return base;
  try {
    const d = JSON.parse(localStorage.getItem(draftKey()) || 'null');
    if (d && typeof d === 'object' && d.times && d.counts && d.other) return d.diverse ? { ...toForm({ ...d, counts: [] }), counts: d.counts } : d;
  } catch { /* kaputter Entwurf: ignorieren */ }
  return base;
}
function toForm(data) {
  const other = (data.other || []).map(o => ({ ...o }));
  // Ältere Listen hatten ein eigenes Feld „Diverse Getränke“: beim Bearbeiten als Zeile unter Sonstige Getränke.
  if (data.diverse && (data.diverse.n || data.diverse.text)) {
    other.unshift({ label: data.diverse.text || 'Diverse Getränke', qty: data.diverse.n ? `${data.diverse.n} Flaschen` : '' });
  }
  if (!other.length) other.push({ label: '', qty: '' });
  // Gespeichert sind nur Werte über 0: Felder einer schon abgeschickten Liste ohne Wert waren 0.
  const counts = Object.fromEntries(detail.fields.counts.map(f => [f.key, '0']));
  for (const c of data.counts || []) counts[c.key] = String(c.n);
  return { counts, other, times: (data.times || []).map(t => ({ ...t })),
    issues: { any: data.issues ? data.issues.any : null, list: [...((data.issues && data.issues.list) || [])], text: (data.issues && data.issues.text) || '' } };
}
function saveDraft() {
  if (isAdmin) return;
  try { localStorage.setItem(draftKey(), JSON.stringify(state)); } catch { /* Speicher voll oder gesperrt */ }
}

// Wie hoursOf auf dem Server: echte Zeit, auch in der Nacht der Zeitumstellung.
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
function minutes(t) {
  const { arrive, leave } = t;
  if (!/^\d\d:\d\d$/.test(arrive || '') || !/^\d\d:\d\d$/.test(leave || '')) return null;
  if (arrive === leave) return 0;
  const day = /^\d{4}-\d\d-\d\d$/.test(t.day || '') ? t.day : '2026-01-01';
  const next = new Date(Date.parse(day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  return Math.round((berlinMs(leave < arrive ? next : day, leave) - berlinMs(day, arrive)) / 60000);
}
const fmtH = min => (min === null ? '' : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')} h`);

// ---- Formular ----
function numField(f) {
  const id = `n-${f.key.replace(':', '-')}`;
  return `<div class="ea-num"><label for="${id}">${escHtml(f.label)}</label>
    <input type="text" id="${id}" inputmode="numeric" pattern="[0-9]*" autocomplete="off" required
      data-count="${escHtml(f.key)}" value="${escHtml(state.counts[f.key] || '')}"></div>`;
}
const andList = list => (list.length > 1 ? `${list.slice(0, -1).join(', ')} und ${list[list.length - 1]}` : list[0] || '');

// Verbrauch: nur, was laut Rentman gebucht ist (sonst alle Standardfelder). Sonstige Getränke gibt es immer.
function consumptionHtml(F) {
  const gesamt = F.counts.filter(c => c.section === 'gesamt');
  const flaschen = F.counts.filter(c => c.section !== 'gesamt');
  let html = '';
  if (gesamt.length) {
    html += `<div class="ea-sub">${F.source === 'rentman' ? 'Anzahl insgesamt in Stück' : 'Cocktails, Smoothies und Aperitifs in Stück'}</div>
      <div class="ea-grid ${F.source === 'rentman' ? '' : 'three'}">${gesamt.map(numField).join('')}</div>`;
  }
  if (flaschen.length) {
    html += `<div class="ea-sub">Getränke in Flaschen, jede Flasche zählt</div>
    <div class="ea-grid">${flaschen.map(numField).join('')}</div>`;
  }
  if (F.pauschal.length) html += `<p class="ea-note ea-pauschal">${escHtml(andList(F.pauschal))}: wird pauschal abgerechnet, hier nichts zählen.</p>`;
  return html;
}

function renderForm() {
  const F = detail.fields;
  root.innerHTML = head() + `
    <form id="eaForm" novalidate>
      <section class="ea-section" aria-labelledby="s1"><h2 id="s1">Verbrauch von Getränken</h2>
        <p class="ea-note ea-other-hint">Bitte jedes Feld ausfüllen, auch wenn es 0 war.</p>
        ${consumptionHtml(F)}
        <div class="ea-sub">Sonstige Getränke</div>
        <p class="ea-note ea-other-hint">Was es sonst noch gab, mit Menge.</p>
        <div id="otherList"></div>
        <button type="button" class="btn btn-secondary btn-sm ea-add" id="addOther">Weiteres Getränk hinzufügen</button>
      </section>
      <section class="ea-section" aria-labelledby="s2"><h2 id="s2">Auftragszeit</h2>
        <div id="timeList"></div>
        <div class="ea-total" id="timeTotal"></div>
        <button type="button" class="btn btn-secondary btn-sm ea-add" id="addPerson">Person hinzufügen</button>
      </section>
      <section class="ea-section" aria-labelledby="s3"><h2 id="s3">Besonderheiten / Probleme</h2>
        <div class="ea-choice" role="radiogroup" aria-labelledby="s3">
          <label><input type="radio" name="any" value="nein" ${state.issues.any === false ? 'checked' : ''}> Nein</label>
          <label><input type="radio" name="any" value="ja" ${state.issues.any === true ? 'checked' : ''}> Ja</label>
        </div>
        <div id="issueBox" class="${state.issues.any ? '' : 'hidden'}">
          <div class="ea-checks">${F.issues.map(i => `<label class="ea-check"><input type="checkbox" value="${i.key}" ${state.issues.list.includes(i.key) ? 'checked' : ''}> ${escHtml(i.label)}</label>`).join('')}</div>
          <div class="form-group" style="margin-top:var(--sp-4);"><label for="issueText">Was war los?</label>
            <textarea id="issueText" maxlength="2000" rows="4">${escHtml(state.issues.text)}</textarea></div>
        </div>
      </section>
      <div id="formError" class="alert alert-error hidden" role="alert"></div>
      <div class="ea-actions">
        <button type="submit" class="btn btn-accent btn-full" id="submitBtn">${isAdmin ? 'Änderungen speichern' : 'Abschlussliste abschicken'}</button>
        ${isAdmin ? '' : '<p class="ea-note">Deine Eingaben bleiben auf diesem Gerät gespeichert, bis du abschickst.</p>'}
      </div>
    </form>`;
  renderOther();
  renderTimes();
  const form = document.getElementById('eaForm');
  form.addEventListener('input', onInput);
  form.addEventListener('change', onInput);
  form.addEventListener('submit', e => { e.preventDefault(); askSubmit(); });
  document.getElementById('addOther').addEventListener('click', () => {
    if (state.other.length >= MAX_OTHER) return;
    state.other.push({ label: '', qty: '' }); saveDraft(); renderOther();
    document.querySelector('#otherList .ea-other:last-child input').focus();
  });
  document.getElementById('addPerson').addEventListener('click', () => {
    const last = state.times[state.times.length - 1];
    state.times.push({ name: '', crewId: null, day: last ? last.day : days[days.length - 1] || eaIsoDay(detail.event.start), arrive: '', leave: '' });
    saveDraft(); renderTimes();
    document.querySelector('#timeList .ea-time:last-child input').focus();
  });
}

function renderOther() {
  document.getElementById('otherList').innerHTML = state.other.map((o, i) => `<div class="ea-other">
    <div class="form-group" style="margin:0"><label for="ol-${i}">Getränk</label><input type="text" id="ol-${i}" maxlength="100" data-other="${i}" data-field="label" value="${escHtml(o.label)}"></div>
    <div class="form-group" style="margin:0"><label for="oq-${i}">Menge</label><input type="text" id="oq-${i}" maxlength="50" data-other="${i}" data-field="qty" value="${escHtml(o.qty)}"></div>
    <button type="button" class="btn btn-secondary btn-sm ea-remove" data-remove-other="${i}" aria-label="Zeile ${i + 1} entfernen">×</button></div>`).join('');
  document.getElementById('addOther').classList.toggle('hidden', state.other.length >= MAX_OTHER);
  document.querySelectorAll('[data-remove-other]').forEach(b => b.addEventListener('click', () => {
    // Eine leere Zeile bleibt immer stehen.
    state.other.splice(Number(b.dataset.removeOther), 1);
    if (!state.other.length) state.other.push({ label: '', qty: '' });
    saveDraft(); renderOther();
  }));
}

function renderTimes() {
  const multi = days.length > 1;
  document.getElementById('timeList').innerHTML = state.times.map((t, i) => `<div class="ea-time">
    <div class="ea-time-top"><div class="form-group"><label for="tn-${i}">Name</label><input type="text" id="tn-${i}" maxlength="100" data-time="${i}" data-field="name" value="${escHtml(t.name)}"></div>
      <button type="button" class="btn btn-secondary btn-sm ea-remove" data-remove-time="${i}">Entfernen</button></div>
    <div class="ea-time-row ${multi ? 'with-day' : ''}">
      ${multi ? `<div class="form-group ea-day"><label for="td-${i}">Tag</label><select id="td-${i}" data-time="${i}" data-field="day">${days.map(d => `<option value="${escHtml(d)}" ${d === t.day ? 'selected' : ''}>${escHtml(eaDay(d + 'T12:00:00Z'))}</option>`).join('')}</select></div>` : ''}
      <div class="form-group"><label for="ta-${i}">Ankunft</label><input type="time" id="ta-${i}" data-time="${i}" data-field="arrive" value="${escHtml(t.arrive)}"></div>
      <div class="form-group"><label for="tl-${i}">Abfahrt</label><input type="time" id="tl-${i}" data-time="${i}" data-field="leave" value="${escHtml(t.leave)}"></div>
      <div class="ea-hours" id="th-${i}">${fmtH(minutes(t))}</div>
    </div></div>`).join('') || '<p class="ea-note">Noch niemand eingetragen.</p>';
  document.querySelectorAll('[data-remove-time]').forEach(b => b.addEventListener('click', () => {
    state.times.splice(Number(b.dataset.removeTime), 1); saveDraft(); renderTimes();
  }));
  updateTotal();
}
function updateTotal() {
  const all = state.times.map(t => minutes(t)).filter(m => m !== null);
  document.getElementById('timeTotal').textContent = state.times.length > 1 && all.length ? `Zusammen ${fmtH(all.reduce((a, b) => a + b, 0))}` : '';
}

function onInput(e) {
  const el = e.target;
  if (el.dataset.count !== undefined) {
    const digits = el.value.replace(/\D/g, '');   // nur ganze Zahlen ab 0
    if (digits !== el.value) el.value = digits;
    state.counts[el.dataset.count] = digits;
  }
  if (el.dataset.other !== undefined) state.other[Number(el.dataset.other)][el.dataset.field] = el.value;
  if (el.dataset.time !== undefined) {
    const i = Number(el.dataset.time);
    state.times[i][el.dataset.field] = el.value;
    const h = document.getElementById(`th-${i}`);
    if (h) h.textContent = fmtH(minutes(state.times[i]));
    updateTotal();
  }
  if (el.name === 'any') {
    state.issues.any = el.value === 'ja';
    document.getElementById('issueBox').classList.toggle('hidden', !state.issues.any);
  }
  if (el.closest('.ea-check')) state.issues.list = [...document.querySelectorAll('.ea-check input:checked')].map(c => c.value);
  if (el.id === 'issueText') state.issues.text = el.value;
  saveDraft();
}

// ---- Abschicken ----
function showError(text) {
  const box = document.getElementById('formError');
  box.textContent = text; box.classList.remove('hidden');
  box.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
function askSubmit() {
  document.getElementById('formError').classList.add('hidden');
  // Jedes Zählfeld ist Pflicht (0 erlaubt), nur „Sonstige Getränke“ darf leer bleiben.
  const missing = detail.fields.counts.find(f => !String(state.counts[f.key] ?? '').trim());
  if (missing) {
    showError(`Verbrauch: Bitte bei „${missing.label}“ eine Zahl eintragen, auch 0.`);
    document.querySelector(`[data-count="${CSS.escape(missing.key)}"]`)?.focus({ preventScroll: true });
    return;
  }
  if (state.issues.any === null) return showError('Besonderheiten: Bitte Nein oder Ja wählen.');
  if (state.issues.any && !state.issues.text.trim()) return showError('Bitte kurz beschreiben, was los war.');
  if (state.times.some(t => !t.name.trim())) return showError('Auftragszeit: Bitte bei jeder Person einen Namen eintragen.');
  if (state.times.some(t => !/^\d\d:\d\d$/.test(t.arrive || '') || !/^\d\d:\d\d$/.test(t.leave || ''))) return showError('Auftragszeit: Bitte bei jeder Person Ankunft und Abfahrt eintragen.');
  if (isAdmin) return send();
  const modal = document.getElementById('confirmModal');
  modal.classList.remove('hidden');
  document.getElementById('confirmYes').focus();
}
document.getElementById('confirmNo').addEventListener('click', () => document.getElementById('confirmModal').classList.add('hidden'));
document.getElementById('confirmYes').addEventListener('click', () => { document.getElementById('confirmModal').classList.add('hidden'); send(); });

async function send() {
  const btn = document.getElementById('submitBtn');
  btn.disabled = true;
  const { diverse: _alt, ...rest } = state;
  const body = { ...rest, other: state.other.filter(o => o.label.trim() || o.qty.trim()), shown: detail.fields.counts };
  let res, data = {};
  try {
    res = await fetch(isAdmin ? `/api/admin/eventabschluss/${encodeURIComponent(projectId)}` : `/api/eventabschluss/event/${encodeURIComponent(projectId)}`,
      { method: isAdmin ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    data = await res.json().catch(() => ({}));
  } catch {
    btn.disabled = false;
    return showError('Keine Verbindung. Deine Eingaben sind gespeichert, bitte gleich noch einmal abschicken.');
  }
  if (res.ok) {
    if (!isAdmin) try { localStorage.removeItem(draftKey()); } catch { /* egal */ }
    location.href = isAdmin ? listUrl() : '/employee.html';
    return;
  }
  btn.disabled = false;
  if (res.status === 409) {
    try { localStorage.removeItem(draftKey()); } catch { /* egal */ }
    const r = await getJson(`/api/eventabschluss/event/${encodeURIComponent(projectId)}`);
    if (r && r.ok) { detail = r.data; renderRead(); }
    root.insertAdjacentHTML('afterbegin', `<div class="alert alert-error" role="alert">${escHtml(data.error || 'Die Liste ist schon ausgefüllt.')}</div>`);
    window.scrollTo(0, 0);
    return;
  }
  showError(data.error || 'Abschicken hat nicht geklappt. Bitte noch einmal versuchen.');
}

init();

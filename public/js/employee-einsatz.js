'use strict';
// Mitarbeiter: Einsätze in der App (nur Testpersonen). Verfügbarkeitsanfragen je Tag beantworten (unter „Zu erledigen“),
// Einsatz absagen mit Grund. Nutzt apiFetch, todoCounts, renderStatus, loadEvents aus employee.js und escHtml, eaDay,
// eaTime, statusChip aus shared.js. Wird vor employee.js geladen; alles läuft erst beim Aufruf.

let eiMine = null;            // Zusatz aus /api/eventabschluss/mine: cancel, cancelUntil, officePhone (nur Testpersonen)
let eiAsks = [];
const eiEditing = new Set();  // Anfragen, die gerade geändert werden
const eiDraft = {};           // gewählte Antworten je Anfrage und Tag, bevor sie gesendet sind
const eiJustSent = new Set(); // gerade beantwortet: bleibt bis zum Neuladen unter „Zu erledigen“ stehen

async function loadEinsatzAnfragen() {
  const r = await apiFetch('/api/einsatz/anfragen');
  eiAsks = r && Array.isArray(r.anfragen) ? r.anfragen : null;
  renderEinsatzAnfragen();
}

const eiSpanText = (start, end) => (eaIsoDay(start) === eaIsoDay(end) || Date.parse(end) - Date.parse(start) <= 86400000
  ? `${eaDay(start)}, ${eaTime(start)} bis ${eaTime(end)} Uhr` : `${eaDay(start)} ${eaTime(start)} bis ${eaDay(end)} ${eaTime(end)} Uhr`);
const EI_SYNC = { ok: 'In Rentman eingetragen', pending: 'Wird an Rentman übertragen', error: 'Noch nicht übertragen, die App versucht es weiter' };

function eiAskCard(a) {
  const edit = !a.done || eiEditing.has(a.id);
  const head = `<div class="ea-open-title">${escHtml(a.projectName || 'Verfügbarkeitsanfrage')}</div>
    <div class="ea-open-sub">${escHtml([eiSpanText(a.start, a.end), a.fn].filter(Boolean).join(', '))}</div>
    ${a.expiration ? `<div class="ea-open-sub">Bitte antworten bis ${escHtml(eaDay(a.expiration))} ${escHtml(eaTime(a.expiration))} Uhr</div>` : ''}
    ${a.remark ? `<p class="ei-ask-msg">${escHtml(a.remark)}</p>` : ''}`;
  if (!edit) {
    const fromApp = a.days.some(d => d.answer);
    const lines = fromApp ? a.days.map(d => `<li>${a.days.length > 1 ? `<span class="ei-ask-label">${escHtml(eaDay(d.start))}</span>` : ''}
        ${statusChip(d.answer === 'yes' ? 'done' : 'none', d.answer === 'yes' ? 'Ich kann' : 'Ich kann nicht')}</li>`).join('')
      : `<li>${statusChip(a.rentmanAnswer === 'yes' ? 'done' : 'none', a.rentmanAnswer === 'yes' ? 'Ich kann' : 'Ich kann nicht')} <span class="ea-open-sub">in Rentman beantwortet</span></li>`;
    const sync = fromApp ? a.days.map(d => d.sync).reduce((m, s) => (s === 'error' || m === 'error' ? 'error' : s === 'pending' || m === 'pending' ? 'pending' : 'ok'), 'ok') : null;
    return `<div class="ea-open ei-ask ei-ask-answered" data-ask="${escHtml(a.id)}"><div class="ea-open-info">${head}
      <div class="ei-ask-done"><ul class="ei-ask-list">${lines}</ul>
        ${a.note ? `<p class="ei-ask-msg">Deine Notiz: ${escHtml(a.note)}</p>` : ''}
        ${sync ? `<p class="ea-open-sub${sync === 'error' ? ' ei-ask-err' : ''}">${escHtml(EI_SYNC[sync])}</p>` : ''}</div></div>
      <button type="button" class="btn btn-secondary btn-sm" data-ask-edit="${escHtml(a.id)}">Ändern</button></div>`;
  }
  const draft = eiDraft[a.id] || (eiDraft[a.id] = Object.fromEntries(a.days.map(d => [d.day, d.answer])));
  const pick = (d, val, label) => `<button type="button" class="btn btn-sm ei-pick${draft[d.day] === val ? ' is-on' : ''}" aria-pressed="${draft[d.day] === val}"
      data-ask="${escHtml(a.id)}" data-day="${escHtml(d.day)}" data-val="${val}">${label}</button>`;
  const days = a.days.map(d => `<div class="ei-ask-day">
      <span class="ei-ask-label">${escHtml(a.days.length > 1 ? eiSpanText(d.start, d.end) : `${eaTime(d.start)} bis ${eaTime(d.end)} Uhr`)}</span>
      <span class="ei-ask-picks">${pick(d, 'yes', 'Ich kann')}${pick(d, 'no', 'Ich kann nicht')}</span></div>`).join('');
  const complete = a.days.every(d => draft[d.day]);
  return `<div class="ea-open ei-ask" data-ask="${escHtml(a.id)}"><div class="ea-open-info">${head}
    ${statusChip('todo', a.done ? 'ändern' : 'offen')}
    <div class="ei-ask-days">${days}</div>
    ${a.days.length > 1 ? `<button type="button" class="btn btn-secondary btn-sm ei-all" data-all="${escHtml(a.id)}">Ich kann alle Tage</button>` : ''}
    <div class="form-group ei-ask-notegroup"><label for="eiNote-${escHtml(a.id)}">Notiz (freiwillig)</label>
      <input type="text" class="ei-ask-note" id="eiNote-${escHtml(a.id)}" maxlength="300" autocomplete="off" placeholder="z. B. Erst ab 12 Uhr" value="${escHtml(a.note || '')}"></div>
    <div class="alert alert-error hidden" role="alert"></div>
    <div class="ei-ask-actions"><button type="button" class="btn btn-accent btn-sm" data-send="${escHtml(a.id)}"${complete ? '' : ' disabled'}>Antwort senden</button>
      ${a.done ? `<button type="button" class="btn btn-secondary btn-sm" data-cancel-edit="${escHtml(a.id)}">Abbrechen</button>` : ''}</div>
  </div></div>`;
}

function renderEinsatzAnfragen() {
  const top = document.getElementById('einsatzTodo'), done = document.getElementById('einsatzDone');
  const list = eiAsks || [];
  // Offene und gerade beantwortete unter „Zu erledigen“, ältere Antworten eingeklappt unter „Deine Antworten“.
  const atTop = a => !a.done || eiEditing.has(a.id) || eiJustSent.has(a.id);
  top.innerHTML = list.filter(atTop).map(eiAskCard).join('');
  const rest = list.filter(a => !atTop(a));
  done.innerHTML = rest.map(eiAskCard).join('');
  document.getElementById('einsatzDoneN').textContent = rest.length ? `(${rest.length})` : '';
  document.getElementById('einsatzDoneSection').classList.toggle('hidden', !rest.length);
  todoCounts.einsatz = eiAsks ? list.filter(a => !a.done).length : null;
  const box = document.getElementById('annTop');
  box.querySelectorAll('.ei-pick').forEach(b => b.addEventListener('click', () => {
    eiDraft[b.dataset.ask][b.dataset.day] = b.dataset.val;
    eiKeepNote(b.dataset.ask); renderEinsatzAnfragen();
  }));
  box.querySelectorAll('[data-all]').forEach(b => b.addEventListener('click', () => {
    const d = eiDraft[b.dataset.all]; Object.keys(d).forEach(k => { d[k] = 'yes'; });
    eiKeepNote(b.dataset.all); renderEinsatzAnfragen();
  }));
  box.querySelectorAll('[data-ask-edit]').forEach(b => b.addEventListener('click', () => {
    const a = eiAsks.find(x => x.id === b.dataset.askEdit);
    eiEditing.add(a.id); eiDraft[a.id] = Object.fromEntries(a.days.map(d => [d.day, d.answer])); renderEinsatzAnfragen();
  }));
  box.querySelectorAll('[data-cancel-edit]').forEach(b => b.addEventListener('click', () => { eiEditing.delete(b.dataset.cancelEdit); renderEinsatzAnfragen(); }));
  box.querySelectorAll('[data-send]').forEach(b => b.addEventListener('click', () => eiSend(b)));
  renderStatus();
}
// Notiz beim Neuzeichnen nicht verlieren.
function eiKeepNote(id) {
  const input = document.getElementById(`eiNote-${id}`);
  const a = eiAsks.find(x => x.id === id);
  if (input && a) a.note = input.value;
}

async function eiSend(btn) {
  const id = btn.dataset.send;
  const card = btn.closest('.ei-ask');
  const err = card.querySelector('.alert-error');
  const answers = Object.entries(eiDraft[id]).map(([day, answer]) => ({ day, answer }));
  btn.disabled = true;
  btn.textContent = 'Wird gesendet …';
  const r = await apiFetch(`/api/einsatz/anfragen/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ answers, note: card.querySelector('.ei-ask-note').value }) });
  if (!r || !r.ok) {
    err.textContent = (r && r.data && r.data.error) || 'Keine Verbindung. Bitte noch einmal versuchen.';
    err.classList.remove('hidden');
    btn.disabled = false; btn.textContent = 'Antwort senden';
    return;
  }
  eiEditing.delete(id); delete eiDraft[id]; eiJustSent.add(id);
  eiAsks = eiAsks.map(a => (a.id === id ? r.data.anfrage : a));
  renderEinsatzAnfragen();
}

// ===== Einsatz absagen (in „Deine Events“) =====
// Ab 48 Stunden vor Beginn nur noch per Anruf im Büro. Abgelehnte Absagen können neu angefragt werden.
function eiCancelBlock(e, btnClass = 'btn-secondary') {
  if (!eiMine || Date.parse(e.myStart) <= Date.now()) return '';
  const c = (eiMine.cancel || {})[e.projectId];
  if (c && c.state === 'angefragt') {
    return `<div class="ei-cancel-state"><span>Absage angefragt, du bist weiter eingeteilt</span>
      <button type="button" class="btn ${btnClass} btn-sm" onclick="eiWithdraw(${Number(c.id)})">Zurückziehen</button></div>`;
  }
  const until = (eiMine.cancelUntil || {})[e.projectId];
  const rejected = c && c.state === 'abgelehnt' ? '<span class="ei-cancel-note">Deine Absage wurde abgelehnt, du bleibst eingeteilt.</span>' : '';
  if (until && Date.parse(until) > Date.now()) {
    return `<div class="ei-cancel-state">${rejected}<button type="button" class="btn ${btnClass} btn-sm" data-ei-cancel="${escHtml(e.projectId)}"
      data-ei-name="${escHtml(e.name)}" onclick="eiOpenCancel(this)">Einsatz absagen</button></div>`;
  }
  const tel = eiMine.officePhone;
  return `<div class="ei-cancel-state">${rejected}<span>Kurzfristig? Bitte ruf im Büro an${tel ? ':' : '.'}</span>${tel
    ? ` <a class="ei-tel" href="tel:${escHtml(tel.replace(/[^\d+]/g, ''))}">${escHtml(tel)}</a>` : ''}</div>`;
}

let eiCancelProject = null;
function eiOpenCancel(btn) {
  eiCancelProject = btn.dataset.eiCancel;
  const m = document.getElementById('eiCancelModal');
  document.getElementById('eiCancelEvent').textContent = btn.dataset.eiName;
  document.getElementById('eiCancelReason').value = '';
  document.getElementById('eiCancelError').classList.add('hidden');
  m.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  document.getElementById('eiCancelReason').focus();
}
function eiCloseCancel() {
  document.getElementById('eiCancelModal').classList.add('hidden');
  document.body.style.overflow = '';
}
async function eiSendCancel() {
  const err = document.getElementById('eiCancelError');
  const reason = document.getElementById('eiCancelReason').value.trim();
  if (reason.length < 10) { err.textContent = 'Bitte schreib kurz, warum du absagst (mindestens 10 Zeichen).'; err.classList.remove('hidden'); return; }
  const btn = document.getElementById('eiCancelSend');
  btn.disabled = true;
  const r = await apiFetch('/api/einsatz/absage', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId: eiCancelProject, reason }) });
  btn.disabled = false;
  if (!r || !r.ok) { err.textContent = (r && r.data && r.data.error) || 'Keine Verbindung. Bitte noch einmal versuchen.'; err.classList.remove('hidden'); return; }
  eiCloseCancel();
  loadEvents();
}
async function eiWithdraw(id) {
  const r = await apiFetch(`/api/einsatz/absage/${id}`, { method: 'DELETE' });
  if (!r || !r.ok) alert((r && r.data && r.data.error) || 'Keine Verbindung. Bitte noch einmal versuchen.');
  loadEvents();
}
document.addEventListener('keydown', e => {
  const m = document.getElementById('eiCancelModal');
  if (e.key === 'Escape' && m && !m.classList.contains('hidden')) eiCloseCancel();
});

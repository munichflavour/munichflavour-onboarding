'use strict';
// Admin: Verfügbarkeiten (Einsätze in der App, Testphase). Absagen entscheiden, Antworten auf Anfragen (Verfügbarkeit oder Planungsentwurf) je
// Projekt und Tag, Übertragung nach Rentman erneut versuchen; nur für den Inhaber die Prüfung der Rentman-Verbindung.
// Nutzt apiFetch aus admin.js und escHtml, eaDay, eaTime, statusChip aus shared.js.

let eiData = null;
const eiOpen = new Set();   // aufgeklappte Projekte bleiben beim Neuzeichnen offen

async function loadVerfuegbarkeiten() {
  const r = await apiFetch('/api/admin/einsatz/uebersicht');
  const box = document.getElementById('eiContent');
  if (!r?.ok) { box.innerHTML = '<p class="ea-muted">Die Verfügbarkeiten konnten nicht geladen werden. Bitte die Seite neu laden.</p>'; return; }
  eiData = r.data;
  renderVerfuegbarkeiten();
}

const eiSpan = (start, end) => (eaIsoDay(start) === eaIsoDay(end) || Date.parse(end) - Date.parse(start) <= 86400000
  ? `${eaDay(start)}, ${eaTime(start)} bis ${eaTime(end)} Uhr` : `${eaDay(start)} ${eaTime(start)} bis ${eaDay(end)} ${eaTime(end)} Uhr`);
const eiCount = c => `${c.yes} ${c.yes === 1 ? 'kann' : 'können'}, ${c.no} nicht, ${c.open} offen`;

// Absage: angefragt gold (rot unter 72 Stunden), bestätigt und noch in Rentman eingeteilt rot, sonst erledigt.
function eiCancelState(c) {
  if (c.state === 'angefragt') return Date.parse(c.start) - Date.now() < 72 * 3600000 ? ['open', 'Entscheiden, bald'] : ['todo', 'Entscheiden'];
  if (c.state === 'bestaetigt') return c.rentmanCleared ? ['done', 'Ausgetragen'] : ['open', 'In Rentman austragen'];
  return ['none', 'Abgelehnt'];
}
function eiCancelCard(c) {
  const [kind, label] = eiCancelState(c);
  const title = `${c.projectName || 'Event'}${c.projectNumber ? ` (${c.projectNumber})` : ''}`;
  let action = '';
  if (c.state === 'angefragt') {
    action = `<div class="form-group ei-note"><label for="eiNote${c.id}">Notiz an ${escHtml(c.name)} (freiwillig)</label>
        <input type="text" id="eiNote${c.id}" maxlength="300" autocomplete="off" placeholder="z. B. Bitte ruf mich kurz an."></div>
      <div class="ei-actions"><button type="button" class="btn btn-primary btn-sm" data-decide="bestaetigt" data-id="${c.id}">Absage bestätigen</button>
        <button type="button" class="btn btn-secondary btn-sm" data-decide="abgelehnt" data-id="${c.id}">Ablehnen</button></div>`;
  } else if (c.state === 'bestaetigt' && !c.rentmanCleared) {
    action = '<p class="ei-hint">Bestätigt. Jetzt in Rentman austragen und neu einplanen. Die App merkt es beim nächsten Abgleich.</p>';
  } else if (c.state === 'abgelehnt') {
    action = `<p class="ei-hint">Abgelehnt${c.decidedBy ? ` von ${escHtml(c.decidedBy)}` : ''}${c.adminNote ? `: ${escHtml(c.adminNote)}` : ''}.</p>`;
  }
  return `<article class="ei-cancel st-row-${kind}">
    <div class="ei-cancel-head"><span class="list-row-info"><span class="list-row-title">${escHtml(title)}</span>
      <span class="list-row-sub">${escHtml(c.name)}, ${escHtml(eiSpan(c.start, c.end))}</span></span>${statusChip(kind, label)}</div>
    <p class="ei-reason"><span class="ei-label">Grund</span>${escHtml(c.reason)}</p>
    ${c.suggestions.length ? `<p class="ei-sugg"><span class="ei-label">Hat für dieses Projekt zugesagt</span>${escHtml(c.suggestions.join(', '))}</p>` : ''}
    ${action}
  </article>`;
}

const EI_ANSWER = { yes: 'kann', no: 'kann nicht' };
function eiPerson(p, days) {
  const multi = days.length > 1;
  const ans = p.answers.map(a => {
    const text = a.answer ? EI_ANSWER[a.answer] : 'offen';
    const kind = a.answer === 'yes' ? 'done' : a.answer === 'no' ? 'none' : 'todo';
    return `${multi ? `<span class="ei-day">${escHtml(eaDay(days.find(d => d.day === a.day)?.start || a.day))}</span>` : ''}${statusChip(kind, text)}`;
  }).join(' ');
  const src = !p.hasAccount ? 'ohne App-Konto, antwortet in Rentman'
    : p.sync === 'error' ? '' : p.sync === 'pending' ? 'wird in Rentman eingetragen'
      : p.sync === 'ok' ? 'in der App, in Rentman eingetragen' : p.answers.some(a => a.source === 'rentman') ? 'in Rentman' : '';
  const err = p.sync === 'error' ? `<span class="ei-err">${statusChip('open', 'nicht übertragen')}
      <button type="button" class="btn btn-secondary btn-sm" data-retry="1">Erneut versuchen</button></span>` : '';
  return `<div class="ei-person">
    <div class="ei-person-head"><span class="list-row-title">${escHtml(p.name)}</span><span class="ei-answers">${ans}</span></div>
    <div class="list-row-sub">${[src, p.at ? `${eaDay(p.at)} ${eaTime(p.at)}` : ''].filter(Boolean).map(escHtml).join(', ')}</div>
    ${p.note ? `<p class="ei-note-text">„${escHtml(p.note)}“</p>` : ''}${err}
  </div>`;
}
function eiProject(g) {
  const title = g.name ? `${g.name}${g.number ? ` (${g.number})` : ''}` : 'Ohne Projekt';
  const sub = [eiSpan(g.start, g.end), g.fn, g.expiration ? `Antwort bis ${eaDay(g.expiration)} ${eaTime(g.expiration)} Uhr` : ''].filter(Boolean).join(', ');
  const errs = g.people.some(p => p.sync === 'error');
  return `<details class="ei-project ea-fold${errs ? ' st-row-open' : ''}" data-key="${escHtml(g.key)}"${eiOpen.has(g.key) ? ' open' : ''}>
    <summary><span class="list-row-info"><span class="list-row-title">${escHtml(title)}</span>
      <span class="list-row-sub">${escHtml(sub)}</span><span class="ei-total">${escHtml(eiCount(g.total))}</span></span></summary>
    ${g.days.length > 1 ? `<ul class="ei-days">${g.days.map(d => `<li><span class="ei-day">${escHtml(eaDay(d.start))}</span> ${escHtml(eiCount(d))}</li>`).join('')}</ul>` : ''}
    <div class="ei-people">${g.people.map(p => eiPerson(p, g.days)).join('')}</div>
  </details>`;
}

function renderVerfuegbarkeiten() {
  const d = eiData;
  const open = d.cancellations.filter(c => c.state === 'angefragt' || (c.state === 'bestaetigt' && !c.rentmanCleared));
  const decided = d.cancellations.filter(c => !open.includes(c));
  document.getElementById('eiOwnerCheck').hidden = !d.owner;
  document.getElementById('eiContent').innerHTML = `
    <p class="ea-muted ei-intro">Testphase: Nur freigeschaltete Mitarbeiter (${d.testpersonen}) antworten in der App, alle anderen weiter in Rentman. Ein „Ich kann“ aus der App steht in Rentman als verfügbar, eingeplant ist die Person damit noch nicht: Einplanen macht ihr im Crewplaner.</p>
    ${d.writeErrors ? `<div class="ei-write-errors st-row-open">
      <span class="list-row-info"><span class="list-row-title">${d.writeErrors} ${d.writeErrors === 1 ? 'Eintrag' : 'Einträge'} nicht an Rentman übertragen</span>
        <span class="list-row-sub">Antworten oder bestätigte Absagen fehlen in Rentman. Die App versucht es alle 5 Minuten selbst.</span></span>
      <button type="button" class="btn btn-secondary btn-sm" data-retry="1">Erneut versuchen</button></div>` : ''}
    <section class="home-block" aria-labelledby="eiCancelHead">
      <h3 class="section-title" id="eiCancelHead">Absagen${open.length ? `<span class="st-count" aria-label="${open.length} offen">${open.length}</span>` : ''}</h3>
      ${open.length ? open.map(eiCancelCard).join('') : '<p class="ea-muted">Keine offene Absage.</p>'}
      ${decided.length ? `<details class="ea-fold"><summary class="section-title">Entschieden <span class="ea-fold-n">(${decided.length})</span></summary>
        ${decided.map(eiCancelCard).join('')}</details>` : ''}
    </section>
    <section class="home-block" aria-labelledby="eiAskHead">
      <h3 class="section-title" id="eiAskHead">Anfragen</h3>
      ${d.projects.length ? d.projects.map(eiProject).join('') : '<p class="ea-muted">Gerade keine offene Anfrage.</p>'}
    </section>`;
  const box = document.getElementById('eiContent');
  box.querySelectorAll('[data-decide]').forEach(b => b.addEventListener('click', () => eiDecide(b)));
  box.querySelectorAll('[data-retry]').forEach(b => b.addEventListener('click', () => eiRetry(b)));
  box.querySelectorAll('details.ei-project').forEach(el => el.addEventListener('toggle', () => {
    if (el.open) eiOpen.add(el.dataset.key); else eiOpen.delete(el.dataset.key);
  }));
}

async function eiDecide(btn) {
  const id = btn.dataset.id;
  const note = (document.getElementById(`eiNote${id}`)?.value || '').trim();
  btn.closest('.ei-actions').querySelectorAll('button').forEach(b => { b.disabled = true; });
  const r = await apiFetch(`/api/admin/einsatz/absage/${encodeURIComponent(id)}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: btn.dataset.decide, note }) });
  if (!r?.ok) alert(r?.data?.error || 'Hat nicht geklappt. Bitte noch einmal versuchen.');
  loadVerfuegbarkeiten();
}

async function eiRetry(btn) {
  btn.disabled = true;
  btn.textContent = 'Wird versucht …';
  const r = await apiFetch('/api/admin/einsatz/retry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  if (r?.ok && r.data.writeErrors) alert('Rentman nimmt die Antwort gerade nicht an. Die App versucht es weiter alle 5 Minuten.');
  loadVerfuegbarkeiten();
}

// Nur Inhaber: liest die Anfragen aus Rentman (nur Anzahlen) und legt einen Probe-Eintrag an, der gleich wieder gelöscht wird.
async function eiCheckRentman(btn) {
  const out = document.getElementById('eiCheckResult');
  btn.disabled = true;
  out.textContent = 'Prüfe Rentman …';
  const lines = [];
  const d = await apiFetch('/api/admin/einsatz/diagnose');
  if (d?.ok) {
    const v = d.data.verfuegbarkeit;
    lines.push(`Lesen klappt: ${v.anzahl} Anfragen (Verfügbarkeit oder Planungsentwurf), davon ${v.mitFunktion} mit Projekt und ${v.mitAppKonto} an Personen mit App-Konto. Testpersonen: ${d.data.testpersonen}.`);
    const w = await apiFetch('/api/admin/einsatz/diagnose/schreibtest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (w?.ok && w.data.ok) lines.push('Schreiben klappt: Probe-Eintrag angelegt, wiedergefunden und gelöscht.');
    else lines.push(`Schreiben klappt nicht: ${w?.data?.error || (w?.data?.steps || []).filter(s => !s.ok).map(s => `${s.schritt}: ${s.fehler || 'Fehler'}`).join(', ') || 'unbekannter Fehler'}.`);
  } else lines.push(`Lesen klappt nicht: ${d?.data?.error || 'unbekannter Fehler'}.`);
  out.innerHTML = lines.map(l => `<p>${escHtml(l)}</p>`).join('');
  btn.disabled = false;
}

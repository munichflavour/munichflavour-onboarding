'use strict';
// Admin: Eventabschlüsse (offene und abgeschlossene Abschlusslisten, Zusammenfassung für die Rechnung, Wieder öffnen,
// Ohne Liste schließen, Personen ohne App-Konto ausblenden). Der Rentman-Abgleich meldet sich nur auf der Startseite. Nutzt apiFetch, escHtml und eaDay/eaTime aus admin.js bzw. shared.js.

// Abgeschlossen ist eingeklappt; der Zustand bleibt beim Neuzeichnen (Suche, Ausblenden) erhalten.
let eaData = null, eaSelected = null, eaQuery = '', eaDoneOpen = false;

async function loadEventabschluss(openId) {
  const r = await apiFetch('/api/admin/eventabschluss');
  const box = document.getElementById('eaLists');
  if (!r?.ok) { box.innerHTML = '<p class="ea-muted">Die Eventabschlüsse konnten nicht geladen werden. Bitte die Seite neu laden.</p>'; return; }
  eaData = r.data;
  renderEaLists();
  if (openId) openEaDetail(openId);
}

// Status je Zeile: offen und überfällig rot, offen gold, eingegangen mit offener Rechnung gold, erledigt grün, ohne Liste grau.
function eaStatus(e) {
  if (e.status === 'ohne') return ['none', 'Ohne Liste'];
  if (e.status === 'eingegangen') return e.invoiced ? ['done', 'Erledigt'] : ['todo', 'Rechnung offen'];
  return e.overdue ? ['open', 'Liste fehlt'] : ['todo', 'Liste offen'];
}
function eaRow(e, sub) {
  const [kind, label] = eaStatus(e);
  return `<button type="button" class="list-row ea-row st-row-${kind}${eaSelected === e.projectId ? ' ea-selected' : ''}" data-ea="${escHtml(e.projectId)}">
    <span class="list-row-info"><span class="list-row-title">${escHtml(e.name)}</span><span class="list-row-sub">${escHtml(sub)}</span></span>
    ${statusChip(kind, label)}<span class="prog-arrow" aria-hidden="true">›</span></button>`;
}

function eaCrewRow(u) {
  return `<div class="list-row" style="cursor:default;"><span class="list-row-info"><span class="list-row-title">${escHtml(u.name)}</span></span>
    <button type="button" class="btn btn-secondary btn-sm" data-crew="${escHtml(u.crewId)}" aria-label="${escHtml(u.name)} ausblenden">Ausblenden</button></div>`;
}

// Ausblenden: kein Hinweis „ohne App-Konto“ mehr, und die Person steht nicht mehr vorgeschlagen in der Auftragszeit.
async function eaHideCrew(btn) {
  btn.disabled = true;
  const r = await apiFetch(`/api/admin/rentman-crew/${encodeURIComponent(btn.dataset.crew)}/ignored`,
    { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ignored: true }) });
  if (!r?.ok) { btn.disabled = false; alert((r?.data?.error) || 'Hat nicht geklappt. Bitte noch einmal versuchen.'); return; }
  loadEventabschluss(eaSelected);
}

function renderEaLists() {
  const d = eaData;
  const q = eaQuery.trim().toLowerCase();
  const done = d.done.filter(e => !q || e.name.toLowerCase().includes(q) || String(e.number || '').includes(q));
  document.getElementById('eaLists').innerHTML = `
    <section class="home-block" aria-labelledby="eaOpenHead">
      <h3 class="section-title" id="eaOpenHead">Offen${d.open.length ? `<span class="st-count" aria-label="${d.open.length} offen">${d.open.length}</span>` : ''}</h3>
      <div class="row-list">${d.open.length ? d.open.map(e => eaRow(e, `${eaDay(e.start)}, ${e.crew.join(', ')}${e.overdue ? ', seit über einem Tag offen' : e.isOpen ? '' : `, läuft, Ende ${eaTime(e.end)}`}`)).join('')
        : '<p class="ea-muted">Keine offene Abschlussliste.</p>'}</div>
    </section>
    <section class="home-block">
      <details class="ea-fold" id="eaDoneFold"${eaDoneOpen || q ? ' open' : ''}>
      <summary class="section-title">Abgeschlossen <span class="ea-fold-n">(${d.done.length})</span></summary>
      <div class="search-bar"><input type="search" id="eaSearch" placeholder="Event suchen" aria-label="Abgeschlossene Listen nach Eventname suchen" value="${escHtml(eaQuery)}" autocomplete="off"></div>
      <div class="row-list">${done.length ? done.map(e => eaRow(e, e.status === 'ohne'
        ? `${e.start ? eaDay(e.start) + ', ' : ''}ohne Liste geschlossen: ${e.reason || ''}`
        : `${e.start ? eaDay(e.start) + ', ' : ''}von ${e.byName} um ${eaTime(e.at)}${e.invoiced ? ', Rechnung gestellt' : ''}`)).join('')
        : `<p class="ea-muted">${q ? 'Keine Liste passt zur Suche.' : 'Noch keine Liste abgeschlossen.'}</p>`}</div>
      </details>
    </section>
    ${d.unmatched.length ? `<section class="home-block" aria-labelledby="eaUnHead">
      <h3 class="section-title" id="eaUnHead">Aus Rentman ohne App-Konto</h3>
      <p class="ea-muted">Diese Personen sind eingeplant, aber keinem Mitarbeiter zugeordnet. Die App ordnet über den Namen zu: Schreib ihn in Rentman und in der App genau gleich. Platzhalter wie „Aushilfe“ oder Personen ohne Liste blendest du aus.</p>
      <div class="row-list">${d.unmatched.map(u => eaCrewRow(u)).join('')}</div>
    </section>` : ''}`;
  document.querySelectorAll('#eaLists [data-ea]').forEach(b => b.addEventListener('click', () => openEaDetail(b.dataset.ea)));
  const s = document.getElementById('eaSearch');
  s.addEventListener('input', () => { eaQuery = s.value; renderEaLists(); const n = document.getElementById('eaSearch'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); });
  document.getElementById('eaDoneFold').addEventListener('toggle', e => { eaDoneOpen = e.target.open; });
  document.querySelectorAll('#eaLists [data-crew]').forEach(b => b.addEventListener('click', () => eaHideCrew(b)));
}

const EA_ACTIONS = { abgeschickt: 'abgeschickt', geaendert: 'geändert', geoeffnet: 'wieder geöffnet', ohne: 'ohne Liste geschlossen',
  rechnung: 'Rechnung gestellt', rechnung_zurueck: 'Rechnung zurückgenommen' };

// Zusammenfassung als Abschnitte mit Zeilen: links was, rechts wie viel.
function eaSumRows(rows) {
  return `<div class="ea-sum-rows">${rows.map(r => `<div class="ea-sum-row"><span>${escHtml(r.label)}</span><span class="ea-sum-val">${escHtml(r.value)}</span></div>`).join('')}</div>`;
}
function eaSummaryHtml(p) {
  const sec = (title, body) => `<section class="ea-sum-sec"><h4 class="ea-sub">${escHtml(title)}</h4>${body}</section>`;
  const meta = [p.head.date, p.head.number ? `Rentman-Projekt ${p.head.number}` : null].filter(Boolean).join(', ');
  let html = `<p class="ea-sum-meta">${escHtml(meta)}${p.head.filled ? `<br>Ausgefüllt von ${escHtml(p.head.filled)}` : ''}</p>`;
  if (!p.stueck.length && !p.flaschen.length && !p.sonstige.length) html += sec('Verbrauch', '<p class="ea-muted">Kein Verbrauch eingetragen.</p>');
  if (p.stueck.length) html += sec('Verbrauch in Stück', eaSumRows(p.stueck));
  if (p.flaschen.length) html += sec('Getränke in Flaschen', eaSumRows(p.flaschen));
  if (p.sonstige.length) html += sec('Sonstige Getränke', eaSumRows(p.sonstige));
  if (p.pauschal.length) html += sec('Pauschal', `<p class="ea-sum-text">${escHtml(p.pauschal.join(', '))}, nicht gezählt</p>`);
  const times = p.zeiten.map(t => ({ label: `${t.name}${t.day ? `, ${t.day}` : ''}`, value: `${t.from} bis ${t.to}, ${t.duration}` }));
  html += sec('Auftragszeit', times.length ? eaSumRows(times) + (p.total ? `<div class="ea-sum-row ea-sum-total"><span>Zusammen</span><span class="ea-sum-val">${escHtml(p.total)}</span></div>` : '')
    : '<p class="ea-muted">Keine Zeiten eingetragen.</p>');
  html += sec('Besonderheiten', !p.issues.any ? '<p class="ea-sum-text">Keine</p>'
    : `${p.issues.list.length ? `<ul class="ea-sum-list">${p.issues.list.map(l => `<li>${escHtml(l)}</li>`).join('')}</ul>` : ''}
       ${p.issues.text ? `<blockquote class="ea-sum-quote">${escHtml(p.issues.text)}</blockquote>` : ''}`);
  return html;
}
function eaInvoiceHtml(rep) {
  return rep.invoicedAt
    ? `<div class="ea-invoice ea-invoice-done" role="status"><span>Rechnung gestellt${rep.invoicedBy ? ` von ${escHtml(rep.invoicedBy)}` : ''} am ${escHtml(eaDay(rep.invoicedAt))}.</span>
        <button type="button" class="home-link" id="eaInvoice" data-done="0">Zurücknehmen</button></div>`
    : `<div class="ea-invoice" role="status"><span>Liste vollständig. Du kannst die Rechnung in Rentman stellen.</span>
        <button type="button" class="btn btn-primary btn-sm" id="eaInvoice" data-done="1">Rechnung gestellt</button></div>`;
}

async function openEaDetail(id) {
  eaSelected = id;
  const panel = document.getElementById('eaDetail');
  panel.classList.remove('hidden');
  panel.innerHTML = '<div style="padding:24px;text-align:center;"><span class="spinner"></span></div>';
  const r = await apiFetch(`/api/admin/eventabschluss/${encodeURIComponent(id)}`);
  if (!r?.ok) { panel.innerHTML = '<p class="ea-muted">Dieses Event wurde nicht gefunden.</p>'; return; }
  const d = r.data;
  const rep = d.report;
  const name = (rep && rep.snapshot && rep.snapshot.name) || (d.event && d.event.name) || 'Event';
  const status = !rep || rep.status === 'offen' ? 'offen' : rep.status;
  const editHref = `/eventabschluss.html?id=${encodeURIComponent(id)}`;
  panel.innerHTML = `
    <div class="card-header" style="margin-bottom:var(--sp-3);"><span class="section-title" style="margin:0;">${escHtml(name)}</span>
      <button type="button" class="home-link" id="eaClose">Schließen</button></div>
    ${status === 'eingegangen' ? `${eaInvoiceHtml(rep)}
      <div class="ea-sum" id="eaSummary">${d.parts ? eaSummaryHtml(d.parts) : `<pre class="ea-summary">${escHtml(d.summary || '')}</pre>`}</div>
      <div class="ea-btns"><button type="button" class="btn btn-secondary btn-sm" id="eaCopy">Zusammenfassung kopieren</button>
        <a class="btn btn-secondary btn-sm" href="${editHref}">Bearbeiten</a>
        <button type="button" class="btn btn-secondary btn-sm" id="eaReopen">Wieder öffnen</button></div>` : ''}
    ${status === 'ohne' ? `<p class="ea-muted">Ohne Liste geschlossen von ${escHtml(rep.byName || '')}: ${escHtml(rep.reason || '')}</p>
      <div class="ea-btns"><button type="button" class="btn btn-secondary btn-sm" id="eaReopen">Wieder öffnen</button></div>` : ''}
    ${status === 'offen' ? `<p class="ea-muted">Noch nicht ausgefüllt. Eingeteilt: ${escHtml(d.crew.map(c => c.name).filter((n, i, a) => a.indexOf(n) === i).join(', ') || 'niemand')}.</p>
      <div class="ea-btns"><a class="btn btn-secondary btn-sm" href="${editHref}">Selbst ausfüllen</a></div>
      <form class="ea-closeform" id="eaCloseForm"><div class="form-group"><label for="eaReason">Ohne Liste schließen, Grund</label>
        <input type="text" id="eaReason" maxlength="500" placeholder="z. B. Event abgesagt"></div>
        <div id="eaCloseErr" class="alert alert-error hidden" role="alert"></div>
        <button type="submit" class="btn btn-secondary btn-sm">Ohne Liste schließen</button></form>` : ''}
    ${d.history.length ? `<div class="ea-history"><div class="ea-sub">Verlauf</div>${d.history.map(h =>
      `<div class="ea-hist-row">${escHtml(EA_ACTIONS[h.action] || h.action)} von ${escHtml(h.byName || '')} am ${escHtml(eaDay(h.at))} um ${eaTime(h.at)}</div>`).join('')}</div>` : ''}`;
  document.getElementById('eaClose').addEventListener('click', () => { panel.classList.add('hidden'); eaSelected = null; renderEaLists(); });
  const copy = document.getElementById('eaCopy');
  if (copy) copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(d.summary || ''); copy.textContent = 'Kopiert'; }
    catch { copy.textContent = 'Kopieren nicht möglich'; }
    setTimeout(() => { copy.textContent = 'Zusammenfassung kopieren'; }, 2000);
  });
  const inv = document.getElementById('eaInvoice');
  if (inv) inv.addEventListener('click', async () => {
    inv.disabled = true;
    const x = await apiFetch(`/api/admin/eventabschluss/${encodeURIComponent(id)}/invoiced`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ done: inv.dataset.done === '1' }) });
    if (!x?.ok) { inv.disabled = false; alert(x?.data?.error || 'Hat nicht geklappt. Bitte noch einmal versuchen.'); return; }
    loadEventabschluss(id);
  });
  const reopen = document.getElementById('eaReopen');
  if (reopen) reopen.addEventListener('click', async () => {
    if (!confirm('Liste wieder öffnen? Die Eingeteilten sehen sie dann wieder als offen, die bisherigen Angaben bleiben als Vorlage.')) return;
    const x = await apiFetch(`/api/admin/eventabschluss/${encodeURIComponent(id)}/reopen`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (x?.ok) loadEventabschluss(id);
  });
  const form = document.getElementById('eaCloseForm');
  if (form) form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('eaCloseErr');
    const reason = document.getElementById('eaReason').value.trim();
    if (!reason) { err.textContent = 'Bitte einen Grund angeben.'; err.classList.remove('hidden'); return; }
    const x = await apiFetch(`/api/admin/eventabschluss/${encodeURIComponent(id)}/close`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) });
    if (!x?.ok) { err.textContent = x?.data?.error || 'Schließen hat nicht geklappt.'; err.classList.remove('hidden'); return; }
    loadEventabschluss(id);
  });
  if (eaData) renderEaLists();
  panel.scrollIntoView({ block: 'start' });
}

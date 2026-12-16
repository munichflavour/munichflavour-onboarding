'use strict';
// Personal: Liste der Mitarbeiter mit Hinweisen und die Personalakte je Person (Angaben, Lohn, Führerschein,
// Dokumente, Verlauf). Nur für Admins mit Freigabe „Personal“; die Akte öffnet über #<id> (auch aus Push-Mitteilungen).
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

const root = document.getElementById('personalRoot');
const LICENSE_CLASSES = ['B', 'BE', 'C1', 'C1E', 'C', 'CE'];
// Welche Angaben ein Dokument je Art braucht: Datum (Pflicht bei Hygiene), gültig bis (Pflicht bei Immatrikulation).
const DOC_RULES = {
  fragebogen: { date: 'Datum', until: null },
  hygiene: { date: 'Datum der Belehrung', dateRequired: true, until: null },
  immatrikulation: { date: 'Ausgestellt am', until: 'Gültig bis', untilRequired: true },
  fuehrerschein: { date: 'Datum', until: 'Gültig bis' },
  aufenthalt: { date: 'Ausgestellt am', until: 'Gültig bis' },
  sonstiges: { date: 'Datum', until: 'Gültig bis', title: true },
};
let list = null, akte = null, query = '', onlyHints = false;

// Eigener Abruf: 401 führt zur Anmeldung, 403 zeigt den Hinweis ohne Freigabe (kein Sprung zur Anmeldung).
async function api(url, opts = {}) {
  const res = await fetch(url, { ...opts, headers: { Accept: 'application/json', ...(opts.headers || {}) } });
  if (res.status === 401) { location.href = '/login.html'; throw new Error('abgemeldet'); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 403) { denied(); throw new Error('kein Zugriff'); }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Das hat nicht geklappt. Bitte noch einmal versuchen.'), { status: res.status });
  return data;
}
const sendJson = (url, method, body) => api(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function denied() {
  root.innerHTML = `<div class="page-head"><p class="page-meta">Team</p><h2 class="page-title">Personal</h2></div>
    <p class="personal-denied">Für die Personalakten brauchst du die Freigabe „Personal“. Die vergibt der Inhaber.</p>`;
}

const de = day => (day ? `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}` : '');
// Zeitpunkte aus SQLite (datetime('now')) sind UTC ohne Zone: als UTC lesen, in Ortszeit zeigen (TT.MM.JJJJ HH:MM).
const deTime = at => {
  const d = new Date(`${String(at).replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return '';
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const euro = cents => `${(cents / 100).toFixed(2).replace('.', ',')} €`;
const val = v => escHtml(v == null ? '' : v);
const worst = hints => (hints.some(h => h.level === 'open') ? 'open' : hints.length ? 'todo' : null);

function route() {
  const id = Number(location.hash.slice(1));
  if (id > 0) openAkte(id); else showList();
}
window.addEventListener('hashchange', route);

// ---------- Liste ----------
async function showList() {
  akte = null;
  try { list = await api('/api/admin/personal'); } catch (err) { if (err.status) root.innerHTML = `<div class="alert alert-error">${escHtml(err.message)}</div>`; return; }
  root.innerHTML = `<div class="page-head"><p class="page-meta">Team</p><h2 class="page-title">Personal</h2>
      <p class="page-meta" id="listMeta"></p></div>
    <div class="pa-tools">
      <input type="search" id="personSearch" placeholder="Name suchen" aria-label="Name suchen" value="${val(query)}">
      <label class="check-row"><input type="checkbox" id="onlyHints" ${onlyHints ? 'checked' : ''}> Nur mit Hinweis</label>
    </div>
    <div id="personList" class="row-list"></div>
    <div id="formerWrap"></div>`;
  document.getElementById('personSearch').addEventListener('input', e => { query = e.target.value; renderList(); });
  document.getElementById('onlyHints').addEventListener('change', e => { onlyHints = e.target.checked; renderList(); });
  renderList();
}

function renderList() {
  const q = query.trim().toLowerCase();
  const withHints = list.active.filter(p => p.hints.length).length;
  document.getElementById('listMeta').textContent = `${list.active.length} aktiv, ${withHints === 1 ? '1 Akte offen' : `${withHints} Akten offen`}`;
  const rows = list.active.filter(p => (!q || p.name.toLowerCase().includes(q)) && (!onlyHints || p.hints.length));
  const box = document.getElementById('personList');
  box.innerHTML = rows.length ? rows.map(p => {
    const w = worst(p.hints);
    const sub = [p.employment ? list.employments[p.employment] : 'Beschäftigung offen', p.wage ? euro(p.wage) : 'kein Lohn',
      p.licenseClasses.length ? `Führerschein ${p.licenseClasses.join(', ')}` : '', p.is_new ? 'Neu im Team' : ''].filter(Boolean);
    const chips = p.hints.length === 1 ? statusChip(w, p.hints[0].text)
      : p.hints.length ? statusChip(w, `${p.hints.length} Hinweise`) : '';
    return `<a class="list-row person-row ${w ? `st-row-${w}` : ''}" href="#${p.id}">
      <span class="list-row-info"><span class="list-row-title">${escHtml(p.name)}</span>
        <span class="list-row-sub">${sub.map(s => `<span>${escHtml(s)}</span>`).join('')}</span></span>
      <span class="person-chips">${chips}</span><span class="list-row-chevron" aria-hidden="true">›</span></a>`;
  }).join('') : `<p class="pa-empty">${list.active.length ? 'Niemand passt zur Suche.' : 'Noch keine Mitarbeiter. Anlegen unter Team › Mitarbeiter.'}</p>`;
  const former = list.former.filter(p => !q || p.name.toLowerCase().includes(q));
  document.getElementById('formerWrap').innerHTML = former.length ? `<details class="pa-former"><summary>Ehemalige (${former.length})</summary>
    <div class="row-list">${former.map(p => `<a class="list-row person-row st-row-none" href="#${p.id}"><span class="list-row-info">
      <span class="list-row-title">${escHtml(p.name)}</span><span class="list-row-sub">Ausgeschieden ${de(p.left_at)}</span></span>
      <span class="list-row-chevron" aria-hidden="true">›</span></a>`).join('')}</div></details>` : '';
}

// ---------- Akte ----------
async function openAkte(id, keepScroll) {
  const y = window.scrollY;
  try { akte = await api(`/api/admin/personal/${id}`); } catch (err) {
    if (err.status === 404) root.innerHTML = '<a class="pa-back" href="#">‹ Alle</a><p class="pa-empty">Diese Person gibt es nicht (mehr).</p>';
    else if (err.status) root.innerHTML = `<a class="pa-back" href="#">‹ Alle</a><div class="alert alert-error">${escHtml(err.message)}</div>`;
    return;
  }
  renderAkte();
  window.scrollTo(0, keepScroll ? y : 0);
}
const reload = () => openAkte(akte.user.id, true);
const base = () => `/api/admin/personal/${akte.user.id}`;

function renderAkte() {
  const { user, profile } = akte;
  const p = profile || {};
  const head = `<a class="pa-back" href="#">‹ Alle</a>
    <div class="page-head"><p class="page-meta">Personalakte</p><h2 class="page-title">${escHtml(user.name)}</h2>
      <p class="page-meta">${[p.employment ? akte.employments[p.employment] : '', p.entry_date ? `seit ${de(p.entry_date)}` : '', user.is_new ? 'Neu im Team' : ''].filter(Boolean).map(escHtml).join(', ') || 'Angaben noch offen'}</p></div>`;
  const left = user.left_at ? `<div class="pa-left">Ausgeschieden zum ${de(user.left_at)}. Kein Zugang zur App mehr, keine Hinweise. Wieder aktivieren unter Team › Mitarbeiter.</div>` : '';
  const hints = akte.hints.length
    ? akte.hints.map(h => `<div class="pa-hint st-row-${h.level}">${statusChip(h.level, h.level === 'open' ? 'Fehlt' : 'Zu tun')}<span>${escHtml(h.text)}</span></div>`).join('')
    : (user.left_at ? '' : `<div class="pa-hint st-row-done">${statusChip('done', 'Vollständig')}<span>Alles da, nichts zu tun.</span></div>`);
  root.innerHTML = `<div id="akte">${head}${left}<div class="pa-hints" id="akteHints">${hints}</div>
    <div class="pa-grid"><div>${sectionData(p)}</div><div>${sectionWage()}${sectionLicense(p)}${sectionDocs()}${sectionLog()}</div></div></div>`;
  bindAkte();
}

function field(key, label, value, opts = {}) {
  const type = opts.type || 'text';
  return `<div class="form-group ${opts.wide ? 'wide' : ''}"><label for="f_${key}">${label}</label>
    <input type="${type}" id="f_${key}" data-key="${key}" value="${val(value)}" ${opts.mode ? `inputmode="${opts.mode}"` : ''} autocomplete="off"></div>`;
}

function sectionData(p) {
  const emp = akte.employments;
  return `<section class="pa-section" id="secData"><h3>Angaben</h3>
    <div class="pa-fields">
      ${field('birth_date', 'Geburtsdatum', p.birth_date, { type: 'date' })}
      ${field('entry_date', 'Eintritt', p.entry_date, { type: 'date' })}
      <div class="form-group"><label for="f_employment">Beschäftigung</label><select id="f_employment" data-key="employment">
        <option value="">Noch offen</option>${Object.entries(emp).map(([k, n]) => `<option value="${k}" ${p.employment === k ? 'selected' : ''}>${escHtml(n)}</option>`).join('')}</select></div>
      ${field('clothing_size', 'Kleidergröße', p.clothing_size)}
      ${field('street', 'Straße und Hausnummer', p.street, { wide: true })}
      <div class="wide pa-zip">${field('zip', 'PLZ', p.zip, { mode: 'numeric' })}${field('city', 'Ort', p.city)}</div>
      ${field('phone', 'Telefon', p.phone, { mode: 'tel' })}
      ${field('email', 'E-Mail', p.email, { mode: 'email' })}
      ${field('emergency_name', 'Notfallkontakt', p.emergency_name)}
      ${field('emergency_phone', 'Telefon Notfall', p.emergency_phone, { mode: 'tel' })}
      <fieldset class="choice wide form-group"><legend>Für die Hinweise</legend>
        <label class="choice-row"><input type="radio" name="isNew" value="yes" ${akte.user.is_new ? 'checked' : ''}><span><span class="choice-title">Neu im Team</span><span class="choice-text">Muss sofort eine Hygienebelehrung machen</span></span></label>
        <label class="choice-row"><input type="radio" name="isNew" value="no" ${akte.user.is_new ? '' : 'checked'}><span><span class="choice-title">Schon länger dabei</span><span class="choice-text">Hat eine Hygienebelehrung, Erinnerung erst nach 2 Jahren ab Datum</span></span></label>
      </fieldset>
      <div class="form-group wide"><label for="f_notes">Notizen (nur für Admins)</label><textarea id="f_notes" data-key="notes" rows="4">${val(p.notes)}</textarea></div>
    </div>
    <div id="dataError"></div>
    <div class="pa-save"><button class="btn btn-primary" type="button" id="dataSave">Angaben speichern</button><span class="pa-ok" id="dataOk" role="status"></span></div>
  </section>`;
}

function sectionWage() {
  const cur = akte.currentWage;
  const min = akte.minimumWage;
  const rows = akte.wages.map(w => `<div class="pa-line"><div class="pa-line-info"><div class="pa-line-title num">${euro(w.cents)}</div>
      <div class="pa-line-sub">ab ${de(w.valid_from)}${w.valid_from > akte.today ? ', kommt noch' : ''}${cur && cur.id === w.id ? ', gilt jetzt' : ''}</div></div>
      <button class="btn btn-danger btn-sm" type="button" data-wage-del="${w.id}" aria-label="Lohn ab ${de(w.valid_from)} löschen">Löschen</button></div>`).join('');
  return `<section class="pa-section" id="secWage"><h3>Stundenlohn</h3>
    <div class="pa-big">${cur ? euro(cur.cents) : 'Noch kein Lohn'}</div>
    <p class="pa-note">${min ? `Mindestlohn heute ${euro(min)} je Stunde.` : ''}</p>
    <div id="wageList" class="row-list">${rows || '<p class="pa-empty">Noch kein Eintrag.</p>'}</div>
    <div class="pa-add">
      <div class="form-group"><label for="wageFrom">Gültig ab</label><input type="date" id="wageFrom" value="${akte.today}"></div>
      <div class="form-group"><label for="wageEuro">Euro je Stunde</label><input type="text" id="wageEuro" inputmode="decimal" placeholder="14,60" autocomplete="off"></div>
      <button class="btn btn-secondary" type="button" id="wageAdd">Eintragen</button>
    </div>
    <div id="wageError"></div>
  </section>`;
}

function sectionLicense(p) {
  const classes = p.license_classes || [];
  return `<section class="pa-section" id="secLicense"><h3>Führerschein</h3>
    <div class="pa-classes" role="group" aria-label="Klassen">${LICENSE_CLASSES.map(c => `<label><input type="checkbox" value="${c}" ${classes.includes(c) ? 'checked' : ''}> ${c}</label>`).join('')}</div>
    <div class="pa-fields">
      ${field('license_other', 'Weitere Klassen oder Hinweis', p.license_other, { wide: true })}
      ${field('license_valid_until', 'Gültig bis', p.license_valid_until, { type: 'date', wide: true })}
      <div class="pa-checked wide">${field('license_checked_at', 'Zuletzt geprüft', p.license_checked_at, { type: 'date' })}
        <button class="btn btn-secondary btn-sm" type="button" id="licenseToday">Heute geprüft</button></div>
    </div>
    <p class="pa-note">Wer fährt, braucht alle 6 Monate eine Sichtprüfung des Führerscheins.</p>
    <div id="licenseError"></div>
    <div class="pa-save"><button class="btn btn-primary" type="button" id="licenseSave">Führerschein speichern</button><span class="pa-ok" id="licenseOk" role="status"></span></div>
  </section>`;
}

function docSub(d) {
  return [d.doc_date ? de(d.doc_date) : '', d.valid_until ? `gültig bis ${de(d.valid_until)}` : '',
    d.by_self ? 'selbst hochgeladen' : `von ${d.by_name || 'Admin'}`].filter(Boolean).join(', ');
}

function sectionDocs() {
  const rows = akte.docs.map(d => `<div class="pa-line" data-doc="${d.id}"><div class="pa-line-info">
      <div class="pa-line-title">${escHtml(d.kind === 'sonstiges' && d.title ? d.title : d.kindName)}${d.title && d.kind !== 'sonstiges' ? `: ${escHtml(d.title)}` : ''}</div>
      <div class="pa-line-sub">${escHtml(docSub(d))}</div></div>
      ${d.by_self && !d.seen_at ? statusChip('todo', 'Neu') : ''}
      <div class="pa-line-actions"><a class="btn btn-secondary btn-sm" href="${base()}/docs/${d.id}/file" target="_blank" rel="noopener" data-open="${d.id}">Öffnen</a>
        <button class="btn btn-secondary btn-sm" type="button" data-doc-edit="${d.id}">Ändern</button>
        <button class="btn btn-danger btn-sm" type="button" data-doc-del="${d.id}" aria-label="${escHtml(d.kindName)} löschen">Löschen</button></div></div>`).join('');
  return `<section class="pa-section" id="secDocs"><h3>Dokumente</h3>
    <div id="docList" class="row-list">${rows || '<p class="pa-empty">Noch keine Dokumente.</p>'}</div>
    <div class="pa-upload">${docForm('doc', { kind: '' })}
      <div class="form-group"><span class="label-text" id="docFileLabel">Datei (PDF oder Foto)</span>
        <div class="file-pick"><input type="file" id="docFile" accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,application/pdf,image/*" aria-labelledby="docFileLabel docFileBtn">
          <label class="btn btn-secondary btn-sm" for="docFile" id="docFileBtn">Datei wählen</label>
          <span class="file-pick-name" id="docFileName">Noch nichts gewählt</span></div></div>
      <div id="docError"></div>
      <button class="btn btn-primary" type="button" id="docUpload">Hochladen</button>
    </div>
  </section>`;
}

// Felder für Art, Bezeichnung, Datum und gültig bis (Hochladen und Ändern nutzen dasselbe Formular, prefix trennt die ids).
function docForm(prefix, d) {
  return `<div class="pa-fields">
    <div class="form-group wide"><label for="${prefix}Kind">Art</label><select id="${prefix}Kind" data-doc-kind="${prefix}">
      <option value="">Bitte wählen</option>${Object.entries(akte.kinds).map(([k, n]) => `<option value="${k}" ${d.kind === k ? 'selected' : ''}>${escHtml(n)}</option>`).join('')}</select></div>
    <div class="form-group wide" id="${prefix}TitleGroup"><label for="${prefix}Title">Bezeichnung</label><input type="text" id="${prefix}Title" value="${val(d.title)}" autocomplete="off"></div>
    <div class="form-group" id="${prefix}DateGroup"><label for="${prefix}Date">Datum</label><input type="date" id="${prefix}Date" value="${val(d.doc_date)}"></div>
    <div class="form-group" id="${prefix}UntilGroup"><label for="${prefix}Until">Gültig bis</label><input type="date" id="${prefix}Until" value="${val(d.valid_until)}"></div>
  </div>`;
}

function syncDocForm(prefix) {
  const kind = document.getElementById(`${prefix}Kind`).value;
  const rule = DOC_RULES[kind] || { date: 'Datum', until: 'Gültig bis' };
  document.querySelector(`label[for="${prefix}Date"]`).textContent = rule.date + (rule.dateRequired ? ' (Pflicht)' : '');
  document.getElementById(`${prefix}UntilGroup`).hidden = !rule.until;
  if (rule.until) document.querySelector(`label[for="${prefix}Until"]`).textContent = rule.until + (rule.untilRequired ? ' (Pflicht)' : '');
  document.querySelector(`label[for="${prefix}Title"]`).textContent = rule.title ? 'Bezeichnung (Pflicht)' : 'Bezeichnung (freiwillig)';
}

function docValues(prefix) {
  const until = document.getElementById(`${prefix}UntilGroup`).hidden ? '' : document.getElementById(`${prefix}Until`).value;
  return { kind: document.getElementById(`${prefix}Kind`).value, title: document.getElementById(`${prefix}Title`).value.trim(),
    doc_date: document.getElementById(`${prefix}Date`).value, valid_until: until };
}

function sectionLog() {
  if (!akte.log.length) return '';
  return `<section class="pa-section"><details class="pa-former"><summary>Verlauf (${akte.log.length})</summary><ul class="pa-log">
    ${akte.log.map(l => `<li><div class="pa-line-sub">${escHtml(l.at ? deTime(l.at) : '')}${l.by_name ? `, ${escHtml(l.by_name)}` : ''}</div>${escHtml(l.text)}</li>`).join('')}
  </ul></details></section>`;
}

const showError = (id, err) => { document.getElementById(id).innerHTML = err ? `<div class="alert alert-error" role="alert">${escHtml(err.message || err)}</div>` : ''; };

async function busy(btn, fn) {
  btn.disabled = true;
  try { await fn(); } finally { btn.disabled = false; }
}

function bindAkte() {
  const $ = id => document.getElementById(id);
  $('dataSave').addEventListener('click', e => busy(e.currentTarget, async () => {
    const body = {};
    document.querySelectorAll('#secData [data-key]').forEach(el => { body[el.dataset.key] = el.value; });
    body.is_new = document.querySelector('input[name="isNew"]:checked').value === 'yes';
    try { await sendJson(`${base()}/profile`, 'PUT', body); showError('dataError'); await reload(); $('dataOk').textContent = 'Gespeichert'; } catch (err) { if (err.status) showError('dataError', err); }
  }));
  $('licenseToday').addEventListener('click', () => { $('f_license_checked_at').value = akte.today; });
  $('licenseSave').addEventListener('click', e => busy(e.currentTarget, async () => {
    const body = { license_classes: [...document.querySelectorAll('#secLicense .pa-classes input:checked')].map(i => i.value) };
    document.querySelectorAll('#secLicense [data-key]').forEach(el => { body[el.dataset.key] = el.value; });
    try { await sendJson(`${base()}/profile`, 'PUT', body); showError('licenseError'); await reload(); $('licenseOk').textContent = 'Gespeichert'; } catch (err) { if (err.status) showError('licenseError', err); }
  }));
  $('wageAdd').addEventListener('click', e => busy(e.currentTarget, async () => {
    try { await sendJson(`${base()}/wages`, 'POST', { valid_from: $('wageFrom').value, euro: $('wageEuro').value }); await reload(); } catch (err) { if (err.status) showError('wageError', err); }
  }));
  $('wageList').addEventListener('click', async e => {
    const b = e.target.closest('[data-wage-del]');
    if (!b || !confirm('Diesen Lohneintrag löschen?')) return;
    try { await api(`${base()}/wages/${b.dataset.wageDel}`, { method: 'DELETE' }); await reload(); } catch (err) { if (err.status) showError('wageError', err); }
  });

  $('docKind').addEventListener('change', () => syncDocForm('doc'));
  $('docFile').addEventListener('change', () => { const f = $('docFile').files[0]; $('docFileName').textContent = f ? f.name : 'Noch nichts gewählt'; });
  syncDocForm('doc');
  $('docUpload').addEventListener('click', e => busy(e.currentTarget, async () => {
    const file = $('docFile').files[0];
    const v = docValues('doc');
    if (!v.kind) return showError('docError', 'Bitte die Art des Dokuments wählen.');
    if (!file) return showError('docError', 'Bitte eine Datei wählen (PDF oder Foto).');
    const form = new FormData();
    Object.entries(v).forEach(([k, x]) => form.append(k, x));
    form.append('file', file);
    try { await api(`${base()}/docs`, { method: 'POST', body: form }); await reload(); } catch (err) { if (err.status) showError('docError', err); }
  }));
  $('docList').addEventListener('click', async e => {
    const open = e.target.closest('[data-open]');
    if (open) { setTimeout(reload, 1500); return; }
    const del = e.target.closest('[data-doc-del]');
    if (del) {
      if (!confirm('Dieses Dokument endgültig löschen?')) return;
      try { await api(`${base()}/docs/${del.dataset.docDel}`, { method: 'DELETE' }); await reload(); } catch (err) { if (err.status) alert(err.message); }
      return;
    }
    const edit = e.target.closest('[data-doc-edit]');
    if (edit) editDoc(Number(edit.dataset.docEdit));
  });
}

function editDoc(id) {
  const d = akte.docs.find(x => x.id === id);
  const row = document.querySelector(`[data-doc="${id}"]`);
  if (!d || !row) return;
  const box = document.createElement('div');
  box.className = 'pa-edit';
  box.innerHTML = `${docForm('edit', d)}<div id="editError"></div>
    <div class="pa-save"><button class="btn btn-primary btn-sm" type="button" id="editSave">Speichern</button>
    <button class="btn btn-secondary btn-sm" type="button" id="editCancel">Abbrechen</button></div>`;
  row.replaceWith(box);
  document.getElementById('editKind').addEventListener('change', () => syncDocForm('edit'));
  syncDocForm('edit');
  document.getElementById('editCancel').addEventListener('click', reload);
  document.getElementById('editSave').addEventListener('click', e => busy(e.currentTarget, async () => {
    try { await sendJson(`${base()}/docs/${id}`, 'PUT', docValues('edit')); await reload(); } catch (err) { if (err.status) showError('editError', err); }
  }));
}

route();

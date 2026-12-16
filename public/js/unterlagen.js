'use strict';
// Meine Unterlagen: Mitarbeiter sehen ihre Angaben, ihren Lohn, ihren Führerschein und ihre Dokumente und laden selbst
// Unterlagen hoch (Personalfragebogen, Hygienebelehrung, Immatrikulationsbescheinigung usw.). Ändern kann nur die Geschäftsführung.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

const root = document.getElementById('meRoot');
// Felder je Art: Datum der Belehrung ist bei Hygiene Pflicht, gültig bis bei der Immatrikulation.
const DOC_RULES = {
  fragebogen: {},
  hygiene: { date: 'Datum der Belehrung', dateRequired: true },
  immatrikulation: { until: 'Gültig bis (Ende des Semesters)', untilRequired: true },
  aufenthalt: { until: 'Gültig bis' },
  sonstiges: { title: true },
};
let me = null;

const de = day => (day ? `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}` : '');
const euro = cents => `${(cents / 100).toFixed(2).replace('.', ',')} €`;

async function load() {
  const res = await fetch('/api/me/unterlagen', { headers: { Accept: 'application/json' } }).catch(() => null);
  if (res && res.status === 401) { location.href = '/login.html'; return; }
  if (res && res.status === 403) { location.href = '/zurueck'; return; }
  if (!res || !res.ok) {
    root.innerHTML = '<div class="page-head"><h2 class="page-title">Meine Unterlagen</h2></div><p class="mu-empty">Konnte nicht geladen werden. Bitte später noch einmal versuchen.</p>';
    return;
  }
  me = await res.json();
  render();
}

function render() {
  const p = me.profile || {};
  const hints = me.hints.length
    ? me.hints.map(h => `<div class="mu-hint${h.level === 'open' ? ' mu-urgent' : ''}"><span class="mu-hint-text">${escHtml(h.text)}</span>${statusChip(h.level, h.level === 'open' ? 'fehlt' : 'bald fällig')}</div>`).join('')
    : `<div class="mu-hint mu-done"><span class="mu-hint-text">Alles da, gerade ist nichts zu tun.</span>${statusChip('done', 'vollständig')}</div>`;
  root.innerHTML = `<div class="page-head"><p class="page-meta">Personalakte</p><h2 class="page-title">Meine Unterlagen</h2></div>
    <div class="mu-hints" id="meHints">${hints}</div>
    <section class="mu-section"><h3>Dokumente</h3>
      ${uploadForm()}
      <div id="docList">${docRows()}</div>
    </section>
    <section class="mu-section"><h3>Meine Angaben</h3>${facts(p)}</section>
    <section class="mu-section"><h3>Stundenlohn</h3>${wage()}</section>
    <section class="mu-section"><h3>Führerschein</h3>${license(p)}</section>
    <p class="mu-note">Ändern kann nur die Geschäftsführung. Stimmt etwas nicht, sag Bescheid.</p>`;
  bind();
}

function uploadForm() {
  return `<div class="mu-upload"><h4>Dokument hochladen</h4>
    <div class="mu-fields">
      <div class="form-group wide"><label for="docKind">Was lädst du hoch?</label><select id="docKind">
        <option value="">Bitte wählen</option>${Object.entries(me.kinds).map(([k, n]) => `<option value="${k}">${escHtml(n)}</option>`).join('')}</select></div>
      <div class="form-group wide" id="docTitleGroup" hidden><label for="docTitle">Was ist es?</label><input type="text" id="docTitle" autocomplete="off"></div>
      <div class="form-group" id="docDateGroup" hidden><label for="docDate">Datum</label><input type="date" id="docDate"></div>
      <div class="form-group" id="docUntilGroup" hidden><label for="docUntil">Gültig bis</label><input type="date" id="docUntil"></div>
      <div class="form-group wide"><span class="label-text" id="docFileLabel">Foto oder PDF</span>
        <div class="file-pick"><input type="file" id="docFile" accept="application/pdf,image/*" aria-labelledby="docFileLabel docFileBtn">
          <label class="btn btn-secondary btn-sm" for="docFile" id="docFileBtn">Foto machen oder Datei wählen</label>
          <span class="file-pick-name" id="docFileName">Noch nichts gewählt</span></div></div>
    </div>
    <div id="docError"></div>
    <button class="btn btn-accent" type="button" id="docUpload">Hochladen</button>
    <p class="mu-ok" id="docOk" role="status"></p>
  </div>`;
}

function docRows() {
  if (!me.docs.length) return '<p class="mu-empty">Noch keine Dokumente.</p>';
  return `<div class="row-list">${me.docs.map(d => {
    const sub = [d.doc_date ? de(d.doc_date) : '', d.valid_until ? `gültig bis ${de(d.valid_until)}` : '', d.by_self ? 'von dir hochgeladen' : ''].filter(Boolean).join(', ');
    return `<div class="mu-line"><div class="mu-line-info"><div class="mu-line-title">${escHtml(d.kind === 'sonstiges' && d.title ? d.title : d.kindName)}</div>
      ${sub ? `<div class="mu-line-sub">${escHtml(sub)}</div>` : ''}</div>
      <a class="btn btn-secondary btn-sm" href="/api/me/unterlagen/${d.id}/file" target="_blank" rel="noopener">Öffnen</a></div>`;
  }).join('')}</div>`;
}

function facts(p) {
  const v = x => (x ? escHtml(x) : '<span class="mu-missing">nicht hinterlegt</span>');
  const addr = [p.street, [p.zip, p.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return `<dl class="mu-facts">
    <dt>Beschäftigung</dt><dd>${v(p.employment ? me.employments[p.employment] : '')}</dd>
    <dt>Eintritt</dt><dd>${v(de(p.entry_date))}</dd>
    <dt>Geburtsdatum</dt><dd>${v(de(p.birth_date))}</dd>
    <dt>Anschrift</dt><dd>${v(addr)}</dd>
    <dt>Telefon</dt><dd>${v(p.phone)}</dd>
    <dt>E-Mail</dt><dd>${v(p.email)}</dd>
    <dt>Notfallkontakt</dt><dd>${v([p.emergency_name, p.emergency_phone].filter(Boolean).join(', '))}</dd>
    <dt>Kleidergröße</dt><dd>${v(p.clothing_size)}</dd>
  </dl>`;
}

function wage() {
  const cur = me.currentWage;
  const later = me.wages.filter(w => w.valid_from > me.today).sort((a, b) => (a.valid_from < b.valid_from ? -1 : 1));
  return `<div class="mu-big">${cur ? euro(cur.cents) : '<span class="mu-missing">Noch nicht hinterlegt</span>'}</div>
    ${cur ? `<p class="mu-line-sub">je Stunde, seit ${de(cur.valid_from)}</p>` : ''}
    ${later.map(w => `<p class="mu-note">Ab ${de(w.valid_from)}: ${euro(w.cents)} je Stunde</p>`).join('')}`;
}

function license(p) {
  const classes = p.license_classes || [];
  if (p.license_has === false) return '<dl class="mu-facts"><dt>Vorhanden</dt><dd>Nein</dd></dl>';
  if (p.license_has !== true) return '<dl class="mu-facts"><dt>Vorhanden</dt><dd><span class="mu-missing">keine Angabe</span></dd></dl>';
  return `<dl class="mu-facts">
    <dt>Vorhanden</dt><dd>Ja</dd>
    <dt>Klassen</dt><dd>${classes.length ? escHtml(classes.join(', ')) : '<span class="mu-missing">keine hinterlegt</span>'}${p.license_other ? `<br>${escHtml(p.license_other)}` : ''}</dd>
  </dl>`;
}

function syncForm() {
  const rule = DOC_RULES[document.getElementById('docKind').value] || {};
  document.getElementById('docTitleGroup').hidden = !rule.title;
  document.getElementById('docDateGroup').hidden = !rule.date;
  if (rule.date) document.querySelector('label[for="docDate"]').textContent = rule.date;
  document.getElementById('docUntilGroup').hidden = !rule.until;
  if (rule.until) document.querySelector('label[for="docUntil"]').textContent = rule.until;
  // Ein einzelnes Datumsfeld nimmt die ganze Breite.
  document.getElementById('docDateGroup').classList.toggle('wide', !rule.until);
  document.getElementById('docUntilGroup').classList.toggle('wide', !rule.date);
}

function bind() {
  const $ = id => document.getElementById(id);
  $('docKind').addEventListener('change', syncForm);
  $('docFile').addEventListener('change', () => { const f = $('docFile').files[0]; $('docFileName').textContent = f ? f.name : 'Noch nichts gewählt'; });
  $('docUpload').addEventListener('click', async () => {
    const error = text => { $('docError').innerHTML = text ? `<div class="alert alert-error" role="alert">${escHtml(text)}</div>` : ''; };
    const kind = $('docKind').value;
    const rule = DOC_RULES[kind] || {};
    const file = $('docFile').files[0];
    if (!kind) return error('Bitte wählen, was du hochlädst.');
    if (rule.title && !$('docTitle').value.trim()) return error('Bitte kurz sagen, was es ist.');
    if (rule.dateRequired && !$('docDate').value) return error('Bitte das Datum der Belehrung angeben.');
    if (rule.untilRequired && !$('docUntil').value) return error('Bitte angeben, bis wann die Bescheinigung gilt.');
    if (!file) return error('Bitte ein Foto machen oder eine Datei wählen.');
    const form = new FormData();
    form.append('kind', kind);
    if (rule.title) form.append('title', $('docTitle').value.trim());
    if (rule.date) form.append('doc_date', $('docDate').value);
    if (rule.until) form.append('valid_until', $('docUntil').value);
    form.append('file', file);
    const btn = $('docUpload');
    btn.disabled = true;
    btn.textContent = 'Wird hochgeladen …';
    try {
      const res = await fetch('/api/me/unterlagen', { method: 'POST', body: form });
      if (res.status === 401) { location.href = '/login.html'; return; }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { error(data.error || 'Das hat nicht geklappt. Bitte noch einmal versuchen.'); return; }
      await load();
      document.getElementById('docOk').textContent = 'Hochgeladen. Die Geschäftsführung bekommt Bescheid.';
    } catch {
      error('Keine Verbindung. Bitte noch einmal versuchen, sobald du online bist.');
    } finally {
      if (document.body.contains(btn)) { btn.disabled = false; btn.textContent = 'Hochladen'; }
    }
  });
}

load();

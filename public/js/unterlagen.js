'use strict';
// Meine Unterlagen: Mitarbeiter sehen ihre Angaben, ihren Lohn, ihren Führerschein und ihre Dokumente und laden selbst
// Unterlagen hoch (Personalfragebogen, Hygienebelehrung, Immatrikulationsbescheinigung usw.). Anschrift, Telefon und
// E-Mail ändern sie selbst (PUT /api/me/angaben), alles andere nur die Geschäftsführung.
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
let editContact = false;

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
    <section class="mu-section" id="secContact"><h3>Anschrift und Kontakt</h3>${editContact ? contactForm(p) : contact(p)}
      <p class="mu-ok" id="contactOk" role="status"></p></section>
    <section class="mu-section" id="secFacts"><h3>Meine Angaben</h3>${facts(p)}</section>
    <section class="mu-section"><h3>Stundenlohn</h3>${wage()}</section>
    <section class="mu-section"><h3>Führerschein</h3>${license(p)}</section>
    <p class="mu-note">Anschrift, Telefon und E-Mail änderst du selbst. Alles andere ändert die Geschäftsführung. Stimmt etwas nicht, sag Bescheid.</p>`;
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

const shown = x => (x ? escHtml(x) : '<span class="mu-missing">nicht hinterlegt</span>');
const attr = x => escHtml(x == null ? '' : x);

// Anschrift, Telefon und E-Mail: lesen mit „Ändern“, oder als Formular.
function contact(p) {
  const addr = [p.street, [p.zip, p.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return `<dl class="mu-facts">
    <dt>Anschrift</dt><dd>${shown(addr)}</dd>
    <dt>Telefon</dt><dd>${shown(p.phone)}</dd>
    <dt>E-Mail</dt><dd>${shown(p.email)}</dd>
  </dl>
  <button class="btn btn-secondary btn-sm mu-edit" type="button" id="contactEdit">Ändern</button>`;
}

function contactForm(p) {
  const input = (key, label, opts = {}) => `<div class="form-group ${opts.wide ? 'wide' : ''}"><label for="c_${key}">${label}</label>
    <input type="${opts.type || 'text'}" id="c_${key}" data-key="${key}" value="${attr(p[key])}" autocomplete="${opts.auto}" ${opts.mode ? `inputmode="${opts.mode}"` : ''}></div>`;
  return `<div class="mu-fields">
      ${input('street', 'Straße und Hausnummer', { wide: true, auto: 'street-address' })}
      ${input('zip', 'PLZ', { mode: 'numeric', auto: 'postal-code' })}
      ${input('city', 'Ort', { auto: 'address-level2' })}
      ${input('phone', 'Telefon', { wide: true, type: 'tel', auto: 'tel' })}
      ${input('email', 'E-Mail', { wide: true, type: 'email', auto: 'email' })}
    </div>
    <div id="contactError"></div>
    <div class="mu-actions"><button class="btn btn-accent" type="button" id="contactSave">Speichern</button>
      <button class="btn btn-secondary" type="button" id="contactCancel">Abbrechen</button></div>`;
}

function facts(p) {
  return `<dl class="mu-facts">
    <dt>Beschäftigung</dt><dd>${shown(p.employment ? me.employments[p.employment] : '')}</dd>
    <dt>Eintritt</dt><dd>${shown(de(p.entry_date))}</dd>
    <dt>Geburtsdatum</dt><dd>${shown(de(p.birth_date))}</dd>
    <dt>Kleidergröße</dt><dd>${shown(p.clothing_size)}</dd>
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

function bindContact() {
  const $ = id => document.getElementById(id);
  const rerender = (edit, ok) => {
    editContact = edit;
    render();
    if (edit) $('c_street').focus();
    if (ok) $('contactOk').textContent = ok;
  };
  if (!editContact) { $('contactEdit').addEventListener('click', () => rerender(true)); return; }
  $('contactCancel').addEventListener('click', () => rerender(false));
  $('contactSave').addEventListener('click', async () => {
    const error = text => { $('contactError').innerHTML = text ? `<div class="alert alert-error" role="alert">${escHtml(text)}</div>` : ''; };
    const body = {};
    document.querySelectorAll('#secContact [data-key]').forEach(el => { body[el.dataset.key] = el.value.trim(); });
    if (body.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) return error('E-Mail: bitte eine gültige Adresse eingeben, z. B. name@beispiel.de.');
    if (body.zip && !/^\d+$/.test(body.zip)) return error('PLZ: bitte nur Ziffern eingeben.');
    const btn = $('contactSave');
    btn.disabled = true;
    btn.textContent = 'Wird gespeichert …';
    try {
      const res = await fetch('/api/me/angaben', { method: 'PUT', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
      if (res.status === 401) { location.href = '/login.html'; return; }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { error(data.error || 'Das hat nicht geklappt. Bitte noch einmal versuchen.'); return; }
      Object.assign(me.profile || (me.profile = {}), Object.fromEntries(Object.entries(body).map(([k, v]) => [k, v || null])));
      rerender(false, data.changed && data.changed.length ? 'Gespeichert. Die Geschäftsführung bekommt Bescheid.' : 'Nichts geändert.');
    } catch {
      error('Keine Verbindung. Bitte noch einmal versuchen, sobald du online bist.');
    } finally {
      if (document.body.contains(btn)) { btn.disabled = false; btn.textContent = 'Speichern'; }
    }
  });
}

function bind() {
  const $ = id => document.getElementById(id);
  bindContact();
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

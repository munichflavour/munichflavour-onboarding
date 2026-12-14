'use strict';
// Dialog „Testprojekt“ (anlegen und ändern), gemeinsam für Liste und Detail. Zeiten gelten immer als Münchner Zeit,
// genau wie die Anzeige auf der Detailseite. Kunde und Ort per Suche, Ansprechpartner aus dem gewählten Kontakt.
// Findet die Suche nicht das Richtige, legt ein kleines Formular den Kontakt gleich als Testeintrag an.
window.ProjektForm = (function () {
  const { $, esc, api, errorText, openDialog, closeDialog } = window.BT;
  const TZ = 'Europe/Berlin';

  // ---- Münchner Zeit <-> ISO ----
  function teile(t) {
    const p = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(t)).forEach(x => { p[x.type] = x.value; });
    return p;
  }
  const versatz = t => { const p = teile(t); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(t / 60000) * 60000; };
  function zuEingabe(iso) {
    if (!iso) return '';
    const p = teile(Date.parse(iso));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  }
  function ausEingabe(v) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v || '')) return '';
    const roh = Date.parse(`${v}:00Z`);
    let t = roh - versatz(roh);
    t = roh - versatz(t); // Sommerzeit-Wechsel zwischen Schätzung und Ergebnis
    return new Date(t).toISOString();
  }

  // ---- Dialog ----
  const HTML = `<div id="projektDialog" class="modal-overlay hidden" role="dialog" aria-modal="true" aria-labelledby="projektDialogTitel">
    <form class="modal bt-modal-weit" id="projektForm" novalidate>
      <div class="modal-title" id="projektDialogTitel">Testprojekt</div>
      <div class="form-group"><label for="fName">Name</label><input type="text" id="fName" maxlength="200" autocomplete="off"></div>
      <div class="bt-form-row">
        <div class="form-group"><label for="fStatus">Status</label><select id="fStatus"></select></div>
        <div class="form-group"><label for="fArt">Projektart</label><select id="fArt"></select></div>
      </div>
      <fieldset class="bt-zeiten"><legend>Zeitplan (Münchner Zeit)</legend>
        <div class="bt-form-row">
          <div class="form-group"><label for="fAufbau">Beginn Aufbau</label><input type="datetime-local" id="fAufbau"></div>
          <div class="form-group"><label for="fServiceVon">Beginn Service</label><input type="datetime-local" id="fServiceVon"></div>
          <div class="form-group"><label for="fServiceBis">Ende Service</label><input type="datetime-local" id="fServiceBis"></div>
          <div class="form-group"><label for="fAbbau">Ende Abbau</label><input type="datetime-local" id="fAbbau"></div>
        </div>
      </fieldset>
      ${['kunde', 'ort'].map(w => `<div class="form-group bt-wahl" data-wahl-art="${w}">
        <label for="f${w}Suche">${w === 'kunde' ? 'Kunde' : 'Ort'}</label>
        <div class="bt-wahl-aktuell hidden"><span class="bt-wahl-name"></span><button type="button" class="btn btn-secondary btn-sm" data-wahl-weg>Ändern</button></div>
        <input type="search" id="f${w}Suche" placeholder="${w === 'kunde' ? 'Kunde suchen' : 'Ort suchen'}" autocomplete="off">
        <div class="bt-treffer" id="${w}Treffer"></div>
        <div class="bt-neu hidden" id="${w}Neu" role="group" aria-labelledby="${w}NeuTitel">
          <div class="bt-neu-titel" id="${w}NeuTitel">${w === 'kunde' ? 'Neuer Testkunde' : 'Neuer Testort'}</div>
          <div class="form-group"><label for="f${w}NeuName">Name</label><input type="text" id="f${w}NeuName" maxlength="200" autocomplete="off"></div>
          <div class="form-group"><label for="f${w}NeuArt">Art</label><select id="f${w}NeuArt"><option value="firma">Firma</option><option value="privat">Privat</option></select></div>
          <div class="bt-form-row">
            <div class="form-group"><label for="f${w}NeuStrasse">Straße</label><input type="text" id="f${w}NeuStrasse" maxlength="200" autocomplete="off"></div>
            <div class="form-group"><label for="f${w}NeuNr">Hausnummer</label><input type="text" id="f${w}NeuNr" maxlength="200" autocomplete="off"></div>
          </div>
          <div class="bt-form-row">
            <div class="form-group"><label for="f${w}NeuPlz">PLZ</label><input type="text" id="f${w}NeuPlz" maxlength="200" inputmode="numeric" autocomplete="off"></div>
            <div class="form-group"><label for="f${w}NeuOrt">Ort</label><input type="text" id="f${w}NeuOrt" maxlength="200" autocomplete="off"></div>
          </div>
          <div class="bt-form-row">
            <div class="form-group"><label for="f${w}NeuEmail">E-Mail</label><input type="email" id="f${w}NeuEmail" maxlength="200" autocomplete="off"></div>
            <div class="form-group"><label for="f${w}NeuTelefon">Telefon</label><input type="tel" id="f${w}NeuTelefon" maxlength="200" autocomplete="off"></div>
          </div>
          <p id="${w}NeuMsg" class="bt-msg bt-msg-error" role="alert"></p>
          <div class="bt-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-neu-weg>Abbrechen</button>
            <button type="button" class="btn btn-primary btn-sm" data-neu-speichern>${w === 'kunde' ? 'Kunden anlegen' : 'Ort anlegen'}</button>
          </div>
        </div>
        <label for="f${w}Ap" class="bt-mt-s">Ansprechpartner</label>
        <div class="bt-ap-zeile">
          <select id="f${w}Ap" disabled><option value="">Keiner</option></select>
          <button type="button" class="btn btn-secondary btn-sm" id="${w}ApNeuBtn" aria-label="Neuer Ansprechpartner" disabled>Neu</button>
        </div>
        <div class="bt-neu hidden" id="${w}ApNeu" role="group" aria-labelledby="${w}ApNeuTitel">
          <div class="bt-neu-titel" id="${w}ApNeuTitel">Neuer Test-Ansprechpartner</div>
          <div class="bt-form-row">
            <div class="form-group"><label for="f${w}ApNeuVorname">Vorname</label><input type="text" id="f${w}ApNeuVorname" maxlength="200" autocomplete="off"></div>
            <div class="form-group"><label for="f${w}ApNeuNachname">Nachname</label><input type="text" id="f${w}ApNeuNachname" maxlength="200" autocomplete="off"></div>
          </div>
          <div class="form-group"><label for="f${w}ApNeuFunktion">Funktion</label><input type="text" id="f${w}ApNeuFunktion" maxlength="200" autocomplete="off"></div>
          <div class="form-group"><label for="f${w}ApNeuEmail">E-Mail</label><input type="email" id="f${w}ApNeuEmail" maxlength="200" autocomplete="off"></div>
          <div class="bt-form-row">
            <div class="form-group"><label for="f${w}ApNeuTelefon">Telefon</label><input type="tel" id="f${w}ApNeuTelefon" maxlength="200" autocomplete="off"></div>
            <div class="form-group"><label for="f${w}ApNeuHandy">Handy</label><input type="tel" id="f${w}ApNeuHandy" maxlength="200" autocomplete="off"></div>
          </div>
          <p id="${w}ApNeuMsg" class="bt-msg bt-msg-error" role="alert"></p>
          <div class="bt-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-ap-weg>Abbrechen</button>
            <button type="button" class="btn btn-primary btn-sm" data-ap-speichern>Ansprechpartner anlegen</button>
          </div>
        </div>
      </div>`).join('')}
      <div class="bt-form-row">
        <div class="form-group"><label for="fGaeste">Gäste</label><input type="text" id="fGaeste" inputmode="numeric" autocomplete="off"></div>
        <div class="form-group"><label for="fAnlass">Anlass</label><input type="text" id="fAnlass" maxlength="200" autocomplete="off"></div>
      </div>
      <div class="form-group"><label for="fHinweise">Hinweise</label><textarea id="fHinweise" maxlength="4000"></textarea></div>
      <p id="projektFormMsg" class="bt-msg bt-msg-error" role="alert"></p>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-close>Abbrechen</button>
        <button type="submit" class="btn btn-primary">Speichern</button>
      </div>
    </form>
  </div>`;
  document.body.insertAdjacentHTML('beforeend', HTML);

  let bearbeiten = null;
  let fertig = null;
  let listenGeladen = null;
  const gewaehlt = { kunde: null, ort: null };

  async function ladeListen() {
    const r = await api('GET', '/api/betrieb/projekte/listen');
    const l = r.ok ? r.data : { status: [], arten: [] };
    $('fStatus').innerHTML = '<option value="">Kein Status</option>' + l.status.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
    $('fArt').innerHTML = '<option value="">Keine</option>' + l.arten.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('');
  }

  // Kontaktwahl: Suche, Treffer, gewählter Kontakt mit seinen Ansprechpartnern
  const box = w => document.querySelector(`[data-wahl-art="${w}"]`);
  async function waehle(w, kontakt, apId) {
    gewaehlt[w] = kontakt;
    const b = box(w);
    $(`${w}Neu`).classList.add('hidden');
    $(`${w}ApNeu`).classList.add('hidden');
    b.querySelector('.bt-wahl-aktuell').classList.toggle('hidden', !kontakt);
    $(`f${w}Suche`).classList.toggle('hidden', !!kontakt);
    $(`${w}Treffer`).innerHTML = '';
    b.querySelector('.bt-wahl-name').textContent = kontakt ? kontakt.name : '';
    $(`${w}ApNeuBtn`).disabled = !kontakt;
    await ladePersonen(w, apId);
  }
  // Ansprechpartner des gewählten Kontakts; Testpersonen an importierten Kontakten tragen „(Test)“.
  async function ladePersonen(w, apId) {
    const kontakt = gewaehlt[w];
    const sel = $(`f${w}Ap`);
    sel.innerHTML = '<option value="">Keiner</option>';
    sel.disabled = !kontakt;
    if (!kontakt) return;
    const r = await api('GET', `/api/betrieb/kontakte/${kontakt.id}`);
    if (gewaehlt[w] !== kontakt) return; // inzwischen anderer Kontakt gewählt
    const personen = r.ok ? r.data.ansprechpartner : [];
    const mitTest = r.ok && !r.data.test;
    sel.innerHTML += personen.map(p => `<option value="${p.id}">${esc(([p.vorname, p.nachname].filter(Boolean).join(' ') || 'Ohne Namen') + (mitTest && p.test ? ' (Test)' : ''))}</option>`).join('');
    sel.value = apId ? String(apId) : '';
  }
  const suchTimer = {};
  ['kunde', 'ort'].forEach((w) => {
    $(`f${w}Suche`).addEventListener('input', (e) => {
      clearTimeout(suchTimer[w]);
      const q = e.target.value.trim();
      suchTimer[w] = setTimeout(async () => {
        if (!q) { $(`${w}Treffer`).innerHTML = ''; return; }
        const r = await api('GET', `/api/betrieb/kontakte?liste=${w === 'kunde' ? 'kunden' : 'orte'}&q=${encodeURIComponent(q)}`);
        const liste = r.ok ? r.data.kontakte.filter(k => !k.verschwunden).slice(0, 8) : [];
        if ($(`f${w}Suche`).value.trim() !== q) return; // inzwischen weitergetippt
        $(`${w}Treffer`).innerHTML = (liste.length
          ? liste.map(k => `<button type="button" class="bt-treffer-row" data-kontakt="${k.id}">${esc(k.name)}<span class="bt-hint">${esc([k.plz, k.ort].filter(Boolean).join(' '))}</span></button>`).join('')
          : '<p class="bt-hint">Nichts gefunden.</p>')
          + `<button type="button" class="bt-treffer-row bt-treffer-neu" data-neu>„${esc(q)}“ als ${w === 'kunde' ? 'neuen Kunden' : 'neuen Ort'} anlegen</button>`;
      }, 200);
    });
    $(`${w}Treffer`).addEventListener('click', (e) => {
      if (e.target.closest('[data-neu]')) { zeigeNeu(w); return; }
      const b = e.target.closest('[data-kontakt]');
      if (b) waehle(w, { id: Number(b.dataset.kontakt), name: b.firstChild.textContent }, null);
    });
    box(w).querySelector('[data-wahl-weg]').addEventListener('click', () => { waehle(w, null); $(`f${w}Suche`).focus(); });
    $(`${w}Neu`).querySelector('[data-neu-speichern]').addEventListener('click', () => legeAn(w));
    $(`${w}Neu`).querySelector('[data-neu-weg]').addEventListener('click', () => {
      $(`${w}Neu`).classList.add('hidden');
      $(`f${w}Suche`).classList.remove('hidden');
      $(`f${w}Suche`).focus();
    });
    // Enter im kleinen Formular legt den Kontakt an, statt das ganze Projekt abzuschicken.
    $(`${w}Neu`).addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); legeAn(w); }
    });
    $(`${w}ApNeuBtn`).addEventListener('click', () => zeigeApNeu(w));
    $(`${w}ApNeu`).querySelector('[data-ap-speichern]').addEventListener('click', () => legeApAn(w));
    $(`${w}ApNeu`).querySelector('[data-ap-weg]').addEventListener('click', () => {
      $(`${w}ApNeu`).classList.add('hidden');
      $(`${w}ApNeuBtn`).focus();
    });
    $(`${w}ApNeu`).addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); legeApAn(w); }
    });
  });

  const AP_FELDER = { Vorname: 'vorname', Nachname: 'nachname', Funktion: 'funktion', Email: 'email', Telefon: 'telefon', Handy: 'handy' };
  function zeigeApNeu(w) {
    if (!gewaehlt[w]) return;
    Object.keys(AP_FELDER).forEach((f) => { $(`f${w}ApNeu${f}`).value = ''; });
    $(`${w}ApNeuMsg`).textContent = '';
    $(`${w}ApNeu`).classList.remove('hidden');
    $(`f${w}ApNeuVorname`).focus();
  }
  async function legeApAn(w) {
    const kontakt = gewaehlt[w];
    if (legtAn || !kontakt) return;
    const body = {};
    Object.entries(AP_FELDER).forEach(([f, key]) => { body[key] = $(`f${w}ApNeu${f}`).value; });
    legtAn = true;
    try {
      const r = await api('POST', `/api/betrieb/kontakte/${kontakt.id}/ansprechpartner`, body);
      if (!r.ok) { $(`${w}ApNeuMsg`).textContent = errorText(r, 'Nicht angelegt. Bitte erneut versuchen.'); return; }
      $(`${w}ApNeu`).classList.add('hidden');
      await ladePersonen(w, r.data.id);
    } finally { legtAn = false; }
  }

  const NEU_FELDER = { Strasse: 'strasse', Nr: 'hausnummer', Plz: 'plz', Ort: 'ort', Email: 'email', Telefon: 'telefon' };
  function zeigeNeu(w) {
    $(`f${w}NeuName`).value = $(`f${w}Suche`).value.trim();
    $(`f${w}NeuArt`).value = w === 'kunde' ? 'privat' : 'firma';
    Object.keys(NEU_FELDER).forEach((f) => { $(`f${w}Neu${f}`).value = ''; });
    $(`${w}NeuMsg`).textContent = '';
    $(`f${w}Suche`).classList.add('hidden');
    $(`${w}Treffer`).innerHTML = '';
    $(`${w}Neu`).classList.remove('hidden');
    $(`f${w}NeuName`).focus();
  }
  let legtAn = false;
  async function legeAn(w) {
    if (legtAn) return;
    const body = { name: $(`f${w}NeuName`).value, art: $(`f${w}NeuArt`).value, istKunde: w === 'kunde', istOrt: w === 'ort' };
    Object.entries(NEU_FELDER).forEach(([f, key]) => { body[key] = $(`f${w}Neu${f}`).value; });
    legtAn = true;
    try {
      const r = await api('POST', '/api/betrieb/kontakte', body);
      if (!r.ok) { $(`${w}NeuMsg`).textContent = errorText(r, 'Nicht angelegt. Bitte erneut versuchen.'); return; }
      await waehle(w, { id: r.data.id, name: body.name.trim() }, null);
    } finally { legtAn = false; }
  }

  async function open(p, onSaved) {
    bearbeiten = p || null;
    fertig = onSaved;
    listenGeladen = listenGeladen || ladeListen();
    await listenGeladen;
    $('projektDialogTitel').textContent = p ? 'Testprojekt ändern' : 'Testprojekt anlegen';
    $('fName').value = p ? p.name : '';
    $('fStatus').value = p && p.status ? String(p.status.id) : '';
    $('fArt').value = p && p.art ? String(p.art.id) : '';
    $('fAufbau').value = zuEingabe(p && p.planVon);
    $('fServiceVon').value = zuEingabe(p && p.nutzungVon);
    $('fServiceBis').value = zuEingabe(p && p.nutzungBis);
    $('fAbbau').value = zuEingabe(p && p.planBis);
    $('fGaeste').value = p && p.gaeste !== null && p.gaeste !== undefined ? String(p.gaeste) : '';
    $('fAnlass').value = p ? p.anlass || '' : '';
    $('fHinweise').value = p ? p.hinweise || '' : '';
    $('fkundeSuche').value = '';
    $('fortSuche').value = '';
    ['kundeNeu', 'ortNeu', 'kundeApNeu', 'ortApNeu'].forEach((id) => { $(id).classList.add('hidden'); });
    $('projektFormMsg').textContent = '';
    await Promise.all([waehle('kunde', p && p.kunde, p && p.kundeAp && p.kundeAp.id), waehle('ort', p && p.ort, p && p.ortAp && p.ortAp.id)]);
    openDialog($('projektDialog'));
  }

  $('projektForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const g = $('fGaeste').value.trim();
    const body = {
      name: $('fName').value,
      statusId: $('fStatus').value ? Number($('fStatus').value) : null,
      artId: $('fArt').value ? Number($('fArt').value) : null,
      kundeId: gewaehlt.kunde ? gewaehlt.kunde.id : null,
      kundeApId: $('fkundeAp').value ? Number($('fkundeAp').value) : null,
      ortId: gewaehlt.ort ? gewaehlt.ort.id : null,
      ortApId: $('fortAp').value ? Number($('fortAp').value) : null,
      aufbauVon: ausEingabe($('fAufbau').value), serviceVon: ausEingabe($('fServiceVon').value),
      serviceBis: ausEingabe($('fServiceBis').value), abbauBis: ausEingabe($('fAbbau').value),
      gaeste: g === '' ? null : (/^\d+$/.test(g) ? Number(g) : -1),
      anlass: $('fAnlass').value, hinweise: $('fHinweise').value,
    };
    const r = bearbeiten ? await api('PUT', `/api/betrieb/projekte/${bearbeiten.id}`, body) : await api('POST', '/api/betrieb/projekte', body);
    if (!r.ok) { $('projektFormMsg').textContent = errorText(r, 'Nicht gespeichert. Bitte erneut versuchen.'); return; }
    closeDialog($('projektDialog'));
    if (fertig) fertig(bearbeiten ? bearbeiten.id : r.data.id);
  });

  return { open };
})();

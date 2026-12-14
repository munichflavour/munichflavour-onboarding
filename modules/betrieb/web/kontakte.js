'use strict';
// Kunden und Orte (Projekte (Test), Phase 1): Liste mit Suche und Filter, Details mit Ansprechpartnern,
// Testkunden und Testorte, unter Kunden die möglichen Doppelten.
(function () {
  const { $, esc, api, errorText, tag, openDialog, closeDialog } = window.BT;
  const liste = new URLSearchParams(location.search).get('liste') === 'orte' ? 'orte' : 'kunden';
  const kunden = liste === 'kunden';
  const TITEL = kunden ? 'Kunden' : 'Orte';
  const TEST = kunden ? 'Testkunde' : 'Testort';
  let bearbeiten = null;

  document.title = `${TITEL}: Projekte (Test)`;
  $('seitenTitel').textContent = TITEL;
  $('seitenHilfe').textContent = kunden
    ? 'Kunden aus Rentman, nur zum Ansehen. Firmen vollständig, Privatkunden nur mit einem Projekt in den letzten 3 Jahren.'
    : 'Orte aus Rentman, nur zum Ansehen. Ein Hotel kann zugleich Kunde und Ort sein.';
  $('neuBtn').textContent = `${TEST} anlegen`;
  if (!kunden) { $('doppelteSec').classList.add('hidden'); $('split').classList.remove('bt-split'); }

  const ART = { firma: 'Firma', privat: 'Privat' };
  const plzOrt = k => [k.plz, k.ort].filter(Boolean).join(' ');

  function zeile(k) {
    const meta = [ART[k.art], plzOrt(k), k.personen ? `${k.personen} Ansprechpartner` : ''].filter(Boolean).join(', ');
    const tags = [k.test ? tag('Test') : '', k.verschwunden ? tag('Nicht mehr in Rentman') : ''].join('');
    return `<button type="button" class="list-row bt-row" data-kontakt="${k.id}">
      <span class="list-row-info"><span class="list-row-title">${esc(k.name)}</span><span class="list-row-sub">${esc(meta)}</span></span>${tags}</button>`;
  }

  let suchTimer = null;
  async function loadListe() {
    const p = new URLSearchParams({ liste });
    if ($('q').value.trim()) p.set('q', $('q').value.trim());
    if ($('filter').value) p.set('filter', $('filter').value);
    const r = await api('GET', `/api/betrieb/kontakte?${p}`);
    if (!r.ok) { $('kontaktMsg').textContent = errorText(r, `${TITEL} nicht geladen.`); return; }
    $('kontaktMsg').textContent = '';
    const { gesamt, kontakte } = r.data;
    $('kontaktMeta').textContent = `${gesamt} ${TITEL}${gesamt > kontakte.length ? `, die ersten ${kontakte.length} angezeigt` : ''}`;
    $('kontaktList').innerHTML = kontakte.length ? kontakte.map(zeile).join('')
      : `<p class="bt-empty">${$('q').value.trim() || $('filter').value ? 'Nichts gefunden.' : 'Noch keine Einträge. Erst unter „Import und Abgleich“ importieren.'}</p>`;
  }
  $('q').addEventListener('input', () => { clearTimeout(suchTimer); suchTimer = setTimeout(loadListe, 250); });
  $('filter').addEventListener('change', loadListe);

  async function loadDoppelte() {
    if (!kunden) return;
    const r = await api('GET', '/api/betrieb/doppelte');
    if (!r.ok) { $('doppelteList').innerHTML = `<p class="bt-msg bt-msg-error">${esc(errorText(r, 'Nicht geladen.'))}</p>`; return; }
    $('doppelteList').innerHTML = r.data.length
      ? r.data.map(g => `<div class="bt-doppelt"><span class="bt-meta">Gleiche ${esc(g.grund)}</span>${g.kontakte.map(k =>
        `<button type="button" class="list-row bt-row" data-kontakt="${k.id}"><span class="list-row-info"><span class="list-row-title">${esc(k.name)}</span></span></button>`).join('')}</div>`).join('')
      : '<p class="bt-empty">Keine möglichen Doppelten.</p>';
  }

  // ---- Details ----
  const feld = (label, value) => (value === null || value === undefined || value === '' ? '' : `<div class="bt-dl-row"><dt>${esc(label)}</dt><dd>${value}</dd></div>`);
  const adresse = a => (a ? [[a.strasse, a.hausnummer].filter(Boolean).join(' '), plzOrt(a), a.land && a.land.toLowerCase() !== 'de' ? a.land.toUpperCase() : '']
    .filter(Boolean).map(esc).join('<br>') : '');
  // Testpersonen an importierten Kontakten tragen das Schild Test (an Testkontakten ist ohnehin alles Test).
  const person = (p, k) => {
    const name = [p.vorname, p.nachname].filter(Boolean).join(' ') || 'Ohne Namen';
    const sub = [p.funktion, p.email, p.telefon, p.handy].filter(Boolean).join(', ');
    return `<div class="bt-person"><span class="list-row-title">${esc(name)}${p.test && !k.test ? ` ${tag('Test')}` : ''}</span>${sub ? `<span class="list-row-sub">${esc(sub)}</span>` : ''}</div>`;
  };

  async function openKontakt(id) {
    const r = await api('GET', `/api/betrieb/kontakte/${id}`);
    if (!r.ok) { $('kontaktMsg').textContent = errorText(r, 'Nicht geladen.'); return; }
    const k = r.data;
    const rolle = k.istKunde && k.istOrt ? 'Kunde und Ort' : (k.istKunde ? 'Kunde' : 'Ort');
    $('detailTitle').textContent = k.name;
    $('detailMsg').textContent = '';
    $('detailBody').innerHTML = `<dl class="bt-dl">
      ${feld('Ist', esc(rolle))}
      ${feld('Art', esc(ART[k.art]))}
      ${feld('Herkunft', k.herkunft === 'rentman' ? 'Rentman' : 'Test')}
      ${feld('Kundennummer', esc(k.code))}
      ${feld('Anschrift', adresse(k.anschrift))}
      ${k.istKunde ? feld('Rechnungsanschrift', adresse(k.rechnungsanschrift)) : ''}
      ${feld('E-Mail', k.email ? `<a href="mailto:${esc(k.email)}">${esc(k.email)}</a>` : '')}
      ${feld('Telefon', esc(k.telefon))}
      ${k.istKunde ? feld('USt-IdNr.', esc(k.ustId)) : ''}
      ${feld('Ordner in Rentman', esc(k.ordner))}
      ${k.verschwunden ? feld('Hinweis', 'Nicht mehr in Rentman') : ''}
    </dl>
    <h4 class="bt-sub">Ansprechpartner</h4>
    <div class="bt-rows">${k.ansprechpartner.length ? k.ansprechpartner.map(p => person(p, k)).join('') : '<p class="bt-empty">Keine.</p>'}</div>`;
    $('detailActions').innerHTML = [
      k.rentmanUrl ? `<a class="btn btn-secondary" href="${esc(k.rentmanUrl)}" target="_blank" rel="noopener">In Rentman öffnen</a>` : '',
      k.test ? '<button type="button" class="btn btn-secondary" id="editBtn">Ändern</button><button type="button" class="btn btn-danger btn-sm" id="delBtn">Löschen</button>' : '',
      '<button type="button" class="btn btn-primary" data-close>Schließen</button>',
    ].join('');
    if ($('editBtn')) $('editBtn').addEventListener('click', () => { closeDialog($('detail')); openForm(k); });
    if ($('delBtn')) $('delBtn').addEventListener('click', async () => {
      if (!confirm(`„${k.name}“ löschen?`)) return;
      const d = await api('DELETE', `/api/betrieb/kontakte/${k.id}`);
      if (!d.ok) { $('detailMsg').textContent = errorText(d, 'Nicht gelöscht. Bitte erneut versuchen.'); return; }
      closeDialog($('detail'));
      await loadListe();
    });
    openDialog($('detail'));
  }
  document.addEventListener('click', (e) => {
    const row = e.target.closest('[data-kontakt]');
    if (row) openKontakt(Number(row.dataset.kontakt));
  });

  // ---- Testkunde, Testort ----
  function openForm(k) {
    bearbeiten = k || null;
    $('formTitle').textContent = k ? `${k.test ? 'Testeintrag' : TEST} ändern` : `${TEST} anlegen`;
    const a = (k && k.anschrift) || {};
    $('fName').value = k ? k.name : '';
    $('fArt').value = k ? k.art : 'privat';
    $('fKunde').checked = k ? k.istKunde : kunden;
    $('fOrtCheck').checked = k ? k.istOrt : !kunden;
    $('fStrasse').value = a.strasse || '';
    $('fNr').value = a.hausnummer || '';
    $('fPlz').value = a.plz || '';
    $('fOrt').value = a.ort || '';
    $('fEmail').value = k ? k.email || '' : '';
    $('fTelefon').value = k ? k.telefon || '' : '';
    $('formMsg').textContent = '';
    openDialog($('form'));
  }
  $('neuBtn').addEventListener('click', () => openForm(null));
  $('formEl').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {
      name: $('fName').value, art: $('fArt').value, istKunde: $('fKunde').checked, istOrt: $('fOrtCheck').checked,
      strasse: $('fStrasse').value, hausnummer: $('fNr').value, plz: $('fPlz').value, ort: $('fOrt').value,
      email: $('fEmail').value, telefon: $('fTelefon').value,
    };
    if (bearbeiten) { body.vorname = bearbeiten.vorname || ''; body.nachname = bearbeiten.nachname || ''; }
    const r = bearbeiten ? await api('PUT', `/api/betrieb/kontakte/${bearbeiten.id}`, body) : await api('POST', '/api/betrieb/kontakte', body);
    if (!r.ok) { $('formMsg').textContent = errorText(r, 'Nicht gespeichert. Bitte erneut versuchen.'); return; }
    closeDialog($('form'));
    await loadListe();
    openKontakt(bearbeiten ? bearbeiten.id : r.data.id);
  });

  loadListe();
  loadDoppelte();
})();

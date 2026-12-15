'use strict';
// Ein Projekt (Projekte (Test), Phase 2a, Entwurf docs/superpowers/specs/2026-12-15-betrieb-projektseite-design.md):
// Kopf mit Herkunft, „Was fehlt noch“, Zeitplan und Eckdaten, Kunde und Ort, Material (Leistungen mit Stückpreis,
// darunter „Was eingepackt wird“), Verlauf. Importierte Projekte nur zum Ansehen (und kopieren); Testprojekte mit
// Bearbeiten, Gruppen und Material. Summen, Rabatte und Angebote kommen erst in Phase 4.
(function () {
  const { $, esc, api, errorText, tag, chip, spanne, euro, datum, ART_TEXT, openDialog, closeDialog } = window.BT;
  let warnung = new Map();
  const id = new URLSearchParams(location.search).get('id');

  // Projektzeiten immer in Münchner Zeit (BT.spanne), egal wo das Gerät steht.
  const menge = m => (m === null || m === undefined ? '' : String(m).replace('.', ','));
  const feld = (label, value) => (value === null || value === undefined || value === '' ? '' : `<div class="bt-dl-row"><dt>${esc(label)}</dt><dd>${value}</dd></div>`);
  const mehrzeilig = text => esc(text).replace(/\n/g, '<br>');

  // Kontakt mit Anschrift (öffnet Google Maps) und Ansprechpartner mit anklickbarer Nummer und Mail.
  const MAPS = 'https://www.google.com/maps/search/?api=1&query=';
  function kontakt(titel, k, ap) {
    if (!k && !ap) return feld(titel, '<span class="bt-hint">fehlt</span>');
    const adresse = k ? [[k.strasse, k.hausnummer].filter(Boolean).join(' '), [k.plz, k.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ') : '';
    const karte = adresse ? `<br><a class="bt-maps" href="${MAPS}${encodeURIComponent(`${k.name}, ${adresse}`)}" target="_blank" rel="noopener">${esc(adresse)}</a>` : '';
    const person = ap ? [esc(ap.name), ...[ap.telefon, ap.handy].filter(Boolean).map(t => `<a href="tel:${esc(t.replace(/\s/g, ''))}">${esc(t)}</a>`),
      ap.email ? `<a href="mailto:${esc(ap.email)}">${esc(ap.email)}</a>` : ''].filter(Boolean).join('<br>') : '';
    return feld(titel, k ? `${esc(k.name)}${karte}` : '<span class="bt-hint">fehlt</span>') +
      feld(`Ansprechpartner ${titel === 'Kunde' ? 'Kunde' : 'Ort'}`, person);
  }

  const PFEIL = '<svg class="bt-set-pfeil" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
  const KREUZ = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  // Warnung einer Position; ein zugeklapptes Set zeigt die schlimmste Warnung seines Inhalts.
  function schlimmste(pos) {
    const alle = [warnung.get(pos.artikelId), ...(pos.kinder || []).map(schlimmste)].filter(Boolean);
    return alle.find(w => w.stufe === 'ueberbucht') || alle[0];
  }

  // Eine Position; bei Testprojekten mit Mengenfeld und Entfernen (Set-Inhalte rechnet der Server mit, sie bleiben Text).
  function position(pos, aendern, istKind) {
    const kinder = pos.kinder || [];
    const w = schlimmste(pos);
    const zusatz = [w ? chip(w.stufe === 'ueberbucht' ? 'open' : 'todo', w.stufe === 'ueberbucht' ? `überbucht: ${w.belegt} von ${w.anzahl}` : `knapp: ${w.belegt} von ${w.anzahl}`) : '',
      pos.mengeFehlt ? chip('todo', 'Menge fehlt') : '',
      pos.optional ? tag('Optional') : '', pos.von && pos.bis ? `<span class="bt-hint">${esc(spanne(pos.von, pos.bis))}</span>` : ''].join(' ');
    const preis = pos.preisCent !== null && pos.preisCent !== undefined ? `<span class="bt-pos-preis">je ${esc(euro(pos.preisCent))}</span>` : '';
    const notizen = [pos.bemerkung, pos.interneBemerkung ? `Intern: ${pos.interneBemerkung}` : ''].filter(Boolean)
      .map(t => `<span class="bt-pos-notiz">${mehrzeilig(t)}</span>`).join('');
    const bearbeitbar = aendern && !istKind;
    const mengeTeil = bearbeitbar
      ? `<input type="text" class="bt-menge-input" inputmode="decimal" data-menge="${pos.id}" value="${esc(menge(pos.menge))}" aria-label="Menge für ${esc(pos.name)}">`
      : `<span class="bt-pos-menge">${esc(menge(pos.menge))}</span>`;
    const name = `<span class="bt-pos-name">${esc(pos.name)} ${zusatz}${preis}${notizen}</span>`;
    const weg = bearbeitbar ? `<button type="button" class="btn btn-danger btn-sm bt-pos-weg" data-del-material="${pos.id}" aria-label="${esc(pos.name)} entfernen" title="Entfernen">${KREUZ}</button>` : '';
    if (!kinder.length) return `<div class="bt-pos"><div class="bt-pos-zeile">${mengeTeil}${name}${weg}</div></div>`;
    return `<div class="bt-pos bt-pos-set">
      <div class="bt-pos-zeile">${mengeTeil}<button type="button" class="bt-set-toggle" aria-expanded="false"><span class="bt-set-text">${name}<span class="bt-set-label">Was eingepackt wird (${kinder.length})</span></span>${PFEIL}</button>${weg}</div>
      <div class="bt-set-kinder hidden">${kinder.map(k => position(k, aendern, true)).join('')}</div>
    </div>`;
  }

  function material(p) {
    const aendern = p.test;
    const gruppen = aendern ? p.gruppen.slice() : p.gruppen.filter(g => g.positionen.length || g.bemerkung);
    if (p.ohneGruppe.length) gruppen.push({ id: 0, name: 'Ohne Gruppe', positionen: p.ohneGruppe });
    const knopf = aendern ? '<div class="bt-actions"><button type="button" class="btn btn-secondary" id="addGruppeBtn">Gruppe hinzufügen</button></div>' : '';
    if (!gruppen.length) return `<p class="bt-empty">Kein Material eingetragen.</p>${knopf}`;
    return gruppen.map(g => `<div class="bt-gruppe" data-gruppe="${g.id}">
      <div class="bt-gruppe-kopf"><h4 class="bt-sub">${esc(g.name)}</h4>${aendern && g.id ? `<span class="bt-gruppe-knoepfe">
        <button type="button" class="btn btn-secondary btn-sm" data-rename-gruppe="${g.id}">Umbenennen</button>
        <button type="button" class="btn btn-danger btn-sm" data-del-gruppe="${g.id}">Löschen</button></span>` : ''}</div>
      ${g.bemerkung ? `<p class="bt-hint">${mehrzeilig(g.bemerkung)}</p>` : ''}
      <div class="bt-rows">${g.positionen.map(x => position(x, aendern, false)).join('') || '<p class="bt-empty">Noch kein Artikel.</p>'}</div>
      ${aendern && g.id ? `<div class="bt-actions"><button type="button" class="btn btn-secondary btn-sm" data-add-material="${g.id}">Artikel hinzufügen</button></div>` : ''}
    </div>`).join('') + knopf;
  }

  function render(p) {
    document.title = `${p.name}: Projekte (Test)`;
    $('projektTitel').textContent = p.name;
    $('projektKopf').innerHTML = [p.nummer ? `Nr. ${esc(p.nummer)}` : '', esc(p.art ? p.art.name : '')].filter(Boolean).join(', ') +
      ' ' + [p.status ? tag(p.status.name) : tag('Ohne Status'), tag(p.test ? 'Test' : 'Rentman'), p.verschwunden ? tag('Nicht mehr in Rentman') : ''].join(' ');
    $('projektHerkunft').textContent = p.angelegt
      ? `Angelegt von ${p.angelegt.wer || 'unbekannt'}${p.angelegt.wann ? ` am ${datum(p.angelegt.wann)}` : ''}`
      : `Aus Rentman übernommen${p.importiertAm ? `, zuletzt abgeglichen am ${datum(p.importiertAm)}` : ''}`;
    projekt = p;
    // Je Artikel die schlimmste Warnung (ein Artikel kann im Zeitraum des Projekts mehrere Engpässe haben).
    warnung = new Map();
    for (const e of p.belegung || []) {
      const w = { stufe: e.stufe, anzahl: e.anzahl, belegt: e.stufe === 'ueberbucht' ? e.fest : e.mitOptionen };
      const alt = warnung.get(e.artikelId);
      if (!alt || (w.stufe === 'ueberbucht' && (alt.stufe !== 'ueberbucht' || w.belegt > alt.belegt)) || (alt.stufe === w.stufe && w.belegt > alt.belegt)) warnung.set(e.artikelId, w);
    }
    $('projektAktionen').innerHTML = [
      p.test ? '<button type="button" class="btn btn-secondary" id="editBtn">Bearbeiten</button>' : '',
      '<button type="button" class="btn btn-secondary" id="copyBtn">Als Testprojekt kopieren</button>',
      p.rentmanUrl ? `<a class="btn btn-secondary" href="${esc(p.rentmanUrl)}" target="_blank" rel="noopener">In Rentman öffnen</a>` : '',
      p.test ? '<button type="button" class="btn btn-danger btn-sm" id="deleteBtn">Löschen</button>' : '',
    ].join('');
    const offen = p.offen || [];
    $('offen').classList.remove('hidden');
    $('offen').innerHTML = `<h3 class="section-title" id="h-offen">Was fehlt noch</h3>
      <div class="bt-offen-liste">${offen.length ? offen.map(o => chip(o.stufe, o.text)).join('') : chip('done', 'Alles da')}</div>`;
    const plan = p.zeitplan.length
      ? p.zeitplan.map(z => `<div class="bt-dl-row"><dt>${esc(z.abschnitt)}</dt><dd>${esc(spanne(z.von, z.bis))}</dd></div>`).join('')
      : '<p class="bt-empty">Keine Zeiten eingetragen.</p>';
    const eckdaten = [
      feld('Gäste', p.gaeste !== null && p.gaeste !== undefined ? esc(p.gaeste) : ''),
      feld('Anlass', esc(p.anlass || '')),
      feld('Projektleitung', esc(p.projektleitung || '')),
      feld('Schlagworte', esc(p.schlagworte || '')),
      feld('Hinweise', p.hinweise ? mehrzeilig(p.hinweise) : ''),
    ].join('');
    $('projektInhalt').innerHTML = `<section class="bt-sec" aria-labelledby="h-zeitplan">
        <h3 class="section-title" id="h-zeitplan">Zeitplan</h3>
        <dl class="bt-dl" id="zeitplan">${plan}</dl>
        ${eckdaten ? `<h3 class="section-title bt-mt">Eckdaten</h3><dl class="bt-dl" id="eckdaten">${eckdaten}</dl>` : ''}
        <h3 class="section-title bt-mt" id="h-kunde-ort">Kunde und Ort</h3>
        <dl class="bt-dl" id="kundeOrt">${kontakt('Kunde', p.kunde, p.kundeAp)}${kontakt('Ort', p.ort, p.ortAp)}</dl>
      </section>
      <section class="bt-sec" aria-labelledby="h-material">
        <h3 class="section-title" id="h-material">Material</h3>
        ${p.belegtMaterial === false ? `<p class="bt-help" id="belegtHinweis">${p.status
    ? `Status „${esc(p.status.name)}“ belegt kein Material: Das Projekt zählt bei Überbuchungen nicht mit.`
    : 'Ohne Status belegt das Projekt kein Material: Es zählt bei Überbuchungen nicht mit.'}${p.test ? ' Für eine Prüfung den Status auf Bestätigt oder Option stellen.' : ''}</p>` : ''}
        ${material(p)}
      </section>`;
    // Verlauf zugeklappt am Ende; bleibt nach dem Neuladen offen, wenn er offen war.
    const warOffen = !!document.querySelector('#verlauf[open]');
    const v = p.verlauf || [];
    $('verlaufBox').innerHTML = v.length ? `<details class="bt-verlauf" id="verlauf"${warOffen ? ' open' : ''}>
        <summary><h3 class="section-title">Verlauf (${v.length})</h3></summary>
        <ul class="row-list bt-verlauf-liste">${v.map(e => `<li class="bt-verlauf-zeile"><span>${esc(e.text)}</span>
          <span class="bt-hint">${esc([e.wer || 'unbekannt', datum(e.wann)].filter(Boolean).join(', '))}</span></li>`).join('')}</ul>
      </details>` : '';
  }

  $('projektInhalt').addEventListener('click', (e) => {
    const b = e.target.closest('.bt-set-toggle');
    if (!b) return;
    const offen = b.getAttribute('aria-expanded') === 'true';
    b.setAttribute('aria-expanded', String(!offen));
    b.closest('.bt-pos-set').querySelector('.bt-set-kinder').classList.toggle('hidden', offen);
  });

  // ---- Testprojekt bearbeiten ----
  let projekt = null;
  let gruppeBearbeiten = null;
  let gruppeFuerMaterial = null;
  let artikelGewaehlt = null;
  // Nach dem Neuladen bleiben aufgeklappte Sets offen (gemerkt über die Nummer der Position).
  const offeneSets = () => [...document.querySelectorAll('.bt-set-toggle[aria-expanded="true"]')]
    .map(b => b.closest('.bt-pos-set').querySelector('[data-del-material]')).filter(Boolean).map(x => x.dataset.delMaterial);
  async function neuLaden() {
    const offen = offeneSets();
    await load();
    offen.forEach((mid) => {
      const knopf = document.querySelector(`[data-del-material="${mid}"]`);
      const t = knopf && knopf.closest('.bt-pos-set') && knopf.closest('.bt-pos-set').querySelector('.bt-set-toggle');
      if (t) { t.setAttribute('aria-expanded', 'true'); t.closest('.bt-pos-set').querySelector('.bt-set-kinder').classList.remove('hidden'); }
    });
  }
  const fehler = (r, text) => { $('projektMsg').textContent = errorText(r, text); };

  $('projektAktionen').addEventListener('click', async (e) => {
    if (e.target.closest('#editBtn')) window.ProjektForm.open(projekt, () => neuLaden());
    if (e.target.closest('#copyBtn')) {
      const r = await api('POST', `/api/betrieb/projekte/${projekt.id}/kopie`);
      if (!r.ok) { fehler(r, 'Nicht kopiert. Bitte erneut versuchen.'); return; }
      location.href = `/betrieb/projekt.html?id=${r.data.id}`;
    }
    if (e.target.closest('#deleteBtn')) {
      if (!confirm(`Testprojekt „${projekt.name}“ löschen?`)) return;
      const r = await api('DELETE', `/api/betrieb/projekte/${projekt.id}`);
      if (!r.ok) { fehler(r, 'Nicht gelöscht. Bitte erneut versuchen.'); return; }
      location.href = '/betrieb/projekte.html?filter=test';
    }
  });

  function gruppeDialog(g) {
    gruppeBearbeiten = g;
    $('gruppeTitel').textContent = g ? 'Gruppe umbenennen' : 'Gruppe hinzufügen';
    $('gName').value = g ? g.name : '';
    $('gruppeMsg').textContent = '';
    openDialog($('gruppeDialog'));
  }
  $('gruppeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = gruppeBearbeiten
      ? await api('PUT', `/api/betrieb/projekt-gruppen/${gruppeBearbeiten.id}`, { name: $('gName').value })
      : await api('POST', `/api/betrieb/projekte/${projekt.id}/gruppen`, { name: $('gName').value });
    if (!r.ok) { $('gruppeMsg').textContent = errorText(r, 'Nicht gespeichert. Bitte erneut versuchen.'); return; }
    closeDialog($('gruppeDialog'));
    await neuLaden();
  });

  function waehleArtikel(a) {
    artikelGewaehlt = a;
    $('artikelWahl').classList.toggle('hidden', !a);
    $('artikelSuche').classList.toggle('hidden', !!a);
    $('artikelWahl').querySelector('.bt-wahl-name').textContent = a ? a.name : '';
    $('artikelTreffer').innerHTML = '';
  }
  function materialDialog(gid) {
    gruppeFuerMaterial = gid;
    $('artikelSuche').value = '';
    $('mMenge').value = '1';
    $('materialMsg').textContent = '';
    waehleArtikel(null);
    openDialog($('materialDialog'));
  }
  let suchTimer = null;
  $('artikelSuche').addEventListener('input', () => {
    clearTimeout(suchTimer);
    suchTimer = setTimeout(async () => {
      const q = $('artikelSuche').value.trim();
      if (!q) { $('artikelTreffer').innerHTML = ''; return; }
      const r = await api('GET', `/api/betrieb/artikel?q=${encodeURIComponent(q)}`);
      const liste = r.ok ? r.data.artikel.filter(a => !a.verschwunden).slice(0, 12) : [];
      $('artikelTreffer').innerHTML = liste.length
        ? liste.map(a => `<button type="button" class="bt-treffer-row" data-wahl="${a.id}"><span>${esc(a.name)}</span><span class="bt-hint">${esc([a.istSet ? 'Set' : '', ART_TEXT[a.art]].filter(Boolean).join(', '))}</span></button>`).join('')
        : '<p class="bt-hint">Nichts gefunden.</p>';
    }, 200);
  });
  $('artikelTreffer').addEventListener('click', (e) => {
    const b = e.target.closest('[data-wahl]');
    if (b) { waehleArtikel({ id: Number(b.dataset.wahl), name: b.firstElementChild.textContent }); $('mMenge').focus(); }
  });
  $('artikelWeg').addEventListener('click', () => { waehleArtikel(null); $('artikelSuche').focus(); });
  $('materialForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!artikelGewaehlt) { $('materialMsg').textContent = 'Bitte einen Artikel wählen.'; return; }
    const r = await api('POST', `/api/betrieb/projekt-gruppen/${gruppeFuerMaterial}/material`, { artikelId: artikelGewaehlt.id, menge: $('mMenge').value.trim() });
    if (!r.ok) { $('materialMsg').textContent = errorText(r, 'Nicht hinzugefügt. Bitte erneut versuchen.'); return; }
    closeDialog($('materialDialog'));
    await neuLaden();
  });

  $('projektInhalt').addEventListener('click', async (e) => {
    if (e.target.closest('#addGruppeBtn')) return gruppeDialog(null);
    const ren = e.target.closest('[data-rename-gruppe]');
    if (ren) {
      const g = projekt.gruppen.find(x => x.id === Number(ren.dataset.renameGruppe));
      return gruppeDialog(g);
    }
    const delG = e.target.closest('[data-del-gruppe]');
    if (delG) {
      const g = projekt.gruppen.find(x => x.id === Number(delG.dataset.delGruppe));
      if (!confirm(`Gruppe „${g.name}“ mit allen Artikeln löschen?`)) return;
      const r = await api('DELETE', `/api/betrieb/projekt-gruppen/${g.id}`);
      if (!r.ok) fehler(r, 'Nicht gelöscht. Bitte erneut versuchen.');
      return neuLaden();
    }
    const add = e.target.closest('[data-add-material]');
    if (add) return materialDialog(Number(add.dataset.addMaterial));
    const del = e.target.closest('[data-del-material]');
    if (del) {
      const r = await api('DELETE', `/api/betrieb/projekt-material/${del.dataset.delMaterial}`);
      if (!r.ok) fehler(r, 'Nicht entfernt. Bitte erneut versuchen.');
      return neuLaden();
    }
    return undefined;
  });
  // Menge speichern beim Verlassen des Feldes
  $('projektInhalt').addEventListener('change', async (e) => {
    const f = e.target.closest('[data-menge]');
    if (!f) return;
    $('projektMsg').textContent = '';
    const r = await api('PUT', `/api/betrieb/projekt-material/${f.dataset.menge}`, { menge: f.value.trim() });
    if (!r.ok) fehler(r, 'Menge nicht gespeichert.');
    await neuLaden();
  });

  async function load() {
    if (!/^\d+$/.test(id || '')) { $('projektKopf').textContent = ''; $('projektMsg').textContent = 'Projekt nicht gefunden.'; return; }
    const r = await api('GET', `/api/betrieb/projekte/${id}`);
    if (!r.ok) { $('projektKopf').textContent = ''; $('projektMsg').textContent = errorText(r, 'Projekt nicht geladen.'); return; }
    $('projektMsg').textContent = '';
    render(r.data);
  }
  load();
})();

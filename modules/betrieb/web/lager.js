'use strict';
// Lager (Projekte (Test), Phase 1): Gruppen mit Art, Artikelliste mit Suche, Details, Testartikel.
(function () {
  const { $, esc, api, errorText, euro, parseEuro, ART_TEXT, tag, openDialog, closeDialog } = window.BT;
  const ART_WAHL = [['', 'geerbt'], ['verbrauch', 'Verbrauch'], ['leistung', 'Leistung']];
  let ordner = [];
  let steuer = [];
  let gruppe = null;
  let bearbeiten = null;

  // ---- Gruppen ----
  function tiefe(o) { let d = 0; let p = o.parentId; const byId = new Map(ordner.map(x => [x.id, x])); while (p && byId.has(p) && d < 10) { d += 1; p = byId.get(p).parentId; } return d; }
  function sortiert() {
    const kinder = new Map();
    for (const o of ordner) { const k = ordner.some(x => x.id === o.parentId) ? o.parentId : null; if (!kinder.has(k)) kinder.set(k, []); kinder.get(k).push(o); }
    const out = [];
    const walk = (k) => (kinder.get(k) || []).forEach((o) => { out.push(o); walk(o.id); });
    walk(null);
    return out;
  }
  function artSelect(id, value, label) {
    return `<select class="bt-art-select" data-ordner="${id}" aria-label="${esc(label)}">${ART_WAHL.map(([v, t]) =>
      `<option value="${v}"${(value || '') === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
  }
  function renderOrdner() {
    if (!ordner.length) { $('ordnerList').innerHTML = '<p class="bt-empty">Noch keine Gruppen. Erst unter „Import und Abgleich“ importieren.</p>'; return; }
    $('ordnerList').innerHTML = `<button type="button" class="bt-tree-row bt-tree-all${gruppe ? '' : ' is-active'}" data-gruppe="">Alle Gruppen</button>` +
      sortiert().map(o => `<div class="bt-tree-item" style="--d:${tiefe(o)}">
        <button type="button" class="bt-tree-row${gruppe === o.id ? ' is-active' : ''}" data-gruppe="${o.id}">${esc(o.name)} <span class="bt-count">${o.anzahl}</span></button>
        ${artSelect(o.id, o.regel, `Art für ${o.name}`)}
        <span class="bt-tree-art">${o.regel ? '' : esc(ART_TEXT[o.art])}</span>
      </div>`).join('');
  }
  async function loadOrdner() {
    const [o, s] = await Promise.all([api('GET', '/api/betrieb/lager/ordner'), api('GET', '/api/betrieb/lager/steuerklassen')]);
    if (!o.ok) { $('ordnerMsg').textContent = errorText(o, 'Gruppen nicht geladen.'); return; }
    ordner = o.data;
    steuer = s.ok ? s.data : [];
    renderOrdner();
  }
  $('ordnerList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-gruppe]');
    if (!b) return;
    gruppe = b.dataset.gruppe ? Number(b.dataset.gruppe) : null;
    renderOrdner();
    loadArtikel();
  });
  $('ordnerList').addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-ordner]');
    if (!sel) return;
    $('ordnerMsg').textContent = '';
    const r = await api('PUT', '/api/betrieb/art-regeln', { ziel: 'ordner', id: Number(sel.dataset.ordner), art: sel.value || null });
    if (!r.ok) $('ordnerMsg').textContent = errorText(r, 'Nicht gespeichert. Bitte erneut versuchen.');
    await Promise.all([loadOrdner(), loadArtikel(), loadPruefen()]);
  });

  // ---- Artikel ----
  function zeile(a) {
    const meta = [ART_TEXT[a.art], a.preisCent !== null ? euro(a.preisCent) + (a.einheit ? ` je ${a.einheit}` : '') : '', a.art === 'miete' && a.menge !== null ? `${a.menge} im Lager` : '']
      .filter(Boolean).join(', ');
    const tags = [a.istSet ? tag('Set') : '', a.test ? tag('Test') : '', a.archiviert ? tag('Archiv') : '', a.verschwunden ? tag('Nicht mehr in Rentman') : ''].join('');
    return `<button type="button" class="list-row bt-row" data-artikel="${a.id}">
      <span class="list-row-info"><span class="list-row-title">${esc(a.name)}</span><span class="list-row-sub">${esc(meta)}</span></span>${tags}</button>`;
  }
  let suchTimer = null;
  async function loadArtikel() {
    const p = new URLSearchParams();
    if ($('q').value.trim()) p.set('q', $('q').value.trim());
    const f = $('artFilter').value;
    if (f === 'test') p.set('filter', 'test'); else if (f) p.set('art', f);
    if ($('archiv').checked) p.set('archiv', '1');
    if (gruppe) p.set('ordner', String(gruppe));
    const r = await api('GET', `/api/betrieb/artikel?${p}`);
    if (!r.ok) { $('artikelMsg').textContent = errorText(r, 'Artikel nicht geladen.'); return; }
    $('artikelMsg').textContent = '';
    const g = ordner.find(o => o.id === gruppe);
    $('gruppeAktiv').textContent = g ? `Gruppe: ${g.name}` : '';
    $('lagerMeta').textContent = `${r.data.gesamt} Artikel${r.data.gesamt > r.data.artikel.length ? `, die ersten ${r.data.artikel.length} angezeigt` : ''}`;
    $('artikelList').innerHTML = r.data.artikel.length ? r.data.artikel.map(zeile).join('') : '<p class="bt-empty">Keine Artikel gefunden.</p>';
  }
  $('q').addEventListener('input', () => { clearTimeout(suchTimer); suchTimer = setTimeout(loadArtikel, 250); });
  $('artFilter').addEventListener('change', loadArtikel);
  $('archiv').addEventListener('change', loadArtikel);

  async function loadPruefen() {
    const r = await api('GET', '/api/betrieb/art-pruefen');
    if (!r.ok) { $('pruefenList').innerHTML = ''; return; }
    $('pruefenList').innerHTML = r.data.length
      ? `<p class="bt-meta">${r.data.length} Artikel</p>` + r.data.slice(0, 50).map(a => `<button type="button" class="list-row bt-row" data-artikel="${a.id}"><span class="list-row-info"><span class="list-row-title">${esc(a.name)}</span></span></button>`).join('')
      : '<p class="bt-empty">Nichts zu prüfen.</p>';
  }

  // ---- Details ----
  const feld = (label, value) => (value === null || value === undefined || value === '' ? '' : `<div class="bt-dl-row"><dt>${esc(label)}</dt><dd>${value}</dd></div>`);
  async function openArtikel(id) {
    const r = await api('GET', `/api/betrieb/artikel/${id}`);
    if (!r.ok) { $('artikelMsg').textContent = errorText(r, 'Artikel nicht geladen.'); return; }
    const a = r.data;
    $('detailTitle').textContent = a.name;
    $('detailMsg').textContent = '';
    const quelle = { miete: 'aus Rentman (Miete)', artikel: 'am Artikel eingestellt', ordner: 'von der Gruppe', grundregel: 'Grundregel', test: 'Testartikel' }[a.artQuelle];
    const artWahl = a.herkunft === 'rentman' && a.art !== 'miete'
      ? `<select id="artikelArt" aria-label="Art für diesen Artikel">${ART_WAHL.map(([v, t]) => `<option value="${v}"${a.artQuelle === 'artikel' && a.art === v ? ' selected' : ''}>${v ? t : 'wie die Gruppe'}</option>`).join('')}</select>` : '';
    $('detailBody').innerHTML = `<dl class="bt-dl">
      ${feld('Art', `${esc(ART_TEXT[a.art])} <span class="bt-hint">(${esc(quelle)})</span>${artWahl ? `<div class="bt-mt-s">${artWahl}</div>` : ''}`)}
      ${feld('Herkunft', a.herkunft === 'rentman' ? 'Rentman' : 'Test')}
      ${feld('Nummer', esc(a.code))}
      ${feld('Gruppe', esc(a.ordner))}
      ${feld('Preis netto', a.preisCent !== null ? esc(euro(a.preisCent) + (a.einheit ? ` je ${a.einheit}` : '')) : '')}
      ${feld('Steuer', esc(a.steuer))}
      ${feld('Gesamtmenge', a.art === 'miete' && a.menge !== null ? esc(a.menge) : '')}
      ${feld('Bemerkung für Kunden', esc(a.bemerkung))}
      ${a.verschwunden ? feld('Hinweis', 'Nicht mehr in Rentman') : ''}
    </dl>
    ${a.istSet ? `<h4 class="bt-sub">Inhalt</h4><div class="bt-rows">${a.inhalt.map(i => `<div class="bt-inhalt"><span>${esc(i.name)}</span><span class="bt-count">${esc(String(i.menge).replace('.', ','))}</span></div>`).join('') || '<p class="bt-empty">Leer.</p>'}</div>` : ''}`;
    $('detailActions').innerHTML = [
      a.rentmanUrl ? `<a class="btn btn-secondary" href="${esc(a.rentmanUrl)}" target="_blank" rel="noopener">In Rentman öffnen</a>` : '',
      a.test ? `<button type="button" class="btn btn-secondary" id="editBtn">Ändern</button><button type="button" class="btn btn-danger btn-sm" id="delBtn">Löschen</button>` : '',
      '<button type="button" class="btn btn-primary" data-close>Schließen</button>',
    ].join('');
    if ($('artikelArt')) $('artikelArt').addEventListener('change', async (e) => {
      const s = await api('PUT', '/api/betrieb/art-regeln', { ziel: 'artikel', id: a.id, art: e.target.value || null });
      if (!s.ok) { $('detailMsg').textContent = errorText(s, 'Nicht gespeichert. Bitte erneut versuchen.'); return; }
      await Promise.all([openArtikel(a.id), loadArtikel(), loadPruefen()]);
    });
    if ($('editBtn')) $('editBtn').addEventListener('click', () => { closeDialog($('detail')); openForm(a); });
    if ($('delBtn')) $('delBtn').addEventListener('click', async () => {
      if (!confirm(`Testartikel „${a.name}“ löschen?`)) return;
      const d = await api('DELETE', `/api/betrieb/artikel/${a.id}`);
      if (!d.ok) { $('detailMsg').textContent = errorText(d, 'Nicht gelöscht. Bitte erneut versuchen.'); return; }
      closeDialog($('detail'));
      await Promise.all([loadArtikel(), loadOrdner()]);
    });
    openDialog($('detail'));
  }
  document.addEventListener('click', (e) => {
    const row = e.target.closest('[data-artikel]');
    if (row) openArtikel(Number(row.dataset.artikel));
  });

  // ---- Testartikel ----
  function openForm(a) {
    bearbeiten = a || null;
    $('formTitle').textContent = a ? 'Testartikel ändern' : 'Testartikel anlegen';
    $('fOrdner').innerHTML = '<option value="">Keine</option>' + sortiert().map(o => `<option value="${o.id}">${'  '.repeat(tiefe(o))}${esc(o.name)}</option>`).join('');
    $('fSteuer').innerHTML = '<option value="">Keine</option>' + steuer.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
    $('fName').value = a ? a.name : '';
    $('fArt').value = a ? a.art : 'verbrauch';
    $('fPreis').value = a && a.preisCent !== null ? String(a.preisCent / 100).replace('.', ',') : '';
    $('fEinheit').value = a ? a.einheit || '' : '';
    $('fMenge').value = a && a.menge !== null ? String(a.menge) : '';
    $('fOrdner').value = a && a.ordnerId ? String(a.ordnerId) : (gruppe ? String(gruppe) : '');
    $('fSteuer').value = a && a.steuerklasseId ? String(a.steuerklasseId) : '';
    $('fBemerkung').value = a ? a.bemerkung || '' : '';
    $('formMsg').textContent = '';
    toggleMenge();
    openDialog($('form'));
  }
  const toggleMenge = () => $('fMengeGroup').classList.toggle('hidden', $('fArt').value !== 'miete');
  $('fArt').addEventListener('change', toggleMenge);
  $('neuBtn').addEventListener('click', () => openForm(null));
  $('formEl').addEventListener('submit', async (e) => {
    e.preventDefault();
    const preis = parseEuro($('fPreis').value);
    if (Number.isNaN(preis)) { $('formMsg').textContent = 'Bitte den Preis als Zahl angeben, zum Beispiel 12,50.'; return; }
    const mengeText = $('fMenge').value.trim();
    const body = {
      name: $('fName').value, art: $('fArt').value, preisCent: preis, einheit: $('fEinheit').value,
      menge: mengeText === '' ? null : (/^\d+$/.test(mengeText) ? Number(mengeText) : -1),
      ordnerId: $('fOrdner').value ? Number($('fOrdner').value) : null,
      steuerklasseId: $('fSteuer').value ? Number($('fSteuer').value) : null,
      bemerkung: $('fBemerkung').value,
    };
    const r = bearbeiten ? await api('PUT', `/api/betrieb/artikel/${bearbeiten.id}`, body) : await api('POST', '/api/betrieb/artikel', body);
    if (!r.ok) { $('formMsg').textContent = errorText(r, 'Nicht gespeichert. Bitte erneut versuchen.'); return; }
    closeDialog($('form'));
    await Promise.all([loadArtikel(), loadOrdner()]);
    openArtikel(bearbeiten ? bearbeiten.id : r.data.id);
  });

  loadOrdner().then(loadArtikel);
  loadPruefen();
})();

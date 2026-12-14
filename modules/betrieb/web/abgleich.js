'use strict';
// Import und Abgleich (Projekte (Test), Phase 1): Import starten, Abgleich der Anzahlen, Stichprobe, letzte Läufe,
// Testprotokoll. Statusschilder nur mit Symbol und Text, nie Farbe allein.
(function () {
  const { $, esc, api, errorText, datum } = window.BT;
  const LISTE = { steuerklassen: 'Steuerklassen', ordner: 'Ordner', artikel: 'Artikel', set_inhalt: 'Set-Inhalte', kontakte: 'Kunden und Orte', ansprechpartner: 'Ansprechpartner', status: 'Status', projektarten: 'Projektarten', projekte: 'Projekte' };
  const STAND = { '/taxclasses': 'Steuerklassen', '/folders': 'Ordner', '/equipment': 'Artikel', '/equipmentsetscontent': 'Set-Inhalte', '/stockmovements': 'Lagerbewegungen', '/contacts': 'Kontakte', '/contactpersons': 'Ansprechpartner', '/projects': 'Projekte', '/statuses': 'Status', '/projecttypes': 'Projektarten', '/crew': 'Projektleitung', '/subprojects': 'Unterprojekte' };
  const ICON = { open: '<path d="M12 5v9M12 19v.5"/>', done: '<path d="M5 12l5 5 9-10"/>' };
  const chip = (kind, text) => `<span class="st-chip st-${kind}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[kind]}</svg>${esc(text)}</span>`;
  const tag = iso => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
  // Fortschritt: Rentman-Pfad oder „projektmaterial:i/n“.
  const standText = (stand) => {
    const m = /^projektmaterial:(\d+)\/(\d+)$/.exec(stand || '');
    if (m) return `Projektmaterial ${m[1]} von ${m[2]}`;
    return STAND[stand] || 'Rentman lesen';
  };
  const zahlenText = (k, z) => (k === 'projekt_material'
    ? `Projektmaterial: ${z.gelesen} gelesen, ${z.uebersprungen} übersprungen`
    : `${LISTE[k] || k}: ${z.neu} neu, ${z.geaendert} geändert, ${z.verschwunden} verschwunden${z.geloescht ? `, ${z.geloescht} gelöscht` : ''}`);
  const nicht = n => Object.entries(n || {}).map(([g, z]) => `${z} ${g}`).join(', ');

  // ---- Import ----
  let poll = null;
  let wasRunning = false;
  async function loadImport() {
    const r = await api('GET', '/api/betrieb/import');
    if (!r.ok) { $('importMsg').textContent = errorText(r, 'Stand nicht geladen.'); return; }
    const { laeuft, stand, fehler, laeufe } = r.data;
    $('importBtn').disabled = laeuft;
    $('vollBtn').disabled = laeuft;
    $('importStand').textContent = laeuft ? `Läuft${stand ? `: ${standText(stand)}` : ''}` : '';
    $('importMsg').textContent = fehler || '';
    const letzter = laeufe.find(l => l.ergebnis !== 'laeuft');
    $('importMeta').textContent = letzter ? `Letzter Lauf ${datum(letzter.begonnenAm)}` : 'Noch kein Lauf';
    $('laeufe').innerHTML = laeufe.length ? laeufe.slice(0, 10).map((l) => {
      const ok = l.ergebnis === 'ok';
      const sub = ok && l.zahlen
        ? Object.entries(l.zahlen).map(([k, z]) => zahlenText(k, z)).join('; ')
        : (l.fehler || (l.ergebnis === 'laeuft' ? 'Läuft' : ''));
      return `<div class="list-row bt-row bt-lauf"><span class="list-row-info"><span class="list-row-title">${esc(datum(l.begonnenAm))}</span><span class="list-row-sub">${esc(sub)}</span></span>${
        l.ergebnis === 'laeuft' ? '' : chip(ok ? 'done' : 'open', ok ? 'Erfolgreich' : 'Fehler')}</div>`;
    }).join('') : '<p class="bt-empty">Noch kein Lauf.</p>';
    clearTimeout(poll);
    if (laeuft) { wasRunning = true; poll = setTimeout(loadImport, 1000); } else if (wasRunning) { wasRunning = false; loadAbgleich(); }
  }
  async function starten(body) {
    $('importBtn').disabled = true;
    $('vollBtn').disabled = true;
    const r = await api('POST', '/api/betrieb/import', body);
    if (!r.ok) { $('importMsg').textContent = errorText(r, 'Import nicht gestartet.'); $('importBtn').disabled = false; $('vollBtn').disabled = false; return; }
    wasRunning = true;
    loadImport();
  }
  $('importBtn').addEventListener('click', () => starten({}));
  $('vollBtn').addEventListener('click', () => starten({ voll: true }));

  // ---- Abgleich ----
  async function loadAbgleich() {
    const r = await api('GET', '/api/betrieb/abgleich');
    if (!r.ok) { $('abgleichList').innerHTML = `<p class="bt-msg bt-msg-error">${esc(errorText(r, 'Abgleich nicht geladen.'))}</p>`; return; }
    const { lauf, listen } = r.data;
    $('abgleichMeta').textContent = lauf ? `Stand des Laufs vom ${datum(lauf.beendetAm)}` : '';
    $('abgleichList').innerHTML = listen.length ? listen.map((l) => {
      const teile = [`Rentman ${l.rentman}`, `App ${l.app}`];
      if (nicht(l.nichtUebernommen)) teile.push(`nicht übernommen: ${nicht(l.nichtUebernommen)}`);
      if (!l.erklaert) teile.push(`Differenz ${l.differenz}`);
      return `<div class="list-row bt-row" data-liste="${esc(l.liste)}"><span class="list-row-info"><span class="list-row-title">${esc(LISTE[l.liste] || l.liste)}</span><span class="list-row-sub">${esc(teile.join(', '))}</span></span>${
        chip(l.erklaert ? 'done' : 'open', l.erklaert ? 'erklärt' : 'ungeklärt')}</div>`;
    }).join('') : '<p class="bt-empty">Noch kein erfolgreicher Lauf. Erst importieren.</p>';
  }

  // ---- Stichprobe ----
  $('stichBtn').addEventListener('click', async () => {
    $('stichBtn').disabled = true;
    $('stichMsg').textContent = '';
    $('stichList').innerHTML = '<p class="bt-meta">Wird geprüft</p>';
    const r = await api('POST', '/api/betrieb/abgleich/stichprobe', {});
    $('stichBtn').disabled = false;
    if (!r.ok) { $('stichList').innerHTML = ''; $('stichMsg').textContent = errorText(r, 'Stichprobe fehlgeschlagen.'); return; }
    $('stichList').innerHTML = r.data.map((l) => {
      const ok = !l.unterschiede.length;
      const kopf = `<div class="list-row bt-row"><span class="list-row-info"><span class="list-row-title">${esc(LISTE[l.liste] || l.liste)}</span><span class="list-row-sub">${l.geprueft} geprüft${ok ? ', ohne Unterschied' : `, ${l.unterschiede.length} Unterschiede`}</span></span>${chip(ok ? 'done' : 'open', ok ? 'gleich' : 'Unterschied')}</div>`;
      const liste = l.unterschiede.map(u => `<div class="bt-unterschied"><span class="list-row-title">${esc(u.name)}</span><span class="list-row-sub">${esc(u.feld)}: App ${esc(u.app === null ? 'leer' : u.app)}, Rentman ${esc(u.rentman === null ? 'leer' : u.rentman)}</span></div>`).join('');
      return kopf + liste;
    }).join('');
  });

  // ---- Testprotokoll ----
  async function loadProtokoll() {
    const r = await api('GET', '/api/betrieb/testprotokoll/1');
    if (!r.ok) { $('protokollMsg').textContent = errorText(r, 'Testprotokoll nicht geladen.'); return; }
    $('protokollList').innerHTML = r.data.punkte.map(p => `<label class="bt-check bt-punkt" data-punkt="${esc(p.key)}">
      <input type="checkbox" data-key="${esc(p.key)}"${p.erledigtAm ? ' checked' : ''}>
      <span class="bt-punkt-text">${esc(p.text)}</span><span class="bt-datum">${esc(tag(p.erledigtAm))}</span></label>`).join('')
      + (r.data.vollstaendig ? `<p class="bt-mt-s">${chip('done', 'Testprotokoll vollständig')}</p>` : '');
  }
  $('protokollList').addEventListener('change', async (e) => {
    const box = e.target.closest('input[data-key]');
    if (!box) return;
    $('protokollMsg').textContent = '';
    const r = await api('PUT', '/api/betrieb/testprotokoll/1', { key: box.dataset.key, erledigt: box.checked });
    if (!r.ok) { $('protokollMsg').textContent = errorText(r, 'Nicht gespeichert. Bitte erneut versuchen.'); box.checked = !box.checked; return; }
    loadProtokoll();
  });

  loadImport();
  loadAbgleich();
  loadProtokoll();
})();

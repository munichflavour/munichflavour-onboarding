'use strict';
// Projektliste (Projekte (Test), Phase 2a): Suche, Zeitraum, Status. Am Handy Zeilen, ab 1100 px wie eine Tabelle.
(function () {
  const { $, esc, api, errorText, tag, chip } = window.BT;
  const FILTER = ['kommend', 'vergangen', 'test', 'alle'];
  const start = new URLSearchParams(location.search).get('filter');
  let filter = FILTER.includes(start) ? start : 'kommend';

  const tagDatum = iso => (iso ? new Date(iso).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }) : 'ohne Datum');

  function zeile(p) {
    const tags = [p.test ? tag('Test') : ''].join('');
    const w = p.warnung || {};
    const warn = [w.ueberbucht ? chip('open', `${w.ueberbucht} überbucht`) : '', w.knapp ? chip('todo', `${w.knapp} knapp`) : ''].join('');
    return `<a class="list-row bt-row bt-projekt-row" href="/betrieb/projekt.html?id=${p.id}">
      <span class="bt-p-datum">${esc(tagDatum(p.datum))}</span>
      <span class="list-row-info"><span class="list-row-title">${esc(p.name)}</span><span class="list-row-sub">${esc([p.nummer ? `Nr. ${p.nummer}` : '', p.kunde].filter(Boolean).join(', '))}</span></span>
      <span class="bt-p-ort">${esc(p.ort || '')}</span>
      <span class="bt-p-status">${esc(p.status || '')}${tags}</span>
      <span class="bt-p-warn">${warn}</span>
    </a>`;
  }

  function zeigeFilter() {
    document.querySelectorAll('[data-filter]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.filter === filter)));
  }

  let suchTimer = null;
  async function load() {
    const p = new URLSearchParams({ filter });
    if ($('q').value.trim()) p.set('q', $('q').value.trim());
    if ($('statusFilter').value) p.set('status', $('statusFilter').value);
    const r = await api('GET', `/api/betrieb/projekte?${p}`);
    if (!r.ok) { $('projektMsg').textContent = errorText(r, 'Projekte nicht geladen.'); return; }
    $('projektMsg').textContent = '';
    const { gesamt, projekte } = r.data;
    $('projektMeta').textContent = `${gesamt} ${gesamt === 1 ? 'Projekt' : 'Projekte'}${gesamt > projekte.length ? `, die ersten ${projekte.length} angezeigt` : ''}`;
    $('projektList').innerHTML = projekte.length ? projekte.map(zeile).join('') : '<p class="bt-empty">Keine Projekte gefunden.</p>';
  }

  async function loadListen() {
    const r = await api('GET', '/api/betrieb/projekte/listen');
    if (!r.ok) return;
    $('statusFilter').insertAdjacentHTML('beforeend', r.data.status.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join(''));
  }

  document.querySelector('.bt-seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    filter = b.dataset.filter;
    const url = new URL(location.href);
    url.searchParams.set('filter', filter);
    history.replaceState(null, '', url);
    zeigeFilter();
    load();
  });
  $('q').addEventListener('input', () => { clearTimeout(suchTimer); suchTimer = setTimeout(load, 250); });
  $('statusFilter').addEventListener('change', load);

  $('newBtn').addEventListener('click', () => window.ProjektForm.open(null, (id) => { location.href = `/betrieb/projekt.html?id=${id}`; }));

  zeigeFilter();
  loadListen();
  load();
})();

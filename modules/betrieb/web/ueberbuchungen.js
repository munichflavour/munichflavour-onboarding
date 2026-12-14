'use strict';
// Überbuchungen (Projekte (Test), Phase 2a): Mietmaterial der nächsten 12 Monate, je Artikel der Zeitraum mit dem
// höchsten Stand, die Zahlen und die betroffenen Projekte. Nur echte Projekte.
(function () {
  const { $, esc, api, errorText, tag, chip, spanne } = window.BT;
  const HERKUNFT = { app: 'Anzahl aus der App', rentman: 'Anzahl aus Rentman' };

  function zeile(e) {
    const ueber = e.stufe === 'ueberbucht';
    const belegt = ueber ? e.fest : e.mitOptionen;
    const zahlen = `belegt ${belegt} von ${e.anzahl}${!ueber ? `, fest ${e.fest}` : ''}`;
    return `<div class="bt-ueber st-row-${ueber ? 'open' : 'todo'}">
      <div class="bt-ueber-kopf">${chip(ueber ? 'open' : 'todo', ueber ? 'überbucht' : 'knapp')}<span class="bt-ueber-name">${esc(e.name)}</span></div>
      <div><div>${esc(spanne(e.von, e.bis))}</div><div class="bt-ueber-zahlen">${esc(zahlen)}, ${esc(HERKUNFT[e.quelle] || '')}</div></div>
      <ul class="bt-ueber-projekte">${e.projekte.map(p => `<li><a href="/betrieb/projekt.html?id=${p.id}">${esc(p.name)}</a>
        <span class="bt-hint">${esc([p.nummer ? `Nr. ${p.nummer}` : '', `${String(p.menge).replace('.', ',')} Stück`].filter(Boolean).join(', '))}</span>${p.vorgemerkt ? ' ' + tag('Option') : ''}</li>`).join('')}</ul>
    </div>`;
  }

  async function load() {
    const r = await api('GET', '/api/betrieb/ueberbuchungen');
    if (!r.ok) { $('ueberMeta').textContent = ''; $('ueberMsg').textContent = errorText(r, 'Überbuchungen nicht geladen.'); return; }
    const ueber = r.data.filter(e => e.stufe === 'ueberbucht').length;
    const knapp = r.data.length - ueber;
    $('ueberMeta').textContent = r.data.length ? `${ueber} überbucht, ${knapp} knapp` : 'Nichts überbucht';
    $('ueberbuchungList').innerHTML = r.data.length ? r.data.map(zeile).join('') : '<p class="bt-empty">In den nächsten 12 Monaten ist kein Mietmaterial überbucht oder knapp.</p>';
  }
  load();
})();

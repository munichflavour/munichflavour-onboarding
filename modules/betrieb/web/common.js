'use strict';
// Gemeinsame Hilfen der Seiten unter „Projekte (Test)“ (nur für den Entwickler-Admin ausgeliefert).
window.BT = (function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // Antwort als { ok, status, data }. Ohne Sitzung oder ohne Entwickler-Stufe antwortet der Server mit einer 404 ohne
  // JSON: dann geht es zurück zum Portal (das zur Anmeldung führt). Eigene 404 (zum Beispiel gelöschter Artikel) kommen
  // mit JSON und bleiben auf der Seite.
  async function api(method, url, body) {
    let res;
    try {
      res = await fetch(url, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
        body: body ? JSON.stringify(body) : undefined });
    } catch { return { ok: false, status: 0, data: null }; }
    let data = null;
    try { data = await res.json(); } catch { /* keine JSON-Antwort */ }
    if (res.status === 404 && !data && method === 'GET') { location.href = '/'; return { ok: false, status: 404, data: null }; }
    return { ok: res.ok, status: res.status, data };
  }
  const errorText = (r, fallback) => (r.data && r.data.error) || (r.status === 0 ? 'Keine Verbindung. Bitte erneut versuchen.' : fallback);

  const euro = cent => (cent === null || cent === undefined ? '' : (cent / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }));
  // „12,50“ oder „12.5“ in Cent; leer ergibt null, Unsinn NaN.
  const parseEuro = (text) => {
    const s = String(text || '').trim().replace(/\s|€/g, '');
    if (!s) return null;
    const n = Number(s.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
    return Number.isFinite(n) ? Math.round(n * 100) : NaN;
  };
  const datum = iso => (iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '');
  const ART_TEXT = { miete: 'Mietmaterial', verbrauch: 'Verbrauch', leistung: 'Leistung' };
  const tag = text => `<span class="bt-tag">${esc(text)}</span>`;
  // Statusschild wie statusChip in public/js/shared.js (Symbol und Text, nie Farbe allein).
  const ST_ICONS = { open: '<path d="M12 5v9M12 19v.5"/>', todo: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', done: '<path d="M5 12l5 5 9-10"/>' };
  const chip = (kind, text) => `<span class="st-chip st-${kind}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ST_ICONS[kind]}</svg>${esc(text)}</span>`;
  // Zeitraum in Münchner Zeit, kurz („Mo., 01.06.2026, 14:00 bis 18:00“ oder über zwei Tage)
  const TZ = 'Europe/Berlin';
  const zeitpunkt = iso => new Date(iso).toLocaleString('de-DE', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const tagVon = iso => new Date(iso).toLocaleDateString('de-DE', { timeZone: TZ });
  const spanne = (von, bis) => `${zeitpunkt(von)} bis ${tagVon(von) === tagVon(bis) ? new Date(bis).toLocaleTimeString('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : zeitpunkt(bis)}`;

  // Einfacher Dialog mit Fokus auf dem ersten Feld. Escape schließt. Ein Klick daneben schließt nur Dialoge ohne Eingabefelder,
// damit ein halb ausgefülltes Formular nicht verloren geht.
  function openDialog(el) {
    el.classList.remove('hidden');
    const first = el.querySelector('input, select, textarea, button');
    if (first) first.focus();
  }
  function closeDialog(el) { el.classList.add('hidden'); }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('.modal-overlay:not(.hidden)').forEach(closeDialog);
  });
  document.addEventListener('click', (e) => {
    if (e.target.classList && e.target.classList.contains('modal-overlay') && !e.target.querySelector('input, select, textarea')) closeDialog(e.target);
    const closer = e.target.closest && e.target.closest('[data-close]');
    if (closer) closeDialog(closer.closest('.modal-overlay'));
  });

  return { $, esc, api, errorText, euro, parseEuro, datum, ART_TEXT, tag, chip, spanne, openDialog, closeDialog };
})();

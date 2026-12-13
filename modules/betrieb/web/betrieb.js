'use strict';
// Projekte (Test): Seite des Entwickler-Admins im Schattenbetrieb (Zugang, Testkonto, Probe-Nachricht, Bestandsaufnahme).
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const SAVE_FAILED = 'Nicht gespeichert. Bitte erneut versuchen.';
  const POLL_MS = 5000;

  // Antwort als { ok, status, data }. Ohne Sitzung oder ohne Entwickler-Stufe antwortet der Server mit 404:
  // dann geht es zurück zum Portal (das zur Anmeldung führt).
  async function api(method, url, body) {
    let res;
    try {
      res = await fetch(url, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
        body: body ? JSON.stringify(body) : undefined });
    } catch { return { ok: false, status: 0, data: null }; }
    let data = null;
    try { data = await res.json(); } catch { /* keine JSON-Antwort */ }
    if (res.status === 404 && method === 'GET') { location.href = '/'; return { ok: false, status: 404, data: null }; }
    return { ok: res.ok, status: res.status, data };
  }
  const errorText = (r, fallback) => (r.data && r.data.error) || (r.status === 0 ? 'Keine Verbindung. Bitte erneut versuchen.' : fallback);

  // ---- Modus ----
  async function loadStatus() {
    const r = await api('GET', '/api/betrieb/status');
    if (!r.ok) { $('modus').textContent = 'Stand nicht geladen'; return; }
    const live = r.data.modus === 'live';
    $('modusTitle').textContent = live ? 'Live' : 'Schattenbetrieb';
    $('modus').textContent = live ? 'Die App führt, Rentman ist abgelöst' : 'Rentman führt, die App liest nur mit';
  }

  // ---- Zugang und Testkonto ----
  const ROLE = u => (u.developer ? 'Entwickler' : u.role === 'admin' ? 'Admin' : 'Mitarbeiter');
  function toggle(u, kind, label, checked, disabled) {
    return `<label class="bt-toggle${disabled ? ' is-fixed' : ''}"><span>${esc(label)}</span>
      <span class="switch"><input type="checkbox" data-kind="${kind}" data-id="${u.id}" aria-label="${esc(label)}: ${esc(u.name)}"${checked ? ' checked' : ''}${disabled ? ' disabled' : ''}><span class="switch-slider"></span></span></label>`;
  }
  let users = [];
  // Unter dem Knopf steht immer, wer die Probe-Nachricht bekommt (alle Konten mit Zugang).
  function renderRecipients() {
    const names = users.filter(u => u.access).map(u => u.name);
    $('probeAn').textContent = names.length ? `Geht an: ${names.join(', ')}` : '';
  }
  function renderUsers() {
    renderRecipients();
    if (!users.length) { $('userList').innerHTML = '<p class="bt-empty">Noch keine Konten.</p>'; return; }
    $('userList').innerHTML = users.map(u => `
      <div class="bt-user" data-user-id="${u.id}">
        <div><div class="bt-user-name">${esc(u.name)}</div><div class="bt-user-role">${ROLE(u)}</div></div>
        <div class="bt-toggles">
          ${toggle(u, 'access', 'Neue Bereiche sehen', u.access, u.developer)}
          ${u.role === 'employee' ? toggle(u, 'test', 'Testkonto', u.test, false) : ''}
        </div>
      </div>`).join('');
  }
  async function loadUsers() {
    const r = await api('GET', '/api/betrieb/users');
    if (!r.ok) { $('userList').innerHTML = '<p class="bt-empty">Konten nicht geladen. Bitte die Seite neu laden.</p>'; return; }
    users = r.data;
    renderUsers();
  }
  $('userList').addEventListener('change', async (e) => {
    const input = e.target.closest('input[data-kind]');
    if (!input) return;
    const want = input.checked;
    const kind = input.dataset.kind;
    const user = users.find(u => String(u.id) === input.dataset.id);
    // Ein echtes Konto bekommt Zugang (und damit Nachrichten aus den neuen Bereichen) nur nach Rückfrage:
    // Ein verrutschter Tipp auf dem Handy soll niemanden vor dem Stichtag einweihen.
    if (kind === 'access' && want && user && !user.test
      && !confirm(`${user.name} ist kein Testkonto. Wirklich freischalten? Die Person sieht dann die neuen Bereiche und bekommt Nachrichten daraus.`)) {
      input.checked = false;
      return;
    }
    input.disabled = true;
    $('zugangMsg').textContent = '';
    const r = await api('PUT', `/api/betrieb/users/${input.dataset.id}`, { [kind]: want });
    input.disabled = false;
    if (!r.ok) {
      input.checked = !want;
      $('zugangMsg').textContent = r.status === 400 ? errorText(r, SAVE_FAILED) : SAVE_FAILED;
      return;
    }
    if (user) { user[kind] = want; renderRecipients(); }
  });

  // ---- Probe-Nachricht ----
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  $('probeBtn').addEventListener('click', async () => {
    const btn = $('probeBtn');
    btn.disabled = true;
    $('probeMsg').textContent = '';
    const r = await api('POST', '/api/betrieb/probe', {});
    btn.disabled = false;
    if (!r.ok) { $('probeMsg').textContent = errorText(r, 'Nicht gesendet. Bitte erneut versuchen.'); return; }
    const d = r.data;
    if (!d.gesendet) {
      $('probeMsg').textContent = 'Kein Gerät erreicht. Sind Mitteilungen auf dem Handy eingeschaltet und im Admin-Bereich nicht pausiert?';
      return;
    }
    $('probeMsg').textContent = `An ${plural(d.empfaenger, 'Konto', 'Konten')} geschickt, ${plural(d.gesendet, 'Gerät', 'Geräte')} erreicht.`
      + (d.fehler ? ` ${plural(d.fehler, 'Gerät', 'Geräte')} nicht erreichbar.` : '');
  });

  // ---- Bestandsaufnahme ----
  const NAMES = {
    '/contacts': 'Kontakte', '/contactpersons': 'Kontaktpersonen', '/equipment': 'Material', '/equipmentsetscontent': 'Inhalt der Sets',
    '/projects': 'Projekte', '/subprojects': 'Unterprojekte', '/statuses': 'Status', '/projecttypes': 'Projektarten',
    '/projectequipmentgroup': 'Materialgruppen im Projekt', '/projectequipment': 'Material im Projekt', '/projectfunctions': 'Funktionen im Projekt',
    '/projectcrew': 'Crew-Einteilung', '/crew': 'Crew', '/timeregistration': 'Zeiterfassung', '/crewavailability': 'Verfügbarkeit der Crew',
    '/quotes': 'Angebote', '/invoices': 'Rechnungen', '/invoicelines': 'Rechnungspositionen', '/taxclasses': 'Steuerklassen', '/folders': 'Ordner',
    '/stockmovements': 'Lagerbewegungen', '/serialnumbers': 'Seriennummern', '/vehicles': 'Fahrzeuge', '/projectvehicles': 'Fahrzeuge im Projekt',
  };
  const num = n => Number(n || 0).toLocaleString('de-DE');
  const when = iso => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' Uhr';
  };
  function hint(f) {
    const parts = [];
    if (f.values && f.values.length) {
      let t = 'Werte: ' + f.values.map(v => `${v.wert} (${num(v.anzahl)})`).join(', ');
      if (f.verschiedene > f.values.length) t += `, und ${num(f.verschiedene - f.values.length)} weitere`;
      parts.push(t);
    }
    if (f.patterns && f.patterns.length) parts.push('Muster: ' + f.patterns.map(p => `${p.muster} (${num(p.anzahl)})`).join(', '));
    if (f.range) parts.push(`${f.range[0]} bis ${f.range[1]}`);
    return parts.join('. ');
  }
  function fieldRow(f) {
    const h = hint(f);
    return `<tr class="${f.filled ? '' : 'bt-field-empty'}">
      <td><div class="bt-field-name">${esc(f.name)}</div>${h ? `<div class="bt-field-hint">${esc(h)}</div>` : ''}</td>
      <td><div class="bt-fill"><span class="bt-fill-bar" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, Number(f.pct) || 0))}%"></i></span><span class="bt-fill-pct">${esc(f.pct)} %</span></div></td>
      <td>${esc(f.kind)}</td></tr>`;
  }
  function endpointHtml(ep) {
    const name = NAMES[ep.path] || ep.path;
    const head = `<span class="bt-ep-name">${esc(name)}</span><span class="bt-ep-path">${esc(ep.path)}</span>`;
    if (ep.status !== 'ok') {
      const note = ep.status === 'fehler' ? `nicht gelesen (${ep.fehler || 'Fehler'})` : 'nicht verfügbar';
      return `<div class="bt-ep bt-ep-off${ep.status === 'fehler' ? ' bt-ep-error' : ''}" data-path="${esc(ep.path)}">${head}<span class="bt-ep-count">${esc(note)}</span></div>`;
    }
    // Meist gefüllte Felder zuerst: das ist die Frage dieses Berichts (was wird wirklich genutzt?).
    const fields = [...(ep.fields || [])].sort((a, b) => b.pct - a.pct || b.filled - a.filled);
    const used = fields.filter(f => f.filled > 0).length;
    return `<details class="bt-ep" data-path="${esc(ep.path)}">
      <summary>${head}<span class="bt-ep-count">${num(ep.count)} ${ep.count === 1 ? 'Eintrag' : 'Einträge'}</span>
        <span class="bt-ep-note">${used} von ${fields.length} Feldern genutzt${ep.abgeschnitten ? '. Es sind mehr vorhanden, gelesen wurden nur diese.' : ''}</span></summary>
      ${fields.length ? `<table class="bt-fields"><thead><tr><th scope="col">Feld</th><th scope="col" class="bt-col-fill">Gefüllt</th><th scope="col" class="bt-col-kind">Art</th></tr></thead>
        <tbody>${fields.map(fieldRow).join('')}</tbody></table>` : '<p class="bt-empty">Keine Einträge.</p>'}
    </details>`;
  }

  let reportText = '';
  let pollTimer = null;
  let shownAt = null;
  function renderBestand(d) {
    $('bestandStart').disabled = !!d.laeuft;
    $('bestandMsg').textContent = !d.laeuft && d.fehler ? d.fehler : '';
    reportText = d.text || '';
    $('bestandCopy').classList.toggle('hidden', !d.bericht);
    if (d.laeuft) $('bestandMeta').textContent = 'Läuft, das kann einige Minuten dauern.' + (d.stand ? ` Gerade: ${d.stand}` : '');
    else if (d.bericht) $('bestandMeta').textContent = `Stand ${when(d.bericht.at)}`;
    else $('bestandMeta').textContent = 'Noch keine Bestandsaufnahme gemacht.';
    // Nur neu zeichnen, wenn sich der Bericht geändert hat (aufgeklappte Listen bleiben sonst offen).
    const at = d.bericht ? d.bericht.at : null;
    if (at !== shownAt) {
      shownAt = at;
      $('bestandList').innerHTML = d.bericht ? d.bericht.endpoints.map(endpointHtml).join('') : '';
      $('bestandText').classList.add('hidden');
    }
    if (d.laeuft && !pollTimer) pollTimer = setInterval(loadBestand, POLL_MS);
    if (!d.laeuft && pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }
  async function loadBestand() {
    const r = await api('GET', '/api/betrieb/bestand');
    if (r.ok) renderBestand(r.data);
    else if (r.status !== 404) $('bestandMeta').textContent = 'Stand nicht geladen. Bitte die Seite neu laden.';
  }
  window.betriebPollNow = loadBestand;

  $('bestandStart').addEventListener('click', async () => {
    $('bestandStart').disabled = true;
    $('bestandMsg').textContent = '';
    const r = await api('POST', '/api/betrieb/bestand', {});
    if (!r.ok && r.status !== 409) {
      $('bestandStart').disabled = false;
      $('bestandMsg').textContent = errorText(r, 'Nicht gestartet. Bitte erneut versuchen.');
      return;
    }
    await loadBestand();
  });

  $('bestandCopy').addEventListener('click', async () => {
    const btn = $('bestandCopy');
    try {
      await navigator.clipboard.writeText(reportText);
      btn.textContent = 'Kopiert';
      setTimeout(() => { btn.textContent = 'Als Text kopieren'; }, 2000);
    } catch {
      // Ohne Zugriff auf die Zwischenablage: Text zum Markieren zeigen.
      const box = $('bestandText');
      box.value = reportText;
      box.classList.remove('hidden');
      box.focus();
      box.select();
    }
  });

  loadStatus();
  loadUsers();
  loadBestand();
})();

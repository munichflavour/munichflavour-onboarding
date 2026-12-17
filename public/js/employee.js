if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

// Startseite für Mitarbeiter. Oben der Gruß mit der Zahl, wie viel ansteht, dann „Zu erledigen“ (Pflicht-Ankündigungen,
// offene Abschlusslisten) und „Deine Events“ zum Aufklappen; danach Ankündigungen, Schnellzugriff, Codes, Neues,
// Suche und Ablage.

const NEW_LIST_LIMIT = 3;
const ANN_LIST_LIMIT = 2;

let allFolders = [], allDocuments = [], allAnnouncements = [];
let currentFolderId = null; // null = oberste Ebene
let searchTimeout = null;
let searchActive = false;
let newExpanded = false, announcementsExpanded = false;

// ===== ICONS (aus icons.js, gleiche Strichstärke wie im Admin-Bereich) =====
function icon(name, size) { return svgIcon(name, size, 'aria-hidden="true"'); }
function applyIcons(root) {
  (root || document).querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
}

// Programme, die der Admin einzelnen Mitarbeitern freigeben kann (Schlüssel wie im Server).
const PROGRAM_TILES = {
  karten: { icon: 'menu', title: 'Kartengenerator', sub: 'Speisen- und Getränkekarten', href: '/karten/' },
  catering: { icon: 'calc', title: 'Catering-Kalkulator', sub: 'Mengen und Einkaufslisten', href: '/catering/' },
};

async function init() {
  applyIcons();
  const me = await apiFetch('/api/me');
  if (signedOut) return;   // Weiterleitung zur Anmeldung läuft: nichts mehr laden (sonst legt der Speicher neu an)
  if (me && me.mustChangePassword) { location.replace('/neues-passwort.html'); return; }
  if (me) document.getElementById('headerSub').textContent = me.full_name;
  if (me) document.getElementById('pwUser').value = me.username || '';
  if (me) {
    const first = String(me.full_name || '').trim().split(/\s+/)[0];
    document.getElementById('helloLine').textContent = first ? `Servus, ${first}.` : 'Servus.';
  }
  document.getElementById('todayLine').textContent =
    new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  if (me && window.MFThemeMenu) MFThemeMenu.sync(me.theme);
  renderProgramTiles(me ? me.programs || [] : []);
  // Ordner aus der Adresse übernehmen (z. B. nach "Zurück" aus der Dokumentansicht).
  currentFolderId = folderFromHash();
  // Mit Ordner in der Adresse den Fotokopf gar nicht erst zeigen (sonst springt die Seite nach dem Laden).
  if (currentFolderId !== null) ['homeHead', 'homeView'].forEach(id => document.getElementById(id).classList.add('hidden'));
  await Promise.all([loadDocuments(), loadAnnouncements(), loadOvertime(), loadAccessCodes(), loadEvents(), loadPersonalTodo(), loadStunden(me), loadNews()]);
  initPush();
  initOfflineBanner();
}

// ===== ANSICHT: Startseite, Ordner oder Suche =====
function updateView() {
  const atHome = !currentFolderId && !searchActive;
  document.getElementById('homeView').classList.toggle('hidden', !atHome);
  document.getElementById('homeHead').classList.toggle('hidden', !atHome);
  layoutHome();
  document.getElementById('browserView').classList.toggle('hidden', searchActive);
  document.getElementById('searchView').classList.toggle('hidden', !searchActive);
  document.getElementById('docsTitle').classList.toggle('hidden', !!currentFolderId);
}
// Die linke Spalte („Zu erledigen“, „Deine Events“) steht nur auf der Startseite und nur, wenn sie etwas zeigt.
// Ist sie leer, nutzt die rechte Seite die ganze Breite (ab 1100 px Schnellzugriff links, Dokumente rechts).
function layoutHome() {
  const atHome = !currentFolderId && !searchActive;
  const top = document.getElementById('annTop');
  const filled = [...top.children].some(el => !el.classList.contains('hidden'));
  top.classList.toggle('hidden', !atHome || !filled);
}

// ===== WAS ANSTEHT: Zahl unter dem Gruß =====
// undefined = noch nicht geladen, null = Laden fehlgeschlagen, sonst Anzahl offener Punkte.
const todoCounts = { must: undefined, ea: undefined, personal: undefined, stunden: undefined };
function renderStatus() {
  const el = document.getElementById('homeStatus');
  const vals = Object.values(todoCounts);
  if (vals.includes(undefined)) return;   // erst alles geladen, sonst blitzt „Alles erledigt“ kurz auf
  const n = vals.reduce((a, v) => a + (v || 0), 0);
  const failed = vals.includes(null);
  el.textContent = n === 1 ? '1 Sache wartet auf dich' : n > 1 ? `${n} Dinge warten auf dich`
    : failed ? 'Nicht alles geladen' : 'Alles erledigt';
  const todo = document.getElementById('todoSection');
  todo.classList.toggle('hidden', !n);
  layoutHome();
}

// ===== EVENTS UND ABSCHLUSSLISTE (Einteilung aus Rentman) =====
const eaLink = id => `/eventabschluss.html?id=${encodeURIComponent(id)}`;
// Zeitraum in deutscher Zeit; über mehrere Tage mit Tag, sonst nur Uhrzeiten.
function eaSpan(start, end, withDays = true) {
  if (!start || !end) return '';
  const same = eaIsoDay(start) === eaIsoDay(end);
  return !withDays || same ? `${eaTime(start)} bis ${eaTime(end)}` : `${eaDay(start)} ${eaTime(start)} bis ${eaDay(end)} ${eaTime(end)}`;
}
// „Heute“ und „Morgen“ statt Datum, sonst „Sa 12.12.“
function eaWhen(iso) {
  const day = eaIsoDay(iso);
  const today = eaIsoDay(new Date().toISOString());
  const tomorrow = eaIsoDay(new Date(Date.now() + 86400000).toISOString());
  return day === today ? 'Heute' : day === tomorrow ? 'Morgen' : eaDay(iso);
}
// Abschluss-Hinweis eines Events: schon ausgefüllt, oder Link zum Ausfüllen (wenn nicht schon oben unter „Zu erledigen“).
function eaAction(e, openIds, btnClass = 'btn-secondary') {
  const done = e.report && e.report.status !== 'offen';
  return done ? `<span class="ea-week-done">Abschlussliste von ${escHtml(e.report.byName || 'jemandem')} ausgefüllt</span>`
    : e.fillable && !openIds.has(e.projectId) ? `<a class="btn ${btnClass} btn-sm" href="${eaLink(e.projectId)}">Abschlussliste ausfüllen</a>` : '';
}
const eaMaps = address => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
// Goldene Karte „Als Nächstes“: das nächste eigene Event groß mit Zeit, Ort, Team, Kunde, Getränken und Route.
function eaNextCard(e, openIds) {
  const loc = e.location || {};
  // Die eigene Person markiert der Server (self), unabhängig von der Schreibweise des Namens.
  const others = [...new Set((e.crew || []).filter(c => !c.self).map(c => c.name).filter(Boolean))];
  const mat = e.material === null || e.material === undefined ? 'Noch nicht bekannt'
    : e.material.length ? e.material.join(', ') : 'Keine Getränke gebucht';
  const action = eaAction(e, openIds, 'ea-next-btn');
  return `<article class="ea-next" aria-label="Als Nächstes: ${escHtml(e.name)}">
    <p class="ea-next-kicker">Als Nächstes</p>
    <p class="ea-next-when">${escHtml(eaWhen(e.myStart))}</p>
    <p class="ea-next-time">${escHtml(eaTime(e.myStart))}</p>
    <h3 class="ea-next-name">${escHtml(e.name)}</h3>
    <dl class="ea-next-facts">
      ${loc.name || loc.address ? `<dt>Ort</dt><dd>${loc.name ? escHtml(loc.name) : ''}${loc.name && loc.address ? '<br>' : ''}${loc.address ? escHtml(loc.address) : ''}</dd>` : ''}
      ${e.fn ? `<dt>Funktion</dt><dd>${escHtml(e.fn)}</dd>` : ''}
      ${e.remark ? `<dt>Hinweis</dt><dd>${escHtml(e.remark)}</dd>` : ''}
      <dt>Team</dt><dd>${others.length ? `Mit ${escHtml(others.join(', '))}` : 'Nur du'}</dd>
      ${e.customer ? `<dt>Kunde</dt><dd>${escHtml(e.customer)}</dd>` : ''}
      <dt>Getränke</dt><dd>${escHtml(mat)}</dd>
      <dt>Ende</dt><dd>${escHtml(eaTime(e.myEnd))} Uhr</dd>
    </dl>
    ${loc.address || action ? `<div class="ea-next-actions">${loc.address
      ? `<a class="btn ea-next-btn" href="${eaMaps(loc.address)}" target="_blank" rel="noopener">Route öffnen</a>` : ''}${action}</div>` : ''}
  </article>`;
}
function eaWeekItem(e, openIds, keepOpen) {
  const action = eaAction(e, openIds);
  const crew = (e.crew || []).length ? `<ul>${e.crew.map(c => `<li>${escHtml(c.name)} <span class="week-time">${escHtml(eaSpan(c.start, c.end, false))}</span></li>`).join('')}</ul>`
    : '<span class="week-unknown">Noch niemand eingeplant</span>';
  const mat = e.material === null || e.material === undefined ? '<span class="week-unknown">Noch nicht bekannt</span>'
    : e.material.length ? `<ul>${e.material.map(g => `<li>${escHtml(g)}</li>`).join('')}</ul>` : 'Keine Getränke gebucht';
  const loc = e.location;
  const pid = escHtml(String(e.projectId));
  return `<div class="ea-week-item"><details class="week-row" data-pid="${pid}"${keepOpen && keepOpen.has(String(e.projectId)) ? ' open' : ''}>
    <summary><span class="week-when">${escHtml(eaWhen(e.myStart))}<br>${escHtml(eaTime(e.myStart))}</span><span class="week-name">${escHtml(e.name)}</span></summary>
    <div class="week-detail"><dl>
      <dt>Deine Zeit</dt><dd>${escHtml(eaSpan(e.myStart, e.myEnd))}</dd>
      ${e.fn ? `<dt>Funktion</dt><dd>${escHtml(e.fn)}</dd>` : ''}
      ${e.remark ? `<dt>Hinweis</dt><dd>${escHtml(e.remark)}</dd>` : ''}
      <dt>Event</dt><dd>${escHtml(eaSpan(e.start, e.end))}</dd>
      ${e.customer ? `<dt>Kunde</dt><dd>${escHtml(e.customer)}</dd>` : ''}
      ${loc ? `<dt>Ort</dt><dd>${loc.name ? `<span class="week-place">${escHtml(loc.name)}</span>` : ''}${loc.address
        ? `<a class="week-addr" href="${eaMaps(loc.address)}" target="_blank" rel="noopener">${escHtml(loc.address)}</a>` : ''}</dd>` : ''}
      <dt>Team</dt><dd>${crew}</dd>
      <dt>Getränke</dt><dd>${mat}</dd>
    </dl></div></details>${action ? `<div class="ea-week-action">${action}</div>` : ''}</div>`;
}
async function loadEvents() {
  const data = await apiFetch('/api/eventabschluss/mine');
  // Ohne Rentman-Zuordnung bleiben beide Bereiche weg; offline zählt das als „nicht geladen“.
  const linked = !!(data && data.linked);
  const open = linked ? data.open : [];
  todoCounts.ea = data ? open.length : null;
  document.getElementById('eaOpenSection').classList.toggle('hidden', !open.length);
  document.getElementById('eaOpenList').innerHTML = open.map(e => `<div class="ea-open${e.overdue ? ' ea-open-urgent' : ''}">
    <div class="ea-open-info"><div class="ea-open-title">Abschlussliste: ${escHtml(e.name)}</div>
      <div class="ea-open-sub">${escHtml(eaDay(e.start) + (e.isOpen ? '' : `, geplantes Ende ${eaTime(e.end)}`))}</div>
      ${statusChip(e.overdue ? 'open' : 'todo', e.overdue ? 'überfällig' : 'offen')}</div>
    <a class="btn btn-accent btn-sm" href="${eaLink(e.projectId)}">Jetzt ausfüllen</a></div>`).join('');
  document.getElementById('eaWeekSection').classList.toggle('hidden', !linked);
  if (linked) {
    const openIds = new Set(open.map(e => e.projectId));
    // Das nächste noch nicht beendete Event als goldene Karte (nach einem Event über Mitternacht steht das vorbeie
    // noch in der Woche), alle anderen der Woche als Zeilen darunter.
    const next = data.week.find(e => Date.parse(e.myEnd) > Date.now());
    const rest = data.week.filter(e => e !== next);
    document.getElementById('eaNext').innerHTML = next ? eaNextCard(next, openIds) : '';
    // Aufgeklappte Zeilen bleiben nach dem Neuladen offen.
    const keepOpen = new Set([...document.querySelectorAll('#eaWeekList details.week-row[open]')].map(d => d.dataset.pid));
    document.getElementById('eaWeekList').innerHTML = data.week.length ? rest.map(e => eaWeekItem(e, openIds, keepOpen)).join('')
      : '<p class="ea-empty">In den nächsten zwei Wochen bist du für kein Event eingeplant.</p>';
  }
  renderStatus();
}

// ===== MEINE UNTERLAGEN: fehlende oder fällige Unterlagen unter „Zu erledigen“ (rot fehlt, gold bald) =====
async function loadPersonalTodo() {
  const data = await apiFetch('/api/me/unterlagen');
  const hints = data && Array.isArray(data.hints) ? data.hints : null;
  todoCounts.personal = hints ? hints.length : null;
  document.getElementById('personalTodo').innerHTML = (hints || []).map(h => `<div class="ea-open${h.level === 'open' ? ' ea-open-urgent' : ''}">
    <div class="ea-open-info"><div class="ea-open-title">${escHtml(h.text)}</div>
      ${statusChip(h.level, h.level === 'open' ? 'fehlt' : 'bald fällig')}</div>
    <a class="btn btn-accent btn-sm" href="/unterlagen.html">Hochladen</a></div>`).join('');
  renderStatus();
}

// ===== MEINE STUNDEN: Kachel und „N Stunden eintragen“ unter „Zu erledigen“ (gold, überfällig rot) =====
// Nur bei Freischaltung (me.stunden aus /api/me) wird abgerufen; sonst keine Kachel, kein Punkt und keine Anfrage.
async function loadStunden(me) {
  if (!me || !me.stunden) {
    todoCounts.stunden = me ? 0 : null;
    document.getElementById('stundenTile').classList.add('hidden');
    document.getElementById('stundenTodo').innerHTML = '';
    renderStatus();
    return;
  }
  let res = null;
  try { res = await fetch('/api/me/stunden', { headers: { Accept: 'application/json' } }); } catch { res = null; }
  // Antwort immer ganz lesen (auch die 404), sonst bleibt die Anfrage im Browser offen.
  const body = res ? await res.json().catch(() => null) : null;
  const data = res && res.ok ? body : null;
  const open = data && Array.isArray(data.open) ? data.open : [];
  todoCounts.stunden = data ? open.length : res && (res.status === 404 || res.status === 401) ? 0 : null;
  document.getElementById('stundenTile').classList.toggle('hidden', !data);
  layoutTiles();
  const overdue = open.some(o => o.overdue);
  document.getElementById('stundenTodo').innerHTML = open.length ? `<div class="ea-open${overdue ? ' ea-open-urgent' : ''}">
    <div class="ea-open-info"><div class="ea-open-title">${open.length} Stunden eintragen</div>
      ${statusChip(overdue ? 'open' : 'todo', overdue ? 'überfällig' : 'offen')}</div>
    <a class="btn btn-accent btn-sm" href="/stunden.html">Eintragen</a></div>` : '';
  renderStatus();
}

// ===== ÜBERSTUNDEN =====
function formatHours(hours) {
  const sign = hours > 0 ? '+' : '';
  return `${sign}${Number(hours).toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} Std.`;
}
function formatDate(str) { return new Date(str + 'Z').toLocaleDateString('de-DE'); }

async function loadOvertime() {
  const data = await apiFetch('/api/overtime');
  const tile = document.getElementById('overtimeTile');
  if (!data) { tile.classList.add('hidden'); layoutTiles(); return; }
  document.getElementById('overtimeValue').textContent = formatHours(data.hours);
  document.getElementById('overtimeDate').textContent = `Überstunden, Stand ${formatDate(data.updated_at)}`;
  const history = data.history || [];
  // Verlauf nur anbieten, wenn es mehr als den aktuellen Stand zu sehen gibt.
  const toggle = document.getElementById('overtimeToggle');
  if (history.length > 1) {
    // Neuester Eintrag zuerst; er ist der aktuelle Stand.
    document.getElementById('overtimeHistoryList').innerHTML = history.map((h, i) => `<div class="overtime-history-row${i === 0 ? ' current' : ''}">
      <span><span>${formatDate(h.created_at)}</span>${h.note ? `<span class="oh-note">: ${escHtml(h.note)}</span>` : ''}</span>
      <span class="oh-hours">${formatHours(h.hours)}</span>
    </div>`).join('');
    tile.dataset.history = '1';
    tile.setAttribute('aria-expanded', 'false');
    toggle.classList.remove('hidden');
  } else {
    tile.dataset.history = '';
    tile.style.cursor = 'default';
    tile.removeAttribute('aria-expanded');
    toggle.classList.add('hidden');
  }
  tile.classList.remove('hidden');
  layoutTiles();
}

// Vom Admin freigegebene Programme stehen in einem eigenen Bereich "Für dich freigeschaltet".
function renderProgramTiles(programs) {
  const tiles = document.getElementById('programTiles');
  const list = programs.filter(k => PROGRAM_TILES[k]);
  tiles.innerHTML = list.map(k => {
    const p = PROGRAM_TILES[k];
    return `<a class="tile program-tile" href="${p.href}">
      <span class="icon-badge">${icon(p.icon)}</span>
      <span><span class="tile-title">${escHtml(p.title)}</span><span class="tile-sub" style="display:block;">${escHtml(p.sub)}</span></span>
    </a>`;
  }).join('');
  document.getElementById('programsSection').classList.toggle('hidden', !list.length);
  layoutTiles();
}
// Bei ungerader Anzahl nimmt die letzte Kachel die ganze Breite, damit keine Lücke bleibt.
function layoutTiles() {
  ['quickTiles', 'programTiles'].forEach(id => {
    const visible = [...document.querySelectorAll(`#${id} .tile`)].filter(t => !t.classList.contains('hidden'));
    visible.forEach(t => t.classList.remove('wide'));
    if (visible.length % 2 === 1) visible[visible.length - 1].classList.add('wide');
    if (id === 'quickTiles') placeOvertimePanel(visible);
  });
}
// Der Verlauf steht direkt unter der Kachelreihe mit den Überstunden, egal wie viele Kacheln es gibt.
function placeOvertimePanel(visible) {
  const panel = document.getElementById('overtimePanel');
  const idx = visible.indexOf(document.getElementById('overtimeTile'));
  if (idx < 0) return;
  // Zwei Kacheln pro Reihe; nur die letzte kann breit sein. Steht die Überstunden-Kachel links,
  // endet ihre Reihe mit der Nachbarkachel rechts daneben.
  const right = visible[idx + 1];
  const rowEnd = idx % 2 === 0 && right && !right.classList.contains('wide') ? right : visible[idx];
  rowEnd.after(panel);
}
function toggleOvertime() {
  const tile = document.getElementById('overtimeTile');
  if (!tile.dataset.history) return;
  const panel = document.getElementById('overtimePanel');
  const open = panel.classList.toggle('hidden') === false;
  tile.setAttribute('aria-expanded', String(open));
  document.getElementById('overtimeToggle').textContent = open ? 'Verlauf ausblenden' : 'Verlauf anzeigen';
}

// ===== CODES (Türen, WLAN, Schlösser) =====
let accessCodes = [];
async function loadAccessCodes() {
  const data = await apiFetch('/api/access-codes');
  const section = document.getElementById('codesSection');
  if (!data || !data.length) { section.classList.add('hidden'); return; }
  accessCodes = data;
  document.getElementById('accessCodesList').innerHTML = data.map((c, i) => `
    <div class="code-row">
      <div class="code-row-info">
        <div class="code-row-label">${escHtml(c.label)}</div>
        ${c.note ? `<div class="code-row-note">${escHtml(c.note)}</div>` : ''}
        <div class="code-value" id="code-${i}" aria-live="polite">••••••</div>
      </div>
      <div class="code-actions">
        <button class="btn btn-secondary btn-sm" type="button" data-i="${i}" onclick="toggleCode(${i}, this)">Zeigen</button>
        <button class="btn btn-secondary btn-sm" type="button" onclick="copyCode(${i}, this)">Kopieren</button>
      </div>
    </div>`).join('');
  setCodesOpen(false);
  section.classList.remove('hidden');
}
// Codes sind eingeklappt; die Zeile zeigt nur Anzahl und Namen. Beim Einklappen werden gezeigte Codes wieder verdeckt.
function setCodesOpen(open) {
  const btn = document.getElementById('codesToggle');
  const n = accessCodes.length;
  btn.setAttribute('aria-expanded', String(open));
  btn.innerHTML = `<span class="icon-badge">${icon('key')}</span>
    <span class="list-row-info">
      <span class="list-row-title">${open ? 'Codes ausblenden' : (n === 1 ? '1 Code' : `${n} Codes`) + ' anzeigen'}</span>
      <span class="list-row-sub">${escHtml(accessCodes.map(c => c.label).join(', '))}</span>
    </span>
    <span class="list-row-chevron">${icon('chevron', 16)}</span>`;
  document.getElementById('accessCodesList').classList.toggle('hidden', !open);
  if (!open) document.querySelectorAll('#accessCodesList [data-shown="1"]').forEach((b) => toggleCode(Number(b.dataset.i), b));
}
function toggleCodes() {
  setCodesOpen(document.getElementById('codesToggle').getAttribute('aria-expanded') !== 'true');
}
function toggleCode(i, btn) {
  const el = document.getElementById(`code-${i}`);
  const shown = btn.dataset.shown === '1';
  el.textContent = shown ? '••••••' : accessCodes[i].code;
  btn.textContent = shown ? 'Zeigen' : 'Verbergen';
  btn.dataset.shown = shown ? '' : '1';
}
async function copyCode(i, btn) {
  try {
    await navigator.clipboard.writeText(accessCodes[i].code);
    btn.textContent = 'Kopiert';
    btn.classList.add('copied');
    setTimeout(() => { btn.textContent = 'Kopieren'; btn.classList.remove('copied'); }, 1800);
  } catch (e) {
    // Ohne Zwischenablage (z. B. altes iOS ohne HTTPS) den Code einfach anzeigen.
    const showBtn = btn.previousElementSibling;
    if (showBtn.dataset.shown !== '1') toggleCode(i, showBtn);
  }
}

// ===== DOKUMENTE =====
async function loadDocuments() {
  const data = await apiFetch('/api/documents');
  if (!data) {
    document.getElementById('fileList').innerHTML = emptyState('wifiOff', 'Offline: noch keine Dokumente auf diesem Gerät gespeichert.');
    updateView();
    return;
  }
  allFolders = data.folders;
  allDocuments = data.documents;
  if (currentFolderId && !allFolders.some(f => f.id === currentFolderId)) currentFolderId = null;
  renderNew();
  renderBrowser();
}

// Leere Ordner (auch solche, die nur leere Unterordner enthalten) bringen Mitarbeitern nichts.
function folderHasContent(id) {
  if (allDocuments.some(d => d.folder_id === id)) return true;
  return allFolders.some(f => f.parent_id === id && folderHasContent(f.id));
}
function folderHasNew(id) {
  if (allDocuments.some(d => d.folder_id === id && isNew(d.uploaded_at))) return true;
  return allFolders.some(f => f.parent_id === id && folderHasNew(f.id));
}
function countItems(id) {
  return allDocuments.filter(d => d.folder_id === id).length
    + allFolders.filter(f => f.parent_id === id && folderHasContent(f.id)).length;
}

// ===== NEU IN DEN LETZTEN 7 TAGEN =====
function renderNew() {
  const fresh = allDocuments.filter(d => isNew(d.uploaded_at));
  const section = document.getElementById('newSection');
  if (!fresh.length) { section.classList.add('hidden'); return; }
  const visible = newExpanded ? fresh : fresh.slice(0, NEW_LIST_LIMIT);
  document.getElementById('newList').innerHTML = visible.map(doc => fileItemHtml(doc, true)).join('');
  const more = document.getElementById('newMore');
  more.classList.toggle('hidden', fresh.length <= NEW_LIST_LIMIT);
  more.textContent = newExpanded ? 'Weniger' : `Alle ${fresh.length} anzeigen`;
  section.classList.remove('hidden');
}
function toggleNew() { newExpanded = !newExpanded; renderNew(); }

// ===== ABLAGE =====
function folderRowHtml(f, withPath) {
  const total = countItems(f.id);
  const sub = withPath ? folderPath(f.id) : (total === 1 ? '1 Eintrag' : `${total} Einträge`);
  const dot = folderHasNew(f.id) ? '<span class="list-row-dot" title="Neue Inhalte" aria-label="Neue Inhalte"></span>' : '';
  return `<a class="list-row" href="#ordner-${f.id}" onclick="event.preventDefault(); openFolder(${f.id})">
    <span class="icon-badge">${icon('folder')}</span>
    <span class="list-row-info">
      <span class="list-row-title">${escHtml(f.name)}</span>
      <span class="list-row-sub">${escHtml(sub)}</span>
    </span>
    ${dot}
    <span class="list-row-chevron">${icon('chevron', 16)}</span>
  </a>`;
}

function renderBrowser() {
  updateView();
  const breadcrumbRow = document.getElementById('breadcrumbRow');
  if (currentFolderId) {
    breadcrumbRow.classList.remove('hidden');
    document.getElementById('folderTitle').textContent = folderPath(currentFolderId);
  } else {
    breadcrumbRow.classList.add('hidden');
  }

  const subFolders = allFolders.filter(f => f.parent_id === currentFolderId && folderHasContent(f.id));
  document.getElementById('subFolders').innerHTML = subFolders.map(f => folderRowHtml(f)).join('');

  const files = allDocuments.filter(d => d.folder_id === currentFolderId);
  const fileList = document.getElementById('fileList');
  if (!files.length && !subFolders.length) {
    fileList.innerHTML = emptyState('inboxEmpty', currentFolderId ? 'Dieser Ordner ist leer.' : 'Noch keine Dokumente vorhanden.');
  } else {
    fileList.innerHTML = files.map(doc => fileItemHtml(doc)).join('');
  }
  fileList.style.marginTop = files.length && subFolders.length ? '8px' : '';
}

// Jeder geöffnete Ordner bekommt einen Eintrag im Verlauf (#ordner-ID). So geht die Zurück-Taste
// am Handy einen Ordner zurück, statt das Portal zu verlassen.
function folderFromHash() {
  const m = /^#ordner-(\d+)$/.exec(location.hash);
  return m ? Number(m[1]) : null;
}
function showFolder(id) {
  currentFolderId = id && allFolders.some(f => f.id === id) ? id : null;
  renderBrowser();
  window.scrollTo(0, 0);
}
function openFolder(id) {
  clearSearch();
  history.pushState({ folder: id }, '', `#ordner-${id}`);
  showFolder(id);
}
function navigateBack() {
  if (history.state && 'folder' in history.state) { history.back(); return; }
  const current = allFolders.find(f => f.id === currentFolderId);
  const parent = current?.parent_id || null;
  history.replaceState(parent ? { folder: parent } : null, '', parent ? `#ordner-${parent}` : location.pathname);
  showFolder(parent);
}
window.addEventListener('popstate', () => showFolder(folderFromHash()));

// "Rezepte › Cocktails": der Weg vom obersten Ordner bis hierher.
function folderPath(id) {
  const names = [];
  for (let f = allFolders.find(x => x.id === id); f; f = allFolders.find(x => x.id === f.parent_id)) names.unshift(f.name);
  return names.join(' › ');
}

// ===== SUCHE (Dateiname, Beschreibung, Ordnername) =====
function onSearch(val) {
  clearTimeout(searchTimeout);
  // Ohne Fokus hat nicht die Person getippt, sondern der Browser etwas eingetragen (z. B. den Benutzernamen): verwerfen.
  if (val && document.activeElement !== document.getElementById('searchInput')) { clearSearch(); return; }
  if (!val.trim()) { clearSearch(); return; }
  document.getElementById('searchClear').classList.remove('hidden');
  searchTimeout = setTimeout(() => doSearch(val.trim()), 250);
}

async function doSearch(q) {
  searchActive = true;
  updateView();
  document.getElementById('searchLabel').textContent = `Ergebnisse für „${q}“`;
  const resultsEl = document.getElementById('searchResults');
  resultsEl.innerHTML = '<div style="padding:20px;text-align:center;"><span class="spinner"></span></div>';
  const docs = await apiFetch(`/api/documents/search?q=${encodeURIComponent(q)}`);
  if (document.getElementById('searchInput').value.trim() !== q) return; // inzwischen weitergetippt
  if (!docs) {
    resultsEl.innerHTML = emptyState('wifiOff', 'Die Suche braucht eine Internetverbindung.');
    return;
  }
  const needle = q.toLowerCase();
  const folders = allFolders.filter(f => f.name.toLowerCase().includes(needle) && folderHasContent(f.id));
  if (!docs.length && !folders.length) {
    resultsEl.innerHTML = emptyState('search', 'Nichts gefunden. Versuch es mit einem kürzeren Wort.');
    return;
  }
  resultsEl.innerHTML = folders.map(f => folderRowHtml(f, true)).join('') + docs.map(doc => fileItemHtml(doc, true)).join('');
}

function clearSearch() {
  clearTimeout(searchTimeout);
  searchActive = false;
  document.getElementById('searchInput').value = '';
  document.getElementById('searchClear').classList.add('hidden');
  updateView();
}

// ===== DATEI-ZEILE =====
function fileIconName(name) {
  const ext = name.split('.').pop().toLowerCase();
  if (['pdf', 'doc', 'docx', 'txt', 'rtf', 'odt', 'ppt', 'pptx'].includes(ext)) return 'fileText';
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'table';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'heic'].includes(ext)) return 'image';
  if (['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'm4a'].includes(ext)) return 'audio';
  if (['zip', 'rar', '7z'].includes(ext)) return 'archive';
  return 'file';
}
// Dateiendung ausblenden: "Moscow Mule" liest sich besser als "Moscow Mule.pdf".
function displayName(name) {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(0, i) : name;
}

function fileItemHtml(doc, withPath = false) {
  const where = withPath ? (doc.folder_id ? folderPath(doc.folder_id) : 'Oberste Ebene') : '';
  const badge = isNew(doc.uploaded_at) ? '<span class="row-new">Neu</span>' : '';
  return `<a href="/view.html?id=${doc.id}&name=${encodeURIComponent(doc.original_name)}" class="list-row" title="${escHtml(doc.original_name)}">
    <span class="icon-badge">${icon(fileIconName(doc.original_name))}</span>
    <span class="list-row-info">
      <span class="list-row-title${badge ? ' has-new' : ''}"><span class="row-name">${escHtml(displayName(doc.original_name))}</span>${badge}</span>
      ${doc.description ? `<span class="row-desc">${escHtml(doc.description)}</span>` : ''}
      <span class="list-row-sub">${where ? escHtml(where) + ', ' : ''}${formatDate(doc.uploaded_at)}</span>
    </span>
    <span class="list-row-chevron">${icon('chevron', 16)}</span>
  </a>`;
}

function emptyState(iconName, text) {
  return `<div class="empty-state"><span class="ico">${icon(iconName, 32)}</span><p>${escHtml(text)}</p></div>`;
}

// ===== ANKÜNDIGUNGEN =====
async function loadAnnouncements() {
  let res;
  // Scheitert das Laden, steht ein Hinweis da, damit Pflicht-Ankündigungen nicht still fehlen.
  const failed = show => {
    document.getElementById('annError').classList.toggle('hidden', !show);
    if (show) { todoCounts.must = null; renderStatus(); }
  };
  try { res = await fetch('/api/announcements'); } catch (err) { failed(true); return; }
  if (res.status === 401) { window.location.href = '/login.html'; return; }
  if (!res.ok) { failed(true); return; }
  failed(false);
  const data = await res.json();
  allAnnouncements = data;
  // Ohne Verbindung liefert die App den letzten Stand aus dem Zwischenspeicher. Das sagen wir
  // dazu, damit eine inzwischen gelöschte Ankündigung nicht wie aktuell aussieht.
  document.getElementById('annStale').classList.toggle('hidden', res.headers.get('X-MF-Cached') !== '1' || !data.length);
  renderAnnouncements();
}

function renderAnnouncements() {
  // Offene Pflicht-Ankündigungen stehen ganz oben, bis sie bestätigt sind.
  const open = allAnnouncements.filter(a => a.requires_confirmation && !a.confirmed);
  const rest = allAnnouncements.filter(a => !(a.requires_confirmation && !a.confirmed));

  document.getElementById('mustSection').classList.toggle('hidden', !open.length);
  todoCounts.must = open.length;
  document.getElementById('mustList').innerHTML = open.map(a => `<div class="must-card">
    <div class="must-kicker">Bitte lesen und bestätigen, ${formatDate(a.created_at)}</div>
    <div class="must-title">${escHtml(a.title)}</div>
    ${a.body ? `<div class="must-body">${escHtml(a.body)}</div>` : ''}
    ${attachmentLinks(a.attachments)}
    <button class="btn btn-primary btn-full" type="button" onclick="confirmAnnouncement(${a.id}, this)">Gelesen und verstanden</button>
  </div>`).join('');

  const section = document.getElementById('announcementsSection');
  section.classList.toggle('hidden', !rest.length);
  const visible = announcementsExpanded ? rest : rest.slice(0, ANN_LIST_LIMIT);
  document.getElementById('announcementsList').innerHTML = visible.map(a => `<div class="ann">
    <div class="ann-title">${escHtml(a.title)}</div>
    ${a.body ? `<div class="ann-body">${escHtml(a.body)}</div>` : ''}
    ${attachmentLinks(a.attachments)}
    <div class="ann-date">${formatDate(a.created_at)}${a.requires_confirmation ? ', von dir bestätigt' : ''}</div>
  </div>`).join('');
  const more = document.getElementById('announcementsMore');
  more.classList.toggle('hidden', rest.length <= ANN_LIST_LIMIT);
  more.textContent = announcementsExpanded ? 'Weniger' : `Alle ${rest.length} anzeigen`;
  renderStatus();
}
function toggleAnnouncements() { announcementsExpanded = !announcementsExpanded; renderAnnouncements(); }

async function confirmAnnouncement(id, btn) {
  btn.disabled = true;
  const r = await apiFetch(`/api/announcements/${id}/confirm`, { method: 'POST' });
  if (!r?.ok) {
    btn.disabled = false;
    alert('Bestätigen hat nicht geklappt. Bitte prüfe deine Internetverbindung und versuch es noch einmal.');
    return;
  }
  const a = allAnnouncements.find(x => x.id === id);
  if (a) a.confirmed = true;
  renderAnnouncements();
}

// ===== OFFLINE-HINWEIS =====
function initOfflineBanner() {
  const banner = document.getElementById('offlineBanner');
  const update = () => banner.classList.toggle('hidden', navigator.onLine);
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
}

// ===== BENACHRICHTIGUNGEN =====
// Glocke in der Kopfzeile mit einem Schalter für dieses Gerät, dazu ein Hinweis auf der Startseite,
// der bleibt, bis Benachrichtigungen an sind (nicht ausblendbar). Erzwingen lässt sich Push nicht:
// Ist es blockiert oder geht es in diesem Browser nicht, sagt der Hinweis, was zu tun ist.
const PUSH_HINT_TEXT = {
  off: 'Benachrichtigungen sind aus. Schalte sie ein, damit du Events, Abschlusslisten und Ankündigungen sofort mitbekommst.',
  denied: 'Benachrichtigungen sind blockiert. Erlaube sie in den Einstellungen deines Handys für Munich Flavour (bzw. für deinen Browser) und lade die Seite danach neu.',
  ios: 'Auf dem iPhone kommen Benachrichtigungen nur, wenn Munich Flavour auf dem Home-Bildschirm liegt: in Safari auf Teilen tippen, dann „Zum Home-Bildschirm“, und die App von dort öffnen (Anleitung Punkt 02).',
  iosOld: 'Dein iPhone kann noch keine Benachrichtigungen. Aktualisiere iOS in den Einstellungen unter Allgemein › Softwareupdate und öffne Munich Flavour danach neu.',
  unsupported: 'Dieser Browser kann keine Benachrichtigungen empfangen. Öffne Munich Flavour am Handy in Chrome oder Safari, damit du Neues sofort mitbekommst.',
};
const isIosDevice = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// Gehört das Browser-Abo zum aktuellen Schlüssel des Servers? Nach neuen Schlüsseln kämen sonst keine Mitteilungen an.
function sameServerKey(sub, key) {
  const old = sub.options && sub.options.applicationServerKey;
  if (!old) return false;
  const a = new Uint8Array(old), b = urlBase64ToUint8Array(key);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

async function currentSubscription() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? sub : null;
}

function renderPushState(on) {
  const btn = document.getElementById('pushMenuBtn');
  btn.innerHTML = icon(on ? 'bell' : 'bellOff', 20);
  btn.classList.toggle('off', !on);
  btn.title = on ? 'Benachrichtigungen sind an' : 'Benachrichtigungen sind aus';
  document.getElementById('pushInput').checked = on;
  const status = document.getElementById('pushStatus');
  if (Notification.permission === 'denied') {
    status.textContent = 'Im Browser blockiert. Erlaube Benachrichtigungen in den Einstellungen deines Geräts.';
  } else {
    status.textContent = on ? 'An: du bekommst neue Dokumente, Ankündigungen und Überstunden sofort.' : 'Aus: du siehst Neues erst, wenn du das Portal öffnest.';
  }
  updatePushHint(on);
}

async function initPush() {
  if (!pushSupported()) { // z. B. iOS ohne "Zum Home-Bildschirm": keine Glocke, nur der Hinweis, wie es geht
    showPushHint(isIosDevice() ? (isStandalone() ? 'iosOld' : 'ios') : 'unsupported');
    return;
  }
  document.getElementById('pushMenu').classList.remove('hidden');
  try {
    const sub = await currentSubscription();
    // Abo beim Server auffrischen (falls es dort nach einem Gerätewechsel fehlt).
    const saved = sub && await fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
    renderPushState(!!(saved && saved.ok));
  } catch (e) {
    document.getElementById('pushMenu').classList.add('hidden');
    showPushHint('off'); // Hinweis bleibt, auch wenn der Abgleich gerade scheitert
  }
  document.addEventListener('click', e => {
    if (!document.getElementById('pushMenu').contains(e.target)) closePushPanel();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePushPanel(); });
}

function togglePushPanel() {
  const panel = document.getElementById('pushPanel');
  const open = panel.classList.toggle('hidden') === false;
  document.getElementById('pushMenuBtn').setAttribute('aria-expanded', String(open));
}
function closePushPanel() {
  document.getElementById('pushPanel').classList.add('hidden');
  document.getElementById('pushMenuBtn').setAttribute('aria-expanded', 'false');
}

async function toggleOwnPush(wantOn) {
  try {
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    if (!wantOn) {
      if (existing) {
        await fetch('/api/push/subscribe', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: existing.endpoint }) });
        await existing.unsubscribe();
      }
      renderPushState(false);
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { renderPushState(false); return; }
    const { key } = await fetch('/api/push/vapid-public-key').then(r => r.json());
    let sub = existing;
    if (sub && !sameServerKey(sub, key)) {
      await fetch('/api/push/subscribe', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
      await sub.unsubscribe();
      sub = null;
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
    const saved = await fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
    if (!saved.ok) throw new Error('nicht gespeichert');
    renderPushState(true);
  } catch (err) {
    renderPushState(false);
    alert('Benachrichtigungen konnten nicht eingeschaltet werden. Bitte versuch es später noch einmal.');
  }
}

function showPushHint(state) {
  const hint = document.getElementById('pushHint');
  if (!hint) return;
  hint.classList.toggle('hidden', state === 'on');
  if (state === 'on') return;
  document.getElementById('pushHintText').textContent = PUSH_HINT_TEXT[state];
  document.getElementById('pushHintBtn').classList.toggle('hidden', state !== 'off');
}
function updatePushHint(on) {
  showPushHint(on ? 'on' : Notification.permission === 'denied' ? 'denied' : 'off');
}
async function enablePushFromHint() { await toggleOwnPush(true); }

// Abmelden beendet auch die Mitteilungen auf diesem Gerät (Abo beim Server löschen und im Browser kündigen).
async function endPushOnThisDevice() {
  try {
    if (!('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg && reg.pushManager && await reg.pushManager.getSubscription();
    if (!sub) return;
    await fetch('/api/push/subscribe', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  } catch (e) { /* Abmelden darf daran nicht scheitern */ }
}
async function clearOfflineDocs() {
  if ('caches' in window) await caches.delete('mf-portal-runtime-v1').catch(() => {});
}

let signedOut = false;
async function apiFetch(url, opts) {
  try {
    const res = await fetch(url, opts);
    // Abgemeldet (Sitzung abgelaufen, Konto gelöscht): offline gespeicherte Dokumente wie beim Abmelden löschen
    if (res.status === 401) { signedOut = true; await clearOfflineDocs(); window.location.href = '/login.html'; return null; }
    if (!opts) return await res.json();
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : {};
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return null; // offline / Netzwerkfehler: Aufrufer zeigt ggf. zwischengespeicherte Inhalte
  }
}

init();

// ===== EIGENES PASSWORT (über das Menü oben rechts) =====
function openPasswordModal() {
  ['pwCurrent', 'pwNew', 'pwRepeat'].forEach(id => { document.getElementById(id).value = ''; });
  document.getElementById('pwError').classList.add('hidden');
  document.getElementById('passwordModal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  document.getElementById('pwCurrent').focus();
}
// ===== NEU IN DER APP =====
// Ungesehene Hinweise (höchstens 3, neueste zuerst) als Karte oben; × merkt die größte gezeigte id im Konto.
// Kein offener Punkt: zählt nicht bei „N Dinge warten auf dich“. Fehler beim Laden: einfach keine Karte.
const NEWS_MAX = 3;
let newsAll = [];
let newsShownUpTo = 0;
const newsItem = (e, withDate) => `<div class="news-item">
    ${withDate ? `<div class="news-item-date">${escHtml(e.date.split('-').reverse().join('.'))}</div>` : ''}
    <div class="news-item-title">${escHtml(e.title)}</div>
    <div class="news-item-text">${escHtml(e.text)}</div>
    ${e.link ? `<a class="btn btn-secondary btn-sm" href="${escHtml(e.link)}">Ansehen</a>` : ''}
  </div>`;
async function loadNews() {
  const data = await apiFetch('/api/me/neuigkeiten');
  newsAll = data && Array.isArray(data.all) ? data.all : [];
  renderNews(data && Array.isArray(data.unseen) ? data.unseen : []);
}
function renderNews(unseen) {
  const shown = unseen.slice(0, NEWS_MAX);
  newsShownUpTo = shown.reduce((m, e) => Math.max(m, e.id), 0);
  document.getElementById('newsList').innerHTML = shown.map(e => newsItem(e, false)).join('');
  document.getElementById('newsCard').classList.toggle('hidden', !shown.length);
  layoutHome();
}
async function dismissNews() {
  const upTo = newsShownUpTo;
  renderNews([]);
  // keepalive: kommt auch an, wenn die Seite gleich danach neu lädt oder geschlossen wird.
  if (upTo) await apiFetch('/api/me/neuigkeiten/gesehen', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ upTo }) });
}
async function openNewsModal() {
  if (!newsAll.length) await loadNews();
  document.getElementById('newsAllList').innerHTML = newsAll.length ? newsAll.map(e => newsItem(e, true)).join('')
    : '<p class="news-item-text">Gerade nicht geladen. Bitte später noch einmal versuchen.</p>';
  document.getElementById('newsModal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  document.getElementById('newsClose').focus();
}
function closeNewsModal() {
  if (document.getElementById('newsModal').classList.contains('hidden')) return;
  document.getElementById('newsModal').classList.add('hidden');
  document.body.style.overflow = '';
  document.getElementById('newsAllBtn').focus();
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !document.getElementById('newsModal').classList.contains('hidden')) closeNewsModal();
});

function closePasswordModal() {
  document.getElementById('passwordModal').classList.add('hidden');
  document.body.style.overflow = '';
}
async function saveOwnPassword() {
  const errEl = document.getElementById('pwError');
  errEl.classList.add('hidden');
  const showErr = msg => { errEl.textContent = msg; errEl.classList.remove('hidden'); };
  const current = document.getElementById('pwCurrent').value;
  const password = document.getElementById('pwNew').value;
  if (password !== document.getElementById('pwRepeat').value) return showErr('Die beiden neuen Passwörter sind nicht gleich.');
  const res = await fetch('/api/me/password', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ current, password }) }).catch(() => null);
  if (!res) return showErr('Keine Verbindung. Bitte erneut versuchen.');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return showErr(data.error || 'Fehler beim Speichern');
  closePasswordModal();
  alert('Passwort geändert.');
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !document.getElementById('passwordModal').classList.contains('hidden')) closePasswordModal();
});

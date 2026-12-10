if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

// Startseite für Mitarbeiter. Reihenfolge nach Nutzen: Suche, was bestätigt werden muss,
// Schnellzugriff (Beleg, Überstunden, Codes), was neu ist, Ankündigungen, Ablage.

const NEW_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000; // 7 Tage
const NEW_LIST_LIMIT = 3;
const ANN_LIST_LIMIT = 2;

let allFolders = [], allDocuments = [], allAnnouncements = [];
let currentFolderId = null; // null = oberste Ebene
let searchTimeout = null;
let searchActive = false;
let newExpanded = false, announcementsExpanded = false;

// ===== ICONS (gleiche Strichstärke wie im Admin-Bereich) =====
const ICON_PATHS = {
  clip: '<path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.8 12.2L20 3"/><path d="M16.5 6.5l3 3"/><path d="M14 9l2 2"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/>',
  file: '<path d="M6 2h8l5 5v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z"/><path d="M14 2v5h5"/>',
  fileText: '<path d="M6 2h8l5 5v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z"/><path d="M14 2v5h5"/><path d="M9 13h6M9 17h6"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-9 9"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>',
  audio: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9"/><path d="M10 13h4"/>',
  scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M8 9h8M8 12h8M8 15h5"/>',
  upload: '<path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  bell: '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  bellOff: '<path d="M13.7 21a2 2 0 0 1-3.4 0"/><path d="M18 8a6 6 0 0 0-9.3-5"/><path d="M6.3 6.3A6 6 0 0 0 6 8c0 7-3 9-3 9h14"/><path d="M3 3l18 18"/>',
  menu: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8"/><path d="M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>',
  inbox: '<path d="M3 13l3-8h12l3 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z"/><path d="M3 13h5l1 3h6l1-3h5"/>',
  wifiOff: '<path d="M3 3l18 18"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M5 12.5a10 10 0 0 1 5-2.7M19 12.5a10 10 0 0 0-2.3-1.6"/><circle cx="12" cy="20" r="1"/>',
};
function icon(name, size) {
  size = size || 18;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ''}</svg>`;
}
function applyIcons(root) {
  (root || document).querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
}

// Programme, die der Admin einzelnen Mitarbeitern freigeben kann (Schlüssel wie im Server).
const PROGRAM_TILES = {
  karten: { icon: 'menu', title: 'Kartengenerator', sub: 'Speisen- und Getränkekarten', href: '/karten/' },
  catering: { icon: 'calc', title: 'Catering-Kalkulator', sub: 'Mengen und Einkaufslisten', href: '/catering/', locked: true },
};

async function init() {
  applyIcons();
  const me = await apiFetch('/api/me');
  if (me && me.mustChangePassword) { location.replace('/neues-passwort.html'); return; }
  if (me) document.getElementById('headerSub').textContent = me.full_name;
  if (me && window.MFThemeMenu) MFThemeMenu.sync(me.theme);
  renderProgramTiles(me ? me.programs || [] : []);
  // Ordner aus der Adresse übernehmen (z. B. nach "Zurück" aus der Dokumentansicht).
  currentFolderId = folderFromHash();
  await Promise.all([loadDocuments(), loadAnnouncements(), loadOvertime(), loadAccessCodes()]);
  initPush();
  initOfflineBanner();
}

// ===== ANSICHT: Startseite, Ordner oder Suche =====
function updateView() {
  const atHome = !currentFolderId && !searchActive;
  document.getElementById('homeView').classList.toggle('hidden', !atHome);
  document.getElementById('annTop').classList.toggle('hidden', !atHome);
  document.getElementById('browserView').classList.toggle('hidden', searchActive);
  document.getElementById('searchView').classList.toggle('hidden', !searchActive);
  document.getElementById('docsTitle').classList.toggle('hidden', !!currentFolderId);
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
      <span><span class="tile-title">${escHtml(p.title)}${p.locked ? `<span class="prog-lock" role="img" aria-label="passwortgeschützt" title="passwortgeschützt">${icon('lock', 14)}</span>` : ''}</span><span class="tile-sub" style="display:block;">${escHtml(p.sub)}</span></span>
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

function isNew(dateStr) {
  return (Date.now() - Date.parse(dateStr + 'Z')) < NEW_THRESHOLD_MS;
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
    fileList.innerHTML = emptyState('inbox', currentFolderId ? 'Dieser Ordner ist leer.' : 'Noch keine Dokumente vorhanden.');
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
      <span class="list-row-title">${escHtml(displayName(doc.original_name))}${badge}</span>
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
  const failed = show => document.getElementById('annError').classList.toggle('hidden', !show);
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

  const mustSection = document.getElementById('mustSection');
  mustSection.classList.toggle('hidden', !open.length);
  document.getElementById('mustList').innerHTML = open.map(a => `<div class="must-card">
    <div class="must-kicker">${formatDate(a.created_at)}</div>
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
}
// Anhänge einer Ankündigung als antippbare Kacheln. Hochgeladene Dateien über view.html?att=, Dokumente über view.html?id=.
function attachmentLinks(list) {
  if (!list || !list.length) return '';
  return `<div class="att-list">${list.map(a => {
    const href = `/view.html?${a.kind === 'upload' ? 'att' : 'id'}=${a.id}&name=${encodeURIComponent(a.name)}`;
    return `<a class="att" href="${href}" title="${escHtml(a.name)}">${icon('clip', 16)}<span>${escHtml(a.name)}</span></a>`;
  }).join('')}</div>`;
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
// Glocke in der Kopfzeile mit einem Schalter für dieses Gerät, dazu ein einzeiliger Hinweis
// auf der Startseite, solange nichts eingeschaltet ist (7 Tage ausblendbar).
const PUSH_HINT_DISMISS_KEY = 'pushReminderDismissedUntil';
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function urlBase64ToUint8Array(b64) {
  const pad = '='.repeat((4 - b64.length % 4) % 4);
  const base64 = (b64 + pad).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from([...atob(base64)].map(c => c.charCodeAt(0)));
}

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
  if (!pushSupported()) return; // z. B. iOS ohne "Zum Home-Bildschirm": Glocke würde nur verwirren
  document.getElementById('pushMenu').classList.remove('hidden');
  try {
    const sub = await currentSubscription();
    // Abo beim Server auffrischen (falls es dort nach einem Gerätewechsel fehlt).
    const saved = sub && await fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
    renderPushState(!!(saved && saved.ok));
  } catch (e) {
    document.getElementById('pushMenu').classList.add('hidden');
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

function updatePushHint(on) {
  const hint = document.getElementById('pushHint');
  let dismissed = false;
  try { dismissed = Date.now() < Number(localStorage.getItem(PUSH_HINT_DISMISS_KEY) || 0); } catch (e) {}
  hint.classList.toggle('hidden', on || dismissed || Notification.permission === 'denied');
}
async function enablePushFromHint() { await toggleOwnPush(true); }
function dismissPushHint() {
  document.getElementById('pushHint').classList.add('hidden');
  try { localStorage.setItem(PUSH_HINT_DISMISS_KEY, String(Date.now() + NEW_THRESHOLD_MS)); } catch (e) {}
}

// Beim Abmelden auch die offline gespeicherten Dokumente löschen, damit sie auf einem geteilten Gerät
// nicht für die nächste Person liegen bleiben (Name wie RUNTIME_CACHE in sw.js).
async function logout() {
  await endPushOnThisDevice();
  await fetch('/api/logout', { method: 'POST' }).catch(() => {});
  await clearOfflineDocs();
  window.location.href = '/login.html';
}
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

async function apiFetch(url, opts) {
  try {
    const res = await fetch(url, opts);
    // Abgemeldet (Sitzung abgelaufen, Konto gelöscht): offline gespeicherte Dokumente wie beim Abmelden löschen
    if (res.status === 401) { await clearOfflineDocs(); window.location.href = '/login.html'; return null; }
    if (!opts) return await res.json();
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : {};
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return null; // offline / Netzwerkfehler: Aufrufer zeigt ggf. zwischengespeicherte Inhalte
  }
}

function escHtml(str) { return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

init();

// ===== EIGENES PASSWORT (über das Menü oben rechts) =====
function openPasswordModal() {
  ['pwCurrent', 'pwNew', 'pwRepeat'].forEach(id => { document.getElementById(id).value = ''; });
  document.getElementById('pwError').classList.add('hidden');
  document.getElementById('passwordModal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  document.getElementById('pwCurrent').focus();
}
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

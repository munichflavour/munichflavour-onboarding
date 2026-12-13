// Gemeinsame Hilfsfunktionen für Admin-, Mitarbeiter- und Dokumentseite (vor dem Skript der Seite laden).
// attachmentLinks nutzt icon() und logout nutzt endPushOnThisDevice und clearOfflineDocs der jeweiligen Seite.

const NEW_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000; // 7 Tage
function isNew(dateStr) {
  return (Date.now() - Date.parse(dateStr + 'Z')) < NEW_THRESHOLD_MS;
}

function escHtml(str) { return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

function urlBase64ToUint8Array(b64) {
  const pad = '='.repeat((4 - b64.length % 4) % 4);
  const base64 = (b64 + pad).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from([...atob(base64)].map(c => c.charCodeAt(0)));
}

// Anhänge einer Ankündigung als antippbare Kacheln. Hochgeladene Dateien über view.html?att=, Dokumente über view.html?id=.
function attachmentLinks(list) {
  if (!list || !list.length) return '';
  return `<div class="att-list">${list.map(a => {
    const href = `/view.html?${a.kind === 'upload' ? 'att' : 'id'}=${a.id}&name=${encodeURIComponent(a.name)}`;
    return `<a class="att" href="${href}" title="${escHtml(a.name)}">${icon('clip', 16)}<span>${escHtml(a.name)}</span></a>`;
  }).join('')}</div>`;
}

// Beim Abmelden auch die offline gespeicherten Dokumente löschen, damit sie auf einem geteilten Gerät
// nicht für die nächste Person liegen bleiben (Name wie RUNTIME_CACHE in sw.js).
// Das Beenden des Push-Abos wartet höchstens 3 Sekunden, damit Abmelden bei schlechtem Netz nicht hängen bleibt.
const LOGOUT_PUSH_WAIT_MS = 3000;
async function logout() {
  await Promise.race([endPushOnThisDevice(), new Promise(r => setTimeout(r, LOGOUT_PUSH_WAIT_MS))]);
  await fetch('/api/logout', { method: 'POST' }).catch(() => {});
  await clearOfflineDocs();
  window.location.href = '/login.html';
}

// Datum und Uhrzeit in deutscher Zeit (Events kommen als ISO in UTC). eaDay: „Sa 12.12.“, eaTime: „16:30“.
const EA_DAY_FMT = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit' });
const EA_TIME_FMT = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const EA_ISO_DAY_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });
function eaDay(iso) { return EA_DAY_FMT.format(new Date(iso)).replace(/\.,/, '').replace(',', ''); }
function eaTime(iso) { return EA_TIME_FMT.format(new Date(iso)); }
function eaIsoDay(iso) { return EA_ISO_DAY_FMT.format(new Date(iso)); }

// Statusschild: rot fehlt/überfällig (open), gold zu tun (todo), grün erledigt (done), grau ohne Vorgang (none).
const ST_ICONS = {
  open: '<path d="M12 5v9M12 19v.5"/>',
  todo: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  done: '<path d="M5 12l5 5 9-10"/>',
  none: '<path d="M6 12h12"/>',
};
function statusChip(kind, text) {
  return `<span class="st-chip st-${kind}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ST_ICONS[kind]}</svg>${escHtml(text)}</span>`;
}

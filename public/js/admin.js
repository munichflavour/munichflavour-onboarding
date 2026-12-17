if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

let docData = { folders: [], documents: [] };
let editingFolderId = null;
let uploadFolderId = null;
let selectedFiles = [];
let editingEmpId = null;

// Icons aus icons.js; im Admin-Bereich mittig ausgerichtet und nicht schrumpfend.
function icon(name, size) { return svgIcon(name, size, 'style="vertical-align:middle;flex-shrink:0;"'); }

// Programme, die im Admin-Bereich zur Auswahl stehen. Ein weiteres Programm = eine Zeile mehr. group sagt, in welchem
// Bereich der Startseite die Kachel steht (events oder controlling).
const PROGRAMS = [
  { key: 'anfragen', group: 'events', icon: 'inbox', title: 'Anfragen', text: 'Anfragen von der Website prüfen und als Rentman-Projekt anlegen', href: '/anfragen/' },
  { key: 'catering', group: 'events', icon: 'receipt', title: 'Catering-Kalkulator', text: 'Bestellmengen und Einkaufslisten für Speisen im Glas berechnen', href: '/catering/' },
  { key: 'karten', group: 'events', icon: 'layout', title: 'Kartengenerator', text: 'Speisen- und Getränkekarten aus Rentman als PDF erstellen', href: '/karten/' },
  { key: 'buchhaltung', group: 'controlling', icon: 'file', title: 'Buchhaltung', text: 'Belege, Kontoauszug, Abgleich und Monatsabschluss', href: '/buchhaltung/' },
  { key: 'finanzen', group: 'controlling', icon: 'chart', title: 'Finanzen', text: 'Umsatz, Kosten und Ergebnis, bis zum einzelnen Beleg', href: '/buchhaltung/finanzen' },
  // Personalakte: nur ausdrücklich freigeben (enthält Löhne und persönliche Unterlagen). Keine eigene Kachel: Mit Freigabe
  // zeigt die Mitarbeiterliste den Stand der Akte und öffnet sie (/personal.html#<id>).
  { key: 'personal', group: 'team', tile: false, icon: 'idCard', title: 'Personal', text: 'Personalakten mit Löhnen, Führerscheinen und Unterlagen', href: '/personal.html' },
];


// Programme mit key gibt der Inhaber einzeln frei (myPrograms aus /api/me); die Kacheln ohne key nennt der Server selbst.
let myPrograms = [];
let manageAdmins = false;   // nur der Inhaber verwaltet Admin-Konten (solange es ihn noch nicht gibt: jeder Admin)
const ADMIN_PROGRAMS = PROGRAMS.filter(p => p.key);
const mayUse = key => myPrograms.includes(key);

// Programmkacheln in ihre Bereiche: Events (unter den Eventabschlüssen) und Controlling. Ohne freigegebenes
// Programm bleibt der Bereich Controlling ganz weg.
function renderPrograms() {
  const visible = PROGRAMS.filter(p => (!p.key || mayUse(p.key)) && p.tile !== false);
  document.querySelector('#nav-employees .prog-text').textContent = mayUse('personal')
    ? 'Konten, Personalakten, Überstunden und Programme' : 'Konten, Überstunden und freigegebene Programme';
  const card = p => `
    <a class="prog-card" href="${escHtml(p.href)}">
      <span class="prog-icon">${icon(p.icon, 20)}</span>
      <span class="prog-info"><span class="prog-title">${escHtml(p.title)}</span><span class="prog-text">${escHtml(p.text)}</span></span>
      <span class="prog-arrow">›</span>
    </a>`;
  // Reihenfolge der Startseite (die Freigabe-Schalter behalten die Reihenfolge von PROGRAMS)
  const EVENTS_ORDER = ['anfragen', 'karten', 'catering'];
  const events = visible.filter(p => p.group === 'events').sort((a, b) => EVENTS_ORDER.indexOf(a.key) - EVENTS_ORDER.indexOf(b.key));
  const controlling = visible.filter(p => p.group === 'controlling');
  document.getElementById('eventsPrograms').innerHTML = events.map(card).join('');
  document.getElementById('teamPrograms').innerHTML = visible.filter(p => p.group === 'team').map(card).join('');
  document.getElementById('controllingList').innerHTML = controlling.map(card).join('');
  document.getElementById('controllingBlock').hidden = !controlling.length;
}

let currentTab = 'home';
let eaOpenId = null;   // Event, dessen Abschlussliste beim Öffnen der Unterseite gleich aufgeht (Sprung #eventabschluss=ID)
// Bereiche ohne Reiter: Die Startseite führt über die Bereiche Events und Team hinein. Eine Unterseite bekommt einen Eintrag im
// Browserverlauf, damit die Zurück-Geste am Handy zur Startseite führt statt aus dem Portal heraus.
// fromHistory: Aufruf aus popstate (Verlauf nicht noch einmal ändern).
function showTab(tab, fromHistory) {
  const wasHome = currentTab === 'home';
  currentTab = tab;
  ['home','documents','employees','announcements','codes','eventabschluss','verfuegbarkeiten'].forEach(t => {
    document.getElementById(`view-${t}`).classList.toggle('hidden', t !== tab);
  });
  // Oben rechts: auf der Startseite „Abmelden“, auf jeder Unterseite an derselben Stelle „Start“.
  document.getElementById('headStart').classList.toggle('hidden', tab === 'home');
  document.getElementById('headLogout').classList.toggle('hidden', tab !== 'home');
  if (tab === 'home') loadHome();
  if (tab === 'documents') loadDocuments();
  if (tab === 'employees') loadEmployees();
  if (tab === 'announcements') loadAnnouncementsAdmin();
  if (tab === 'codes') loadAccessCodes();
  if (tab === 'eventabschluss') { loadEventabschluss(eaOpenId); eaOpenId = null; }
  if (tab === 'verfuegbarkeiten') loadVerfuegbarkeiten();
  // Ein Hash in der Adresse (z. B. #programme von /zurueck) wird nicht ausgewertet, nur entfernt. Der Start öffnet
  // immer die Startseite, dort stehen die Programme.
  const url = location.pathname + location.search;
  if (!fromHistory) {
    if (tab !== 'home' && wasHome) history.pushState({ adminTab: tab }, '', url);
    else history.replaceState(tab === 'home' ? null : { adminTab: tab }, '', url);
  }
  window.scrollTo(0, 0);
}
// "Start" oben rechts: mit Verlaufseintrag zurückgehen (dann stimmt auch die Zurück-Geste danach), sonst direkt.
function goHome() {
  if (history.state && history.state.adminTab) history.back();
  else showTab('home');
}
window.addEventListener('popstate', (e) => showTab((e.state && e.state.adminTab) || 'home', true));

// Kachel „Verfügbarkeiten“ (Einsätze in der App) nur, solange es Testpersonen gibt oder etwas offen ist; steht nach den
// Eventabschlüssen.
function showEinsatzTile(on) {
  const old = document.getElementById('nav-verfuegbarkeiten');
  if (!on) { if (old) old.remove(); return; }
  if (old) return;
  document.getElementById('nav-eventabschluss').insertAdjacentHTML('afterend', `
    <button type="button" class="prog-card" id="nav-verfuegbarkeiten" onclick="showTab('verfuegbarkeiten')">
      <span class="prog-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="15" rx="1"/><path d="M8 3v4M16 3v4M4 10h16"/><path d="M9 15l2 2 4-4"/></svg></span>
      <span class="prog-info"><span class="prog-title">Verfügbarkeiten</span><span class="prog-text">Antworten auf Verfügbarkeitsanfragen und Absagen (Test)</span></span>
      <span class="prog-arrow" aria-hidden="true">›</span>
    </button>`);
}

// ===== STARTSEITE =====
// Oben, was gerade zu tun ist, und die Schnellaktionen; daneben bzw. darunter die Bereiche Events, Team und Controlling.
// null heißt: konnte nicht geladen werden (dann keine Entwarnung „Alles erledigt“).
let homeData = null;   // bis zum ersten Laden bleibt der Ladekreis stehen
const INACTIVE_DAYS = 60;

// Rentman-Abgleich von der Startseite aus neu starten, danach die Startseite neu laden.
async function eaRetrySync() {
  await apiFetch('/api/admin/eventabschluss/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  loadHome();
}

async function loadHome() {
  renderPrograms();
  renderQuickActions();
  const [ann, emps, auslagen, anfragen, payables, ea, pruefen, personal, einsatz, postfach] = await Promise.all([apiFetch('/api/admin/announcements'), apiFetch('/api/admin/employees'),
    mayUse('buchhaltung') ? loadAuslagenCount() : undefined, mayUse('anfragen') ? loadAnfragenCount() : undefined,
    mayUse('buchhaltung') ? loadPayablesCount() : undefined, apiFetch('/api/admin/eventabschluss'),
    mayUse('buchhaltung') ? loadPruefenCount() : undefined, mayUse('personal') ? loadPersonalCount() : undefined, apiFetch('/api/admin/einsatz/count'),
    mayUse('buchhaltung') ? loadPostfachCount() : undefined]);
  loadWeek();
  homeData = { announcements: ann?.ok ? ann.data : null, employees: emps?.ok ? emps.data : null, auslagen, anfragen, payables, pruefen, personal, postfach,
    eventabschluss: ea?.ok ? ea.data : null, einsatz: einsatz?.ok ? einsatz.data : null };
  renderAttention();
}

// Offene Auslagen aus der Buchhaltung (privat bezahlte Belege, die der Inhaber zurücküberweist).
// Ist die Buchhaltung nicht erreichbar, kommt null zurück und die Startseite sagt das.
async function loadAuslagenCount() {
  try {
    const r = await fetch('/buchhaltung/api/auslagen/count', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!r.ok) return null;
    const d = await r.json();
    return Number.isInteger(d.offen) && Number.isInteger(d.totalCents) ? d : null;
  } catch { return null; }
}
// Eingangsrechnungen, die noch zu bezahlen sind (Buchhaltung, Reiter „Zu bezahlen“). Ist die Buchhaltung nicht
// erreichbar, kommt null zurück; den Hinweis darauf gibt schon die Zeile der Auslagen.
async function loadPayablesCount() {
  try {
    const r = await fetch('/buchhaltung/api/zu-bezahlen/count', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!r.ok) return null;
    const d = await r.json();
    return ['offen', 'totalCents', 'ueberfaellig', 'baldFaellig'].every(k => Number.isInteger(d[k])) ? d : null;
  } catch { return null; }
}
// Belege in der Prüfliste der Buchhaltung (neu hochgeladen oder aus dem Eingang, wartet auf die Prüfung).
// Ist die Buchhaltung nicht erreichbar, kommt null zurück; den Hinweis darauf gibt schon die Zeile der Auslagen.
async function loadPruefenCount() {
  try {
    const r = await fetch('/buchhaltung/api/pruefen/count', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!r.ok) return null;
    const d = await r.json();
    return Number.isInteger(d.offen) ? d.offen : null;
  } catch { return null; }
}
// Postfach der Rechnungsmails (Störung, Schlüssel-Ablauf, Mails ohne Anhang). Nicht eingerichtet oder keine
// Antwort: null, dann zeigt die Startseite nichts.
async function loadPostfachCount() {
  try {
    const r = await fetch('/buchhaltung/api/postfach/count', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!r.ok) return null;
    const d = await r.json();
    return d && d.eingerichtet === true && Number.isInteger(d.ohneAnhang) ? d : null;
  } catch { return null; }
}
// Personalakten mit offenen Punkten (fehlende oder fällige Unterlagen, Lohn). Fehler: null.
async function loadPersonalCount() {
  try {
    const r = await fetch('/api/admin/personal/count', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!r.ok) return null;
    const d = await r.json();
    return Number.isInteger(d.count) ? d.count : null;
  } catch { return null; }
}
// Neue Anfragen von der Website. Antwortet der Server nicht, kommt null zurück.
async function loadAnfragenCount() {
  try {
    const r = await fetch('/api/anfragen/count', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!r.ok) return null;
    const d = await r.json();
    return Number.isInteger(d.neu) ? d.neu : null;
  } catch { return null; }
}
const euro = cents => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EUR`;

function namesText(names, max = 3) {
  if (names.length <= max) return names.join(', ');
  return `${names.slice(0, max).join(', ')} und ${names.length - max} weitere`;
}
const daysSince = str => (Date.now() - Date.parse(str + 'Z')) / 86400000;

function renderAttention() {
  const el = document.getElementById('attentionList');
  if (!el || !homeData) return;
  const items = [];
  if (!pushEnabled) items.push({ icon: 'bellOff', title: 'Benachrichtigungen an Mitarbeiter sind pausiert',
    sub: 'Neue Dokumente und Ankündigungen kommen gerade nicht als Mitteilung an.', action: 'openPushMenu()' });
  (homeData.announcements || []).filter(a => a.requires_confirmation && a.missing && a.missing.length).forEach(a => items.push({
    icon: 'megaphone', title: `„${a.title}“: ${a.missing.length} ${a.missing.length === 1 ? 'hat' : 'haben'} noch nicht bestätigt`,
    sub: namesText(a.missing), action: "showTab('announcements')" }));
  const ausl = homeData.auslagen;   // undefined: Buchhaltung nicht freigegeben, null: nicht erreichbar
  if (ausl === null) items.push({ icon: 'alert', urgent: true, chip: 'Fehler', title: 'Buchhaltung gerade nicht erreichbar, offene Auslagen unbekannt',
    sub: 'Später noch einmal laden.', action: 'loadHome()' });
  if (ausl && ausl.offen > 0) items.push({ icon: 'receipt', title: `${ausl.offen} ${ausl.offen === 1 ? 'Auslage' : 'Auslagen'} offen`,
    sub: `${euro(ausl.totalCents)} an Mitarbeiter zurücküberweisen.`, action: "location.href='/buchhaltung/#auslagen'" });
  const pay = homeData.payables;
  if (pay && pay.baldFaellig > 0) {
    const n = pay.ueberfaellig || pay.baldFaellig;
    items.push({ icon: pay.ueberfaellig ? 'alert' : 'clock', urgent: pay.ueberfaellig > 0,
      title: `${n} ${n === 1 ? 'Rechnung' : 'Rechnungen'} ${pay.ueberfaellig ? 'überfällig' : 'bald fällig'}`,
      sub: `${pay.offen} ${pay.offen === 1 ? 'Rechnung' : 'Rechnungen'} offen, zusammen ${euro(pay.totalCents)}.`,
      action: "location.href='/buchhaltung/#zu-bezahlen'" });
  }
  const pruefen = homeData.pruefen;
  if (pruefen > 0) items.push({ icon: 'fileText', title: `${pruefen} ${pruefen === 1 ? 'Beleg' : 'Belege'} zu prüfen`,
    sub: 'Neu hochgeladen oder aus dem Eingang, wartet auf deine Prüfung.', action: "location.href='/buchhaltung/#pruefen'" });
  const pf = homeData.postfach;
  if (pf && pf.gestoert) items.push({ icon: 'alert', urgent: true, title: 'Postfach-Abruf gestört',
    sub: 'Rechnungsmails kommen gerade nicht an.', action: "location.href='/buchhaltung/#postfach'" });
  if (pf && /^\d{4}-\d{2}-\d{2}$/.test(pf.schluesselAblauf || '')) {
    const heute = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
    const [j, m, t] = pf.schluesselAblauf.split('-');
    const abgelaufen = pf.schluesselAblauf < heute;
    items.push({ icon: 'clock', urgent: abgelaufen,
      title: abgelaufen ? 'Postfach-Schlüssel ist abgelaufen' : `Postfach-Schlüssel läuft am ${t}.${m}.${j} ab`,
      sub: 'Neuen Schlüssel für das Postfach eintragen.', action: "location.href='/buchhaltung/#postfach'" });
  }
  if (pf && pf.ohneAnhang > 0) items.push({ icon: 'inbox', title: `${pf.ohneAnhang} ${pf.ohneAnhang === 1 ? 'Mail' : 'Mails'} ohne Anhang`,
    sub: 'Rechnung von Hand holen.', action: "location.href='/buchhaltung/#postfach'" });
  const neu = homeData.anfragen;
  if (neu > 0) items.push({ icon: 'inbox', title: `${neu} ${neu === 1 ? 'offene Anfrage' : 'offene Anfragen'}`,
    sub: 'Prüfen und in Rentman anlegen.', action: "location.href='/anfragen/'" });
  const pers = homeData.personal;
  if (pers > 0) items.push({ icon: 'idCard', title: `${pers} ${pers === 1 ? 'Personalakte' : 'Personalakten'} offen`,
    sub: 'Fehlende oder fällige Unterlagen oder Löhne.', action: 'openEmployees(true)' });
  const ea = homeData.eventabschluss;
  // Rentman-Abgleich: nur eine Meldung, wenn der letzte Lauf fehlgeschlagen ist. Tippen versucht es noch einmal.
  if (ea && ea.sync && ea.sync.ok === false) items.push({ icon: 'alert', urgent: true, chip: 'Fehler', title: 'Rentman-Abgleich fehlgeschlagen',
    sub: `${ea.sync.error || 'Unbekannter Fehler'} (${eaTime(ea.sync.at)}). Neue Events und Planungen fehlen. Tippen zum erneut Versuchen.`, action: 'eaRetrySync()' });
  // Abschlusslisten: überfällig (über einen Tag nach dem Event) rot, sonst offen gold. Laufende Events zählen erst nach dem Ende.
  const eaLate = ea ? ea.open.filter(e => e.overdue) : [], eaOpen = ea ? ea.open.filter(e => !e.overdue && e.isOpen) : [];
  const lists = n => `${n} ${n === 1 ? 'Abschlussliste' : 'Abschlusslisten'}`;
  if (eaLate.length) items.push({ icon: 'alert', urgent: true, title: `${lists(eaLate.length)} überfällig`,
    sub: `Event seit über einem Tag vorbei: ${namesText(eaLate.map(e => e.name))}.`, action: "showTab('eventabschluss')" });
  if (eaOpen.length) items.push({ icon: 'clipboard', title: `${lists(eaOpen.length)} offen`,
    sub: `Event vorbei, noch nicht ausgefüllt: ${namesText(eaOpen.map(e => e.name))}.`, action: "showTab('eventabschluss')" });
  if (ea && ea.counts.invoice > 0) items.push({ icon: 'fileText',
    title: `${ea.counts.invoice} ${ea.counts.invoice === 1 ? 'Rechnung' : 'Rechnungen'} stellen`,
    sub: `Abschlussliste eingegangen: ${namesText(ea.toInvoice.map(e => e.name))}. In Rentman abrechnen.`, action: "showTab('eventabschluss')" });
  // Einsätze in der App (Testphase): Absagen entscheiden (rot, wenn eine unter 72 Stunden vor Beginn liegt), bestätigte in
  // Rentman austragen, Antworten, die nicht nach Rentman übertragen wurden.
  const ei = homeData.einsatz;
  showEinsatzTile(!!(ei && ei.active));
  if (ei && ei.decide > 0) items.push({ icon: 'clipboard', urgent: ei.decideUrgent > 0, chip: 'Bald',
    title: `${ei.decide} ${ei.decide === 1 ? 'Absage' : 'Absagen'} zu entscheiden`,
    sub: ei.decideUrgent > 0 ? 'Mindestens ein Event beginnt in weniger als 3 Tagen.' : 'Mitarbeiter möchten einen Einsatz absagen.', action: "showTab('verfuegbarkeiten')" });
  if (ei && ei.clear > 0) items.push({ icon: 'alert', urgent: true, chip: 'Offen',
    title: `${ei.clear} ${ei.clear === 1 ? 'Absage' : 'Absagen'} in Rentman austragen und neu einplanen`,
    sub: 'Bestätigt, aber in Rentman noch eingeteilt.', action: "showTab('verfuegbarkeiten')" });
  if (ei && ei.writeErrors > 0) items.push({ icon: 'alert', urgent: true, chip: 'Nicht übertragen',
    title: `${ei.writeErrors} ${ei.writeErrors === 1 ? 'Eintrag' : 'Einträge'} nicht an Rentman übertragen`,
    sub: 'Verfügbarkeit aus der App fehlt in Rentman. Tippen zum Ansehen und erneut versuchen.', action: "showTab('verfuegbarkeiten')" });
  if (ea && ea.counts.unmatched > 0) items.push({ icon: 'userPlus',
    title: `${ea.counts.unmatched} ${ea.counts.unmatched === 1 ? 'Person' : 'Personen'} aus Rentman ohne App-Konto`,
    sub: `${namesText(ea.unmatched.map(u => u.name))}. Den Namen in Rentman und in der App gleich schreiben oder die Person ausblenden.`, action: 'openEmployees()' });
  const missing = [homeData.announcements ? '' : 'Ankündigungen', homeData.employees ? '' : 'Mitarbeiter',
    homeData.anfragen === null ? 'Anfragen' : '', homeData.eventabschluss ? '' : 'Eventabschlüsse', homeData.personal === null ? 'Personal' : '',
    homeData.einsatz ? '' : 'Verfügbarkeiten'].filter(Boolean);
  if (missing.length) items.push({ icon: 'alert', urgent: true, chip: 'Fehler', title: `${missing.join(', ')} konnten nicht geladen werden`,
    sub: 'Offene Punkte können fehlen. Tippen zum neu Laden.', action: 'loadHome()' });
  const emps = (homeData.employees || []).filter(e => !e.left_at);   // Ehemalige zählen nicht
  const inactive = emps.filter(e => e.last_login_at && daysSince(e.last_login_at) > INACTIVE_DAYS).map(e => e.full_name);
  if (inactive.length) items.push({ icon: 'clock', title: `${inactive.length} seit über ${INACTIVE_DAYS} Tagen nicht angemeldet`,
    sub: namesText(inactive), action: 'openEmployees()' });
  // Glocke aus oder noch nie angemeldet zeigt nur die Mitarbeiterliste je Person, nicht die Startseite (Wunsch des Inhabers).
  if (homeData.employees && !emps.some(e => e.role === 'employee')) items.push({ icon: 'userPlus', title: 'Noch keine Mitarbeiter angelegt',
    sub: 'Lege die ersten Zugänge an, damit dein Team das Portal nutzen kann.', action: 'openNewEmpModal()' });

  // Überschrift: wie viel ansteht. Ladefehler zählen nicht mit; ohne alles geladen keine Entwarnung.
  const todo = items.filter(it => it.chip !== 'Fehler').length;
  const title = document.getElementById('homeTitle');
  if (title) title.textContent = todo ? `${todo} ${todo === 1 ? 'Sache wartet' : 'Dinge warten'} auf dich`
    : items.length ? 'Nicht alles geladen' : 'Alles erledigt';
  el.innerHTML = items.length
    ? items.map(it => `<button type="button" class="att-item ${it.urgent ? 'att-urgent' : 'att-todo'}" onclick="${it.action}">
        <span class="prog-icon">${icon(it.icon, 20)}</span>
        <span style="flex:1;min-width:0;"><span class="att-title" style="display:block;">${escHtml(it.title)}</span><span class="att-sub" style="display:block;">${escHtml(it.sub)}</span><span class="att-chip">${it.urgent ? statusChip('open', it.chip || 'Überfällig') : statusChip('todo', 'Offen')}</span></span>
        <span class="prog-arrow">›</span></button>`).join('')
    : `<div class="att-done"><span class="prog-icon">${icon('check', 20)}</span>Alles erledigt. Gerade ist nichts offen.</div>`;
}

function openPushMenu() {
  window.scrollTo(0, 0);
  const panel = document.getElementById('pushPanel');
  if (panel.classList.contains('hidden')) togglePushPanel();
}

const QUICK_ACTIONS = [
  { icon: 'scan', title: 'Belege scannen', action: "location.href='/buchhaltung/scan'" },
  { icon: 'megaphone', title: 'Ankündigung schreiben', action: 'startAnnouncement()' },
];
// Nächste 7 Tage: bestätigte Events aus Rentman, je Event eine aufklappbare Zeile mit Zeitraum, Team und Getränken.
const BERLIN_FMT = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function berlinParts(iso) {
  const p = Object.fromEntries(BERLIN_FMT.formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return { day: `${p.weekday.replace('.', '')} ${p.day}.${p.month}.`, hm: `${p.hour}:${p.minute}` };
}
// Mehrtägige Events zeigen die Tage mit; beim Team reichen die Uhrzeiten (Ende nach Mitternacht ist klar).
function timeSpan(start, end, withDays = true) {
  if (!start || !end) return '';
  const a = berlinParts(start), b = berlinParts(end);
  return !withDays || a.day === b.day ? `${a.hm} bis ${b.hm}` : `${a.day} ${a.hm} bis ${b.day} ${b.hm}`;
}
// „Als Nächstes“: der erste Tag mit einer noch nicht beendeten Schicht (eine laufende zählt für heute). Je Event nur die
// Schichten dieses Tages, damit mehrtägige Events Zeiten und Team des Tages zeigen. Ohne Schichten gilt das ganze Event.
const BERLIN_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' });
const berlinDay = t => BERLIN_DAY.format(new Date(t));
function nextDayEvents(events, nowMs) {
  const today = berlinDay(nowMs);
  const shiftsOf = ev => (Array.isArray(ev.shifts) && ev.shifts.length ? ev.shifts : [{ start: ev.start, end: ev.end }])
    .filter(x => x.start && x.end);
  const firstDay = ev => shiftsOf(ev).filter(x => Date.parse(x.end) > nowMs).map(x => berlinDay(x.start))
    .map(d => (d < today ? today : d)).sort()[0];
  const upcoming = events.filter(ev => Date.parse(ev.end) > nowMs);
  const day = upcoming.map(firstDay).filter(Boolean).sort()[0];
  if (!day) return null;
  // Nur Schichten, die noch nicht vorbei sind: an dem Tag beginnend oder (heute) gerade laufend
  const onDay = ev => shiftsOf(ev).filter(x => Date.parse(x.end) > nowMs
    && (berlinDay(x.start) === day || (day === today && Date.parse(x.start) <= nowMs)));
  const list = upcoming.map(ev => ({ ev, shifts: onDay(ev) })).filter(x => x.shifts.length)
    .map(x => ({ ...x, start: x.shifts.map(s => s.start).sort()[0], end: x.shifts.map(s => s.end).sort().slice(-1)[0],
      days: [...new Set(shiftsOf(x.ev).map(s => berlinDay(s.start)))].sort() }))
    // Läuft schon seit dem Vortag (Nachtschicht): „seit gestern“ statt einer Startzeit, die nach heute Abend aussieht
    .map(x => ({ ...x, since: berlinDay(x.start) < day }))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const [y, m, d] = today.split('-').map(Number);
  const tomorrow = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  const label = day === today ? 'Heute' : day === tomorrow ? 'Morgen' : berlinParts(list[0].start).day;
  return { day, label, list };
}
function nextTeam(x) {
  const names = [...new Set(x.shifts.filter(s => s.name).map(s => s.name))];
  if (!names.length) return 'Noch niemand eingeplant';
  const without = [...new Set(x.shifts.filter(s => s.name && !s.hasAccount).map(s => s.name))];
  return `${names.length} ${names.length === 1 ? 'Person' : 'Personen'}${x.days.length > 1 ? ' an dem Tag' : ''}: ${escHtml(names.join(', '))}${
    without.length ? `<br><span class="ea-next-noacc">${without.length} ohne App-Konto: ${escHtml(without.join(', '))}</span>` : ''}`;
}
function nextMulti(x, day) {
  if (x.days.length < 2) return '';
  const n = x.days.filter(d => d <= day).length;
  return `<p class="ea-next-multi">Tag ${n} von ${x.days.length}, ${escHtml(berlinParts(x.ev.start).day)} bis ${escHtml(berlinParts(x.ev.end).day)}</p>`;
}
const mapsUrl = address => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
const drinksText = ev => ev.material === null || ev.material === undefined ? 'Noch nicht aus Rentman gelesen'
  : ev.material.length ? escHtml(ev.material.join(', ')) : 'Keine Getränke gebucht';
function renderWeekNext(next) {
  const box = document.getElementById('weekNext');
  if (!next) { box.innerHTML = ''; return; }
  const day = next.day;
  const place = (ev, sep) => ev.location ? [ev.location.name, ev.location.address].filter(Boolean).map(escHtml).join(sep) : 'Noch nicht bekannt';
  const route = (ev, cls) => ev.location && ev.location.address
    ? `<a class="btn ${cls} ea-next-btn" href="${escHtml(mapsUrl(ev.location.address))}" target="_blank" rel="noopener">Route öffnen</a>` : '';
  if (next.list.length === 1) {
    const x = next.list[0], ev = x.ev;
    box.innerHTML = `<article class="ea-next"><p class="ea-next-kicker">Als Nächstes</p>
      <p class="ea-next-when">${x.since ? 'Läuft seit gestern' : escHtml(next.label)}</p><p class="ea-next-time">${escHtml(berlinParts(x.start).hm)}</p>
      <h3 class="ea-next-name">${escHtml(ev.name)}</h3>${nextMulti(x, day)}
      <p class="ea-next-meta">Projekt ${escHtml(ev.number || '')}${ev.status ? ', ' + escHtml(ev.status) : ''}</p>
      <dl class="ea-next-facts"><dt>Ort</dt><dd>${place(ev, '<br>')}</dd>
        <dt>Team</dt><dd>${nextTeam(x)}</dd>
        ${ev.customer ? `<dt>Kunde</dt><dd>${escHtml(ev.customer)}</dd>` : ''}
        <dt>Getränke</dt><dd>${drinksText(ev)}</dd>
        <dt>Ende</dt><dd>${escHtml(berlinParts(x.end).hm)} Uhr${x.days.length > 1 ? ' (an dem Tag)' : ''}</dd></dl>
      ${route(ev, '') ? `<div class="ea-next-actions">${route(ev, '')}</div>` : ''}</article>`;
    return;
  }
  box.innerHTML = `<div class="ea-next-group"><p class="ea-next-kicker">Als Nächstes</p>
    <p class="ea-next-when">${escHtml(next.label)}</p><p class="ea-next-count">${next.list.length} Events</p>
    ${next.list.map(x => { const ev = x.ev; return `<article class="ea-next ea-next-tile">
      <div class="ea-next-evhead"><span class="ea-next-evtime">${escHtml(berlinParts(x.start).hm)}</span><span class="ea-next-evspan">${x.since ? 'seit gestern, ' : ''}bis ${escHtml(berlinParts(x.end).hm)}</span></div>
      <h3 class="ea-next-name">${escHtml(ev.name)}</h3>${nextMulti(x, day)}
      <p class="ea-next-meta">Projekt ${escHtml(ev.number || '')}${ev.customer ? ', ' + escHtml(ev.customer) : ''}</p>
      <dl class="ea-next-facts"><dt>Ort</dt><dd>${place(ev, ', ')}</dd><dt>Team</dt><dd>${nextTeam(x)}</dd>
        <dt>Getränke</dt><dd>${drinksText(ev)}</dd></dl>
      ${route(ev, 'btn-sm')}</article>`; }).join('')}</div>`;
}
async function loadWeek() {
  const box = document.getElementById('weekList');
  const r = await apiFetch('/api/admin/eventabschluss/woche');
  if (!r?.ok || !Array.isArray(r.data?.events)) {
    renderWeekNext(null);
    box.innerHTML = '<p class="week-empty">Events der nächsten 7 Tage nicht geladen.</p>';
    return;
  }
  const next = nextDayEvents(r.data.events, Date.now());
  renderWeekNext(next);
  // Was in der Karte steht, fehlt in der Liste
  const shown = new Set(next ? next.list.map(x => x.ev.projectId) : []);
  const events = r.data.events.filter(ev => !shown.has(ev.projectId));
  if (!events.length) {
    box.innerHTML = `<p class="week-empty">${shown.size ? 'Keine weiteren Events in den nächsten 7 Tagen.' : 'Keine Events in den nächsten 7 Tagen.'}</p>`;
    return;
  }
  box.innerHTML = events.map(ev => {
    const s = berlinParts(ev.start);
    const crew = ev.crew.length ? `<ul>${ev.crew.map(c => `<li>${escHtml(c.name)} <span class="week-time">${escHtml(timeSpan(c.start, c.end, false))}</span>${
      c.hasAccount ? '' : ' <span class="week-noacc">ohne App-Konto</span>'}</li>`).join('')}</ul>` : 'Noch niemand eingeplant';
    const mat = ev.material === null ? 'Noch nicht aus Rentman gelesen'
      : ev.material.length ? `<ul>${ev.material.map(g => `<li>${escHtml(g)}</li>`).join('')}</ul>`
      : 'Keine Getränke gebucht';
    return `<details class="week-row">
      <summary><span class="week-when">${escHtml(s.day)}<br>${escHtml(s.hm)}</span><span class="week-name">${escHtml(ev.name)}</span></summary>
      <div class="week-detail"><dl>
        <dt>Projekt</dt><dd>${escHtml(ev.number || '')}${ev.status ? ' · ' + escHtml(ev.status) : ''}</dd>
        <dt>Zeitraum</dt><dd>${escHtml(timeSpan(ev.start, ev.end))}</dd>
        ${ev.customer ? `<dt>Kunde</dt><dd>${escHtml(ev.customer)}</dd>` : ''}
        ${ev.location ? `<dt>Ort</dt><dd>${ev.location.name ? `<span class="week-place">${escHtml(ev.location.name)}</span>` : ''}${ev.location.address
          ? `<a class="week-addr" href="${escHtml(mapsUrl(ev.location.address))}" target="_blank" rel="noopener">${escHtml(ev.location.address)}</a>` : ''}</dd>` : ''}
        <dt>Team</dt><dd>${crew}</dd>
        <dt>Getränke</dt><dd>${mat}</dd>
      </dl></div></details>`;
  }).join('');
}

function renderQuickActions() {
  document.getElementById('quickActions').innerHTML = QUICK_ACTIONS.map(q =>
    `<button type="button" class="quick-btn" onclick="${q.action}">${icon(q.icon, 22)}<span>${escHtml(q.title)}</span></button>`).join('');
}
function startAnnouncement() {
  showTab('announcements');
  document.getElementById('annTitle').focus();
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

async function apiFetch(url, opts = {}) {
  let res;
  try {
    res = await fetch(url, opts);
  } catch (err) {
    return null; // offline / Netzwerkfehler
  }
  // Abgemeldet (Sitzung abgelaufen): offline gespeicherte Dokumente wie beim Abmelden löschen
  if (res.status === 401) await clearOfflineDocs();
  if (res.status === 401 || res.status === 403) { window.location.href = '/login.html'; return null; }
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : {};
  return { ok: res.ok, status: res.status, data };
}

// ===== PUSH-MENÜ IN DER KOPFZEILE =====
// Eine Glocke für zwei Schalter: "An Mitarbeiter senden" (gilt für alle, z. B. pausieren beim
// Hochladen vieler Testdokumente) und "Auf diesem Gerät" (eigene Benachrichtigungen des Admins).
// Pausiert zeigt die Glocke einen orangen Punkt, damit das nicht vergessen wird.
let pushEnabled = true;
function renderPushMenuBtn() {
  const btn = document.getElementById('pushMenuBtn');
  btn.innerHTML = icon('bell', 20) + (pushEnabled ? '' : '<span class="push-dot" aria-hidden="true"></span>');
  btn.classList.toggle('paused', !pushEnabled);
  const label = pushEnabled ? 'Push-Benachrichtigungen' : 'Push-Benachrichtigungen (an Mitarbeiter pausiert)';
  btn.setAttribute('aria-label', label);
  btn.title = label;
}
function togglePushPanel(force) {
  const panel = document.getElementById('pushPanel');
  const open = force !== undefined ? force : panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !open);
  document.getElementById('pushMenuBtn').setAttribute('aria-expanded', String(open));
  if (open) { loadPushSetting(); initOwnPush(); }
}
document.addEventListener('click', e => {
  if (!e.target.closest('.push-menu')) togglePushPanel(false);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !document.getElementById('pushPanel').classList.contains('hidden')) {
    togglePushPanel(false);
    document.getElementById('pushMenuBtn').focus();
  }
});

function pushStatusText(enabled) {
  return enabled ? 'Aktiv: Mitarbeiter werden benachrichtigt' : 'Pausiert: Mitarbeiter bekommen keine Benachrichtigungen. Deine eigenen kommen weiter.';
}
async function loadPushSetting() {
  const r = await apiFetch('/api/admin/settings');
  if (!r?.ok) return;
  pushEnabled = !!r.data.pushEnabled;
  renderAttention();
  document.getElementById('pushToggleInput').checked = pushEnabled;
  document.getElementById('pushToggleStatus').textContent = pushStatusText(pushEnabled);
  renderPushMenuBtn();
}
async function togglePushSetting(enabled) {
  const statusEl = document.getElementById('pushToggleStatus');
  statusEl.textContent = 'Speichere…';
  const r = await apiFetch('/api/admin/settings', { method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ pushEnabled: enabled }) });
  if (!r?.ok) { statusEl.textContent = 'Fehler beim Speichern. Bitte erneut versuchen.'; loadPushSetting(); return; }
  pushEnabled = enabled;
  renderAttention();
  statusEl.textContent = pushStatusText(enabled);
  renderPushMenuBtn();
}

// ===== OFFLINE-HINWEIS =====
function initOfflineBanner() {
  const banner = document.getElementById('offlineBanner');
  if (!banner) return;
  const update = () => banner.classList.toggle('hidden', navigator.onLine);
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
}

// ===== EMPLOYEES =====
// Programme, die einzelnen Mitarbeitern freigegeben werden können (Schlüssel wie im Server).
const EMPLOYEE_PROGRAMS = [
  { key: 'karten', title: 'Kartengenerator', text: 'Speisen- und Getränkekarten aus Rentman erstellen. Zeigt alle anstehenden Rentman-Projekte.' },
  { key: 'catering', title: 'Catering-Kalkulator', text: 'Enthält Einkaufspreise und Kalkulationen. Das Catering-Passwort gilt weiterhin.' },
  { key: 'einsatz', title: 'Einsätze in der App (Test)', text: 'Verfügbarkeitsanfragen, Einteilung und Absagen in der App statt in der Rentman-App. Erst nur für Testpersonen.' },
];
let employeesById = {};
let empData = [];          // Konten aus /api/admin/employees
let personalById = null;   // Stand der Personalakte je Mitarbeiter (nur mit Freigabe „Personal“), sonst null
let empOnlyHints = false;  // „Nur mit Hinweisen“ (nur mit Freigabe)

// Mitarbeiterliste öffnen; onlyHints filtert gleich auf Personen mit offenen Punkten der Personalakte.
function openEmployees(onlyHints) {
  empOnlyHints = !!onlyHints && mayUse('personal');
  const search = document.getElementById('empSearch');
  if (search) search.value = '';
  showTab('employees');
}

async function loadEmployees() {
  const [r, pers] = await Promise.all([apiFetch('/api/admin/employees'), mayUse('personal') ? apiFetch('/api/admin/personal') : null]);
  document.getElementById('empLoading').classList.add('hidden');
  const list = document.getElementById('employeeList');
  if (!r?.ok) {
    list.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text-tertiary);font-size:14px;">Die Mitarbeiter konnten nicht geladen werden. Bitte die Seite neu laden.</div>';
    return;
  }
  empData = r.data;
  employeesById = Object.fromEntries(r.data.map(e => [e.id, e]));
  personalById = pers?.ok ? Object.fromEntries([...pers.data.active, ...pers.data.former].map(p => [p.id, p])) : null;
  document.getElementById('empHintsWrap').innerHTML = personalById
    ? `<label class="check-row"><input type="checkbox" id="empOnlyHints" ${empOnlyHints ? 'checked' : ''} onchange="empOnlyHints = this.checked; renderEmployees()"> Nur mit Hinweisen</label>` : '';
  renderEmployees();
}

// Stand der Personalakte als Schild: schlimmster Hinweis (fehlt rot, bald fällig gold) oder vollständig (grün).
// Stand der Akte in der Liste: vollständig oder jeder fehlende Punkt einzeln (rot fehlt, gold zu tun).
// Hat die Person Anschrift, Telefon oder E-Mail selbst geändert, steht davor „Angaben geändert“ (gold), bis ein Admin
// in der Akte „Gesehen“ drückt.
function akteChip(p) {
  if (!p) return '';
  const changed = p.selfChange ? statusChip('todo', 'Angaben geändert') : '';
  if (!p.hints.length) return changed ? `<span class="emp-hints">${changed}${statusChip('done', 'Akte vollständig')}</span>` : statusChip('done', 'Akte vollständig');
  return `<span class="emp-hints">${changed}${p.hints.map(h => statusChip(h.level === 'open' ? 'open' : 'todo', h.text)).join('')}</span>`;
}
const euroCents = cents => (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
function licenseText(p) {
  if (p.license_has === true) return 'Ja' + (p.licenseClasses.length ? ', ' + p.licenseClasses.join(', ') : '');
  if (p.license_has === false) return 'Nein';
  return '<span class="emp-muted">Keine Angabe</span>';
}

function renderEmployees() {
  const list = document.getElementById('employeeList');
  const q = (document.getElementById('empSearch').value || '').trim().toLowerCase();
  const matches = e => !q || e.full_name.toLowerCase().includes(q) || e.username.toLowerCase().includes(q);
  renderFormer(empData.filter(e => e.left_at && matches(e)));
  const allActive = empData.filter(e => !e.left_at);
  const active = allActive.filter(e => matches(e)
    && (!empOnlyHints || !personalById || (personalById[e.id] && personalById[e.id].hints.length)));
  if (!active.length) {
    const text = !allActive.length ? 'Noch keine Zugänge angelegt.' : empOnlyHints && !q ? 'Keine Personalakte mit offenen Punkten.' : 'Niemand passt zur Suche.';
    list.innerHTML = `<div style="padding:24px;text-align:center;color:var(--text-tertiary);font-size:14px;">${text}</div>`;
    return;
  }
  // Am PC eine Tabelle (Spaltenköpfe in .emp-head), am Handy je Wert eine kleine Beschriftung (.emp-label).
  // Mit Freigabe Personal: Stundenlohn, Führerschein, Stand der Akte und Anmeldung; Überstunden und Programme
  // pflegt man dann in der Akte. Ohne Freigabe bleibt die Liste wie bisher (Überstunden, Programme, Anmeldung).
  const withAkte = !!personalById;
  list.classList.toggle('emp-with-akte', withAkte);
  const head = withAkte
    ? '<div class="emp-head" aria-hidden="true"><span>Name</span><span>Stundenlohn</span><span>Führerschein</span><span>Personalakte</span><span>Anmeldung</span><span></span></div>'
    : '<div class="emp-head" aria-hidden="true"><span>Name</span><span>Überstunden</span><span>Programme</span><span>Anmeldung</span><span></span></div>';
  // Admins stehen oben (Reihenfolge vom Server): kein Überstundenkonto, alle Programme, das eigene Konto ohne Löschen.
  list.innerHTML = head + active.map(emp => {
    const isAdmin = emp.role === 'admin';
    const initials = emp.full_name.split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
    const hasOvertime = emp.overtime_hours !== null && emp.overtime_hours !== undefined;
    const overtimeText = isAdmin ? 'Kein Konto' : hasOvertime ? formatOvertimeHours(emp.overtime_hours) + ' Std.' : 'Nicht erfasst';
    const titles = (list, keys) => keys.map(k => (list.find(p => p.key === k) || { title: k }).title);
    const programs = !isAdmin ? titles(EMPLOYEE_PROGRAMS, emp.programs || []).sort((a, b) => a.localeCompare(b, 'de'))
      : ['Admin', ...((emp.programs || []).length === ADMIN_PROGRAMS.length ? ['Alle Programme'] : titles(ADMIN_PROGRAMS, emp.programs || []))];
    // Andere Admin-Konten bearbeitet nur, wer Admins verwaltet; das eigene Konto immer (Name).
    const mayEdit = !isAdmin || emp.self || manageAdmins;
    const login = employeeLoginStatus(emp);
    const name = escHtml(JSON.stringify(emp.full_name));
    const who = escHtml(emp.full_name);
    const akte = !isAdmin && personalById ? personalById[emp.id] : null;
    const programChips = programs.length ? programs.map(t => `<span class="emp-chip">${escHtml(t)}</span>`).join('') : '<span class="emp-muted">Keine</span>';
    return `<div class="employee-row${akte ? ' emp-row-akte' : ''}"${akte ? ` data-akte="${emp.id}"` : ''}>
      <div class="emp-person">
        <div class="employee-avatar" aria-hidden="true">${escHtml(initials)}</div>
        <div class="employee-info">
          ${akte ? `<a class="employee-name emp-akte-link" href="/personal.html#${emp.id}">${escHtml(emp.full_name)}</a>`
            : `<div class="employee-name">${escHtml(emp.full_name)}</div>`}
          <div class="employee-username">@${escHtml(emp.username)}${emp.self ? ' (du)' : ''}</div>
        </div>
      </div>
      ${withAkte ? `
      <div class="emp-cell${akte ? '' : ' emp-cell-empty'}" data-col="wage"><span class="emp-label">Stundenlohn</span><span class="emp-value num">${akte ? (akte.wage != null ? euroCents(akte.wage) : '<span class="emp-muted">Kein Lohn</span>') : ''}</span></div>
      <div class="emp-cell${akte ? '' : ' emp-cell-empty'}" data-col="license"><span class="emp-label">Führerschein</span><span class="emp-value">${akte ? licenseText(akte) : ''}</span></div>
      ${akte ? `<div class="emp-cell" data-col="akte"><span class="emp-label">Personalakte</span><span class="emp-value">${akteChip(akte)}</span></div>`
        : `<div class="emp-cell" data-col="programs"><span class="emp-label">Programme</span><span class="emp-value">${programChips}</span></div>`}`
      : `
      <div class="emp-cell" data-col="overtime"><span class="emp-label">Überstunden</span><span class="emp-value${hasOvertime && !isAdmin ? '' : ' emp-muted'}">${overtimeText}</span></div>
      <div class="emp-cell" data-col="programs"><span class="emp-label">Programme</span><span class="emp-value">${programChips}</span></div>`}
      <div class="emp-cell" data-col="login"><span class="emp-label">Anmeldung</span><span class="emp-stack"><span class="emp-value emp-${login.tone}">${login.text}</span>${emp.last_login_at
        ? `<span class="emp-value emp-push${emp.push || isAdmin ? '' : ' emp-push-off'}">Benachrichtigungen ${emp.push ? 'an' : 'aus'}</span>` : ''}</span></div>
      <div class="emp-actions">
        ${isAdmin || withAkte ? '' : `<button class="btn btn-secondary btn-sm" title="Überstunden bearbeiten" aria-label="Überstunden: ${who}" onclick="openOvertimeModal(${emp.id},${name},${hasOvertime ? emp.overtime_hours : 0})">${icon('clock',16)}</button>`}
        ${mayEdit ? `<button class="btn btn-secondary btn-sm" title="Bearbeiten" aria-label="Bearbeiten: ${who}" onclick="openEditEmpModal(${emp.id},${name})">${icon('edit',16)}</button>` : ''}
        ${!isAdmin ? `<button class="btn btn-secondary btn-sm" title="Ausgeschieden" aria-label="Ausgeschieden: ${who}" onclick="openLeaveModal(${emp.id})">${icon('logOut',16)}</button>`
          : emp.self || !mayEdit ? '' : `<button class="btn btn-danger btn-sm" title="Zugang löschen" aria-label="Löschen: ${who}" onclick="deleteEmployee(${emp.id},${name})">${icon('trash',16)}</button>`}
      </div>
    </div>`;
  }).join('');
}

// Ehemalige (ausgeschieden): eingeklappt unter der Liste, nur Name und Datum. Wieder aktivieren darf jeder Admin,
// endgültig löschen (samt Personalakte) nur der Inhaber.
const deDate = iso => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
// Mit Freigabe Personal öffnet ein Tipp irgendwo in der Zeile die Akte; Knöpfe und Links in der Zeile
// tun weiter nur ihre eigene Sache, markierter Text bleibt markierbar. Der Name bleibt der Link für die Tastatur.
document.addEventListener('click', e => {
  const row = e.target.closest('.emp-row-akte');
  if (!row || e.target.closest('a, button, input, label, select, textarea, summary')) return;
  if (String(window.getSelection && window.getSelection() || '')) return;
  location.href = '/personal.html#' + row.dataset.akte;
});

function renderFormer(list) {
  const box = document.getElementById('formerList');
  if (!list.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<details class="former"><summary class="section-title former-sum">Ehemalige (${list.length})</summary>
    <div class="row-list">${list.map(emp => {
      const name = escHtml(JSON.stringify(emp.full_name));
      const akte = personalById && personalById[emp.id];
      const nameHtml = akte
        ? `<a class="employee-name emp-akte-link" href="/personal.html#${emp.id}">${escHtml(emp.full_name)}</a>` : `<div class="employee-name">${escHtml(emp.full_name)}</div>`;
      return `<div class="list-row former-row${akte ? ' emp-row-akte' : ''}"${akte ? ` data-akte="${emp.id}"` : ''}><div style="flex:1;min-width:0;">${nameHtml}
        <div class="employee-username">Ausgeschieden am ${escHtml(deDate(emp.left_at))}</div></div>
        <div class="emp-actions"><button class="btn btn-secondary btn-sm" onclick="reactivateEmployee(${emp.id})">Wieder aktivieren</button>
        ${manageAdmins ? `<button class="btn btn-danger btn-sm" aria-label="Endgültig löschen: ${escHtml(emp.full_name)}" onclick="deleteEmployee(${emp.id},${name})">Endgültig löschen</button>` : ''}</div></div>`;
    }).join('')}</div></details>`;
}

let leavingId = null;
function openLeaveModal(id) {
  leavingId = id;
  const emp = employeesById[id] || {};
  document.getElementById('leaveText').textContent = `${emp.full_name || ''} kann sich danach nicht mehr anmelden. Die Personalakte bleibt erhalten.`;
  document.getElementById('leaveDate').value = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
  document.getElementById('leaveError').classList.add('hidden');
  document.getElementById('leaveModal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}
function closeLeaveModal() { document.getElementById('leaveModal').classList.add('hidden'); document.body.style.overflow = ''; leavingId = null; }
async function saveLeave() {
  const errEl = document.getElementById('leaveError'); errEl.classList.add('hidden');
  const r = await apiFetch(`/api/admin/employees/${leavingId}/leave`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: document.getElementById('leaveDate').value }) });
  if (!r?.ok) { errEl.textContent = r?.data?.error || 'Das hat nicht geklappt.'; errEl.classList.remove('hidden'); return; }
  closeLeaveModal(); loadEmployees();
}
async function reactivateEmployee(id) {
  const r = await apiFetch(`/api/admin/employees/${id}/reactivate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  if (r?.ok) loadEmployees(); else alert(r?.data?.error || 'Das hat nicht geklappt.');
}

// Anmeldestatus in der Mitarbeiterliste: offene Einladung, abgelaufener Link oder letzte Anmeldung.
// tone: ok (meldet sich an), wait (muss noch etwas tun), danger (Admin muss handeln).
function employeeLoginStatus(emp) {   // Startpasswort: muss beim nächsten Login ein eigenes setzen
  const day = d => new Date(d.replace(' ', 'T') + 'Z').toLocaleDateString('de-DE');
  if (emp.invite_expires_at) return { tone: 'wait', text: `Einladung offen bis ${day(emp.invite_expires_at)}` };
  if (!emp.password_set) return { tone: 'danger', text: 'Link abgelaufen, bitte Passwort zurücksetzen' };
  if (emp.must_change_password) return { tone: 'wait', text: 'Startpasswort, noch nicht geändert' };
  return emp.last_login_at ? { tone: 'ok', text: 'Zuletzt angemeldet: ' + day(emp.last_login_at) } : { tone: 'wait', text: 'Noch nie angemeldet' };
}

function formatOvertimeHours(hours) {
  const sign = hours > 0 ? '+' : '';
  return sign + Number(hours).toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

let editingOvertimeId = null;
function openOvertimeModal(id, name, currentHours) {
  editingOvertimeId = id;
  document.getElementById('overtimeEmpName').textContent = name;
  document.getElementById('overtimeHours').value = currentHours || 0;
  document.getElementById('overtimeNote').value = '';
  document.getElementById('overtimeError').classList.add('hidden');
  document.getElementById('overtimeModal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}
function closeOvertimeModal() { document.getElementById('overtimeModal').classList.add('hidden'); document.body.style.overflow = ''; editingOvertimeId = null; }

async function saveOvertime() {
  const errEl = document.getElementById('overtimeError'); errEl.classList.add('hidden');
  const hours = parseFloat(document.getElementById('overtimeHours').value);
  const note = document.getElementById('overtimeNote').value.trim();
  if (!Number.isFinite(hours)) { errEl.textContent = 'Bitte eine gültige Zahl eingeben.'; errEl.classList.remove('hidden'); return; }
  const r = await apiFetch(`/api/admin/employees/${editingOvertimeId}/overtime`, { method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ hours, note }) });
  if (!r?.ok) { errEl.textContent = r?.data?.error || 'Fehler beim Speichern'; errEl.classList.remove('hidden'); return; }
  closeOvertimeModal(); loadEmployees();
}

// Schalter je Programm (Mitarbeiter-Freigaben und Admin-Freigaben sehen gleich aus).
function programSwitches(list, granted) {
  return list.map(p => `
    <label style="display:flex;align-items:center;gap:12px;padding:8px 0;cursor:pointer;text-transform:none;letter-spacing:normal;">
      <span style="flex:1;min-width:0;"><span style="display:block;font-size:14px;font-weight:600;color:var(--text);">${escHtml(p.title)}</span>
      <span style="display:block;font-size:12px;color:var(--text-secondary);font-weight:400;">${escHtml(p.text)}</span></span>
      <span class="switch"><input type="checkbox" data-program="${p.key}" ${granted.includes(p.key) ? 'checked' : ''}><span class="switch-slider"></span></span>
    </label>`).join('');
}
const checkedPrograms = sel => [...document.querySelectorAll(`${sel} input[data-program]:checked`)].map(i => i.dataset.program);
function toggleNewAdminPrograms() {
  const admin = document.querySelector('input[name="newRole"]:checked').value === 'admin';
  document.getElementById('newAdminPrograms').classList.toggle('hidden', !admin);
  document.getElementById('newIsNewGroup').classList.toggle('hidden', admin);
}

function openNewEmpModal() {
  ['newName','newUsername'].forEach(id => document.getElementById(id).value = '');
  document.querySelector('input[name="newRole"][value="employee"]').checked = true;
  document.querySelectorAll('input[name="newIsNew"]').forEach(i => { i.checked = false; });
  document.getElementById('newRoleGroup').classList.toggle('hidden', !manageAdmins);
  // Vorausgewählt alles außer Personal (Personalakten gibt der Inhaber nur bewusst frei).
  document.getElementById('newAdminProgramList').innerHTML = programSwitches(ADMIN_PROGRAMS, ADMIN_PROGRAMS.map(p => p.key).filter(k => k !== 'personal'));
  toggleNewAdminPrograms();
  document.getElementById('newEmpError').classList.add('hidden');
  document.getElementById('newEmpModal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}
function closeNewEmpModal() { document.getElementById('newEmpModal').classList.add('hidden'); document.body.style.overflow = ''; }

async function createEmployee() {
  const errEl = document.getElementById('newEmpError'); errEl.classList.add('hidden');
  const body = {
    full_name: document.getElementById('newName').value.trim(),
    username: document.getElementById('newUsername').value.trim(),
    role: document.querySelector('input[name="newRole"]:checked').value
  };
  if (body.role === 'admin') body.programs = checkedPrograms('#newAdminProgramList');
  else {
    const isNew = document.querySelector('input[name="newIsNew"]:checked');
    if (!isNew) { errEl.textContent = 'Bitte wählen: Neu im Team oder Schon länger dabei.'; errEl.classList.remove('hidden'); return; }
    body.is_new = isNew.value === 'yes';
  }
  if (!body.full_name || !body.username) { errEl.textContent='Name und Benutzername ausfüllen.'; errEl.classList.remove('hidden'); return; }
  const r = await apiFetch('/api/admin/employees', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
  if (!r) return;
  if (!r.ok) { errEl.textContent=r.data.error||'Fehler'; errEl.classList.remove('hidden'); return; }
  closeNewEmpModal(); if (currentTab === 'home') loadHome(); else loadEmployees();
  openInviteModal(body.full_name, body.username, r.data.invite, false);
}

// ===== EINLADUNGSLINK =====
let inviteMessage = '';
function openInviteModal(name, username, invite, reset) {
  const link = `${location.origin}/passwort.html#${invite.token}`;
  const first = name.split(' ')[0];
  inviteMessage = reset
    ? `Hallo ${first}, dein Passwort für die App von Munich Flavour wurde zurückgesetzt. Dein Benutzername ist ${username}. Über diesen Link vergibst du ein neues (gilt 7 Tage): ${link}`
    : `Hallo ${first}, hier ist dein Zugang zur App von Munich Flavour. Dein Benutzername ist ${username}. Tipp auf den Link, er führt dich in wenigen Minuten durch die Einrichtung: Passwort vergeben, App aufs Handy, anmelden (gilt 7 Tage): ${link}`;
  document.getElementById('inviteTitle').textContent = reset ? 'Neuer Link zum Passwort vergeben' : 'Einladungslink';
  document.getElementById('inviteText').textContent = `Schick diesen Link an ${name}. Benutzername: ${username}.`;
  document.getElementById('inviteLink').value = link;
  document.getElementById('inviteWhatsapp').href = 'https://wa.me/?text=' + encodeURIComponent(inviteMessage);
  document.getElementById('inviteShare').classList.toggle('hidden', !navigator.share);
  document.getElementById('inviteCopy').textContent = 'Link kopieren';
  document.getElementById('inviteModal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}
function closeInviteModal() { document.getElementById('inviteModal').classList.add('hidden'); document.body.style.overflow = ''; inviteMessage = ''; }
async function shareInvite() {
  try { await navigator.share({ text: inviteMessage }); } catch { /* abgebrochen */ }
}
async function copyInvite() {
  const btn = document.getElementById('inviteCopy');
  try { await navigator.clipboard.writeText(inviteMessage); }
  catch { const f = document.getElementById('inviteLink'); f.select(); document.execCommand('copy'); }
  btn.textContent = 'Kopiert';
}

async function resetEmployeePassword() {
  const emp = employeesById[editingEmpId];
  if (!emp) return;
  if (!confirm(`Passwort von „${emp.full_name}" zurücksetzen? Das bisherige Passwort gilt dann nicht mehr.`)) return;
  const errEl = document.getElementById('editEmpError'); errEl.classList.add('hidden');
  const r = await apiFetch(`/api/admin/employees/${editingEmpId}/reset`, { method:'POST' });
  if (!r?.ok) { errEl.textContent = r?.data?.error || 'Zurücksetzen fehlgeschlagen'; errEl.classList.remove('hidden'); return; }
  closeEditEmpModal(); loadEmployees();
  openInviteModal(emp.full_name, emp.username, r.data.invite, true);
}

function openEditEmpModal(id, name) {
  editingEmpId = id;
  const emp = employeesById[id] || {};
  const isAdmin = emp.role === 'admin';
  document.getElementById('editEmpTitle').textContent = isAdmin ? 'Admin bearbeiten' : 'Mitarbeiter bearbeiten';
  // Mit Freigabe Personal stehen die Programme eines Mitarbeiters in seiner Akte.
  document.getElementById('editProgramsGroup').classList.toggle('hidden', isAdmin || !!personalById);
  // Admin-Freigaben schaltet nur, wer Admins verwaltet; der Inhaber selbst (owner) sieht immer alles.
  const adminSwitches = isAdmin && manageAdmins && !emp.owner;
  document.getElementById('editAdminProgramsGroup').classList.toggle('hidden', !adminSwitches);
  document.getElementById('editAdminPrograms').innerHTML = adminSwitches ? programSwitches(ADMIN_PROGRAMS, emp.programs || []) : '';
  document.getElementById('resetPwGroup').classList.toggle('hidden', !!emp.self);     // eigenes Passwort: "Mein Passwort"
  document.getElementById('editName').value = name;
  document.getElementById('editEmpError').classList.add('hidden');
  const granted = emp.programs || [];
  document.getElementById('editPrograms').innerHTML = isAdmin ? '' : programSwitches(EMPLOYEE_PROGRAMS, granted);
  document.getElementById('editEmpModal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}
function closeEditEmpModal() { document.getElementById('editEmpModal').classList.add('hidden'); document.body.style.overflow = ''; editingEmpId = null; }

async function saveEmployee() {
  const errEl = document.getElementById('editEmpError'); errEl.classList.add('hidden');
  const body = { full_name: document.getElementById('editName').value.trim() };
  if (!body.full_name) { errEl.textContent='Name erforderlich.'; errEl.classList.remove('hidden'); return; }
  const r = await apiFetch(`/api/admin/employees/${editingEmpId}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if (!r?.ok) { errEl.textContent=r?.data?.error||'Fehler'; errEl.classList.remove('hidden'); return; }
  // Mitarbeiter: Programme aus editPrograms. Admins: nur wenn die Admin-Schalter offen sind.
  const isAdmin = employeesById[editingEmpId]?.role === 'admin';
  const adminSwitches = !document.getElementById('editAdminProgramsGroup').classList.contains('hidden');
  const empSwitches = !document.getElementById('editProgramsGroup').classList.contains('hidden');
  if (isAdmin ? adminSwitches : empSwitches) {
    const programs = checkedPrograms(isAdmin ? '#editAdminPrograms' : '#editPrograms');
    const rp = await apiFetch(`/api/admin/employees/${editingEmpId}/programs`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({ programs })});
    if (!rp?.ok) { errEl.textContent=rp?.data?.error||'Freigaben konnten nicht gespeichert werden.'; errEl.classList.remove('hidden'); return; }
  }
  closeEditEmpModal(); loadEmployees();
}

async function deleteEmployee(id, name) {
  const admin = employeesById[id]?.role === 'admin';
  if (!confirm(admin ? `Admin-Zugang „${name}" wirklich löschen? Die Person kann sich danach nicht mehr anmelden.`
    : `„${name}" endgültig löschen? Die Personalakte mit allen Unterlagen ist danach weg.`)) return;
  const r = await apiFetch(`/api/admin/employees/${id}`, { method:'DELETE' });
  if (r?.ok) loadEmployees(); else alert(r?.data?.error || 'Fehler beim Löschen');
}

// ===== EIGENES PASSWORT =====
function openPasswordModal() {
  ['pwCurrent','pwNew','pwRepeat'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('pwError').classList.add('hidden');
  document.getElementById('passwordModal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  document.getElementById('pwCurrent').focus();
}
function closePasswordModal() { document.getElementById('passwordModal').classList.add('hidden'); document.body.style.overflow = ''; }
async function saveOwnPassword() {
  const errEl = document.getElementById('pwError'); errEl.classList.add('hidden');
  const current = document.getElementById('pwCurrent').value;
  const password = document.getElementById('pwNew').value;
  if (password !== document.getElementById('pwRepeat').value) { errEl.textContent = 'Die beiden neuen Passwörter sind nicht gleich.'; errEl.classList.remove('hidden'); return; }
  const res = await fetch('/api/me/password', { method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ current, password }) }).catch(() => null);
  if (!res) { errEl.textContent = 'Keine Verbindung. Bitte erneut versuchen.'; errEl.classList.remove('hidden'); return; }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { errEl.textContent = data.error || 'Fehler beim Speichern'; errEl.classList.remove('hidden'); return; }
  closePasswordModal();
  document.getElementById('weakPasswordBanner').classList.add('hidden');
  alert('Passwort geändert.');
}

// ===== DOCUMENTS =====
async function loadDocuments() {
  const r = await apiFetch('/api/documents');
  if (!r) return;
  docData = r.data;
  renderDocTree();
}

function renderDocTree() {
  const container = document.getElementById('docTree');
  container.innerHTML = '';
  const rootFolders = docData.folders.filter(f=>!f.parent_id);
  const rootDocs = docData.documents.filter(d=>!d.folder_id);
  if (!rootFolders.length && !rootDocs.length) {
    container.innerHTML = '<div style="text-align:center;padding:32px;color:var(--text-tertiary);font-size:14px;">Noch keine Dokumente. Ordner oder Datei hinzufügen.</div>';
    return;
  }
  rootFolders.forEach(f => container.appendChild(renderFolder(f)));
  if (rootDocs.length) { const s=document.createElement('div'); rootDocs.forEach(d=>s.appendChild(renderDocItem(d))); container.appendChild(s); }
}

// Aufgeklappte Ordner bleiben nach Hochladen, Umbenennen usw. offen.
const openFolders = new Set();
function renderFolder(folder) {
  const children = docData.folders.filter(f=>f.parent_id===folder.id);
  const docs = docData.documents.filter(d=>d.folder_id===folder.id);
  const node = document.createElement('div'); node.className='folder-node';
  const header = document.createElement('div'); header.className='folder-header';
  header.innerHTML=`<div class="folder-top">
      <span class="folder-icon">${icon('folder')}</span>
      <span class="folder-name">${escHtml(folder.name)}</span>
      <span class="folder-chevron">${icon('chevronDown',16)}</span>
    </div>
    <div class="folder-actions" onclick="event.stopPropagation()">
      <button class="btn btn-secondary btn-sm" title="Ordner umbenennen" onclick="openFolderModal(${folder.parent_id||'null'},${folder.id})">${icon('edit',16)}</button>
      <button class="btn btn-secondary btn-sm" title="Unterordner hinzufügen" onclick="openFolderModal(${folder.id})">${icon('folderPlus',16)}</button>
      <button class="btn btn-primary btn-sm" title="Datei hochladen" onclick="openUploadModal(${folder.id})">${icon('filePlus',16)}</button>
      <button class="btn btn-danger btn-sm" title="Ordner löschen" onclick="deleteFolder(${folder.id},${escHtml(JSON.stringify(folder.name))})">${icon('trash',16)}</button>
    </div>`;
  const childrenEl = document.createElement('div'); childrenEl.className='folder-children';
  children.forEach(c=>childrenEl.appendChild(renderFolder(c)));
  docs.forEach(d=>childrenEl.appendChild(renderDocItem(d)));
  const apply = () => {
    const open = openFolders.has(folder.id);
    childrenEl.style.display = open ? '' : 'none';
    header.querySelector('.folder-chevron').style.transform = open ? 'rotate(180deg)' : '';
  };
  apply();
  header.addEventListener('click', () => {
    if (openFolders.has(folder.id)) openFolders.delete(folder.id); else openFolders.add(folder.id);
    apply();
  });
  node.appendChild(header); node.appendChild(childrenEl); return node;
}

function renderDocItem(doc) {
  const row=document.createElement('div'); row.className='doc-row';
  const badge = isNew(doc.uploaded_at) ? '<span class="badge-new">Neu</span>' : '';
  const date = new Date(doc.uploaded_at+'Z').toLocaleDateString('de-DE');
  row.innerHTML=`<a href="/view.html?id=${doc.id}&name=${encodeURIComponent(doc.original_name)}" class="doc-item" title="Ansehen">
      <span class="doc-icon">${icon('file')}</span>
      <span class="doc-info">
        <span class="doc-title-row"><span class="doc-name" title="${escHtml(doc.original_name)}">${escHtml(doc.original_name)}</span>${badge}</span>
        ${doc.description?`<span class="doc-desc" title="${escHtml(doc.description)}">${escHtml(doc.description)}</span>`:''}
        <span class="doc-date">${date}</span>
      </span>
    </a>
    <button class="btn btn-secondary btn-sm doc-delete" title="Bearbeiten oder verschieben" onclick="openEditDocModal(${doc.id})">${icon('edit',16)}</button>
    <button class="btn btn-danger btn-sm doc-delete" title="Löschen" onclick="deleteDocument(${doc.id},${escHtml(JSON.stringify(doc.original_name))})">${icon('trash',16)}</button>`;
  return row;
}

// ===== SUCHE (Dateiname + Beschreibung) =====
function onAdminSearch(val) {
  const clear = document.getElementById('adminSearchClear');
  if (!val.trim()) { clearAdminSearch(); return; }
  clear.classList.remove('hidden');
  const q = val.trim().toLowerCase();
  const results = docData.documents.filter(d =>
    d.original_name.toLowerCase().includes(q) || (d.description||'').toLowerCase().includes(q)
  );
  document.getElementById('docTree').classList.add('hidden');
  const resEl = document.getElementById('adminSearchResults');
  resEl.classList.remove('hidden');
  resEl.innerHTML = '';
  if (!results.length) {
    resEl.innerHTML = '<div style="text-align:center;padding:32px;color:var(--text-tertiary);font-size:14px;">Keine Dokumente gefunden.</div>';
  } else {
    results.forEach(d => resEl.appendChild(renderDocItem(d)));
  }
}
function clearAdminSearch() {
  document.getElementById('adminSearchInput').value = '';
  document.getElementById('adminSearchClear').classList.add('hidden');
  document.getElementById('adminSearchResults').classList.add('hidden');
  document.getElementById('adminSearchResults').innerHTML = '';
  document.getElementById('docTree').classList.remove('hidden');
}

// ===== FOLDER MODAL =====
function openFolderModal(parentId, editId) {
  editingFolderId=editId||null; uploadFolderId=parentId;
  document.getElementById('folderModalTitle').textContent=editId?'Ordner umbenennen':'Neuer Ordner';
  document.getElementById('folderError').classList.add('hidden');
  document.getElementById('folderName').value=editId?(docData.folders.find(f=>f.id===editId)?.name||''):'';
  document.getElementById('folderModal').classList.remove('hidden'); document.body.style.overflow='hidden';
}
function closeFolderModal() { document.getElementById('folderModal').classList.add('hidden'); document.body.style.overflow=''; editingFolderId=null; }
async function saveFolder() {
  const errEl=document.getElementById('folderError'); errEl.classList.add('hidden');
  const name=document.getElementById('folderName').value.trim();
  if (!name) { errEl.textContent='Name erforderlich.'; errEl.classList.remove('hidden'); return; }
  let r;
  if (editingFolderId) r=await apiFetch(`/api/admin/folders/${editingFolderId}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({name})});
  else r=await apiFetch('/api/admin/folders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,parent_id:uploadFolderId})});
  if (!r?.ok) { errEl.textContent=r?.data?.error||'Fehler'; errEl.classList.remove('hidden'); return; }
  closeFolderModal(); loadDocuments();
}
async function deleteFolder(id, name) {
  if (!confirm(`Ordner „${name}" und alle enthaltenen Dokumente löschen?`)) return;
  const r = await apiFetch(`/api/admin/folders/${id}`,{method:'DELETE'});
  if (!r?.ok) alert(r?.data?.error || 'Fehler beim Löschen');
  loadDocuments();
}

// ===== DOKUMENT BEARBEITEN =====
let editingDocId = null;
function fillFolderSelect(sel, selectedId) {
  sel.innerHTML = '<option value="">Kein Ordner (oberste Ebene)</option>';
  const addOpts = (folders, depth) => folders.forEach(f => {
    const opt = document.createElement('option'); opt.value = f.id;
    opt.textContent = '\u00a0\u00a0'.repeat(depth) + f.name;
    if (f.id === selectedId) opt.selected = true;
    sel.appendChild(opt);
    addOpts(docData.folders.filter(c => c.parent_id === f.id), depth + 1);
  });
  addOpts(docData.folders.filter(f => !f.parent_id), 0);
}
function openEditDocModal(id) {
  const doc = docData.documents.find(d => d.id === id);
  if (!doc) return;
  editingDocId = id;
  document.getElementById('editDocName').value = doc.original_name;
  document.getElementById('editDocDesc').value = doc.description || '';
  fillFolderSelect(document.getElementById('editDocFolder'), doc.folder_id);
  document.getElementById('editDocError').classList.add('hidden');
  document.getElementById('editDocModal').classList.remove('hidden'); document.body.style.overflow = 'hidden';
}
function closeEditDocModal() { document.getElementById('editDocModal').classList.add('hidden'); document.body.style.overflow = ''; editingDocId = null; }
async function saveDocument() {
  const errEl = document.getElementById('editDocError'); errEl.classList.add('hidden');
  const folder = document.getElementById('editDocFolder').value;
  const body = {
    original_name: document.getElementById('editDocName').value.trim(),
    description: document.getElementById('editDocDesc').value.trim(),
    folder_id: folder ? Number(folder) : null,
  };
  if (!body.original_name) { errEl.textContent = 'Name erforderlich.'; errEl.classList.remove('hidden'); return; }
  const r = await apiFetch(`/api/admin/documents/${editingDocId}`, { method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
  if (!r?.ok) { errEl.textContent = r?.data?.error || 'Fehler beim Speichern'; errEl.classList.remove('hidden'); return; }
  if (body.folder_id) openFolders.add(body.folder_id);
  closeEditDocModal(); loadDocuments();
}

// ===== UPLOAD MODAL =====
function openUploadModal(folderId) {
  uploadFolderId=folderId; selectedFiles=[];
  document.getElementById('adminFileName').innerHTML='';
  document.getElementById('adminFileInput').value='';
  document.getElementById('uploadDesc').value='';
  document.getElementById('uploadError').classList.add('hidden');
  document.getElementById('uploadConfirmBtn').disabled=false;
  document.getElementById('uploadConfirmBtn').textContent='Hochladen';
  fillFolderSelect(document.getElementById('uploadFolderSelect'), folderId);
  document.getElementById('uploadModal').classList.remove('hidden'); document.body.style.overflow='hidden';
}
function closeUploadModal() { document.getElementById('uploadModal').classList.add('hidden'); document.body.style.overflow=''; selectedFiles=[]; }
function setSelectedFiles(files) {
  selectedFiles = Array.from(files);
  const nameEl = document.getElementById('adminFileName');
  if (!selectedFiles.length) { nameEl.innerHTML=''; return; }
  nameEl.innerHTML = selectedFiles.length === 1
    ? escHtml(selectedFiles[0].name)
    : `${selectedFiles.length} Dateien ausgewählt:<br>` + selectedFiles.map(f=>escHtml(f.name)).join('<br>');
}
function onFileSelected(input) { setSelectedFiles(input.files); }
async function uploadDocument() {
  const errEl=document.getElementById('uploadError'); errEl.classList.add('hidden');
  if (!selectedFiles.length) { errEl.textContent='Bitte mindestens eine Datei auswählen.'; errEl.classList.remove('hidden'); return; }
  const btn=document.getElementById('uploadConfirmBtn'); btn.disabled=true; btn.innerHTML='<span class="spinner spinner-dark"></span>';
  const formData=new FormData();
  selectedFiles.forEach(f=>formData.append('files',f));
  const folderId=document.getElementById('uploadFolderSelect').value;
  if (folderId) formData.append('folder_id',folderId);
  formData.append('description',document.getElementById('uploadDesc').value);
  const res=await fetch('/api/admin/documents',{method:'POST',body:formData}).catch(()=>null);
  btn.disabled=false; btn.textContent='Hochladen';
  if (res && res.ok) { if (folderId) openFolders.add(Number(folderId)); closeUploadModal(); loadDocuments(); return; }
  const d = res ? await res.json().catch(()=>({})) : {};
  errEl.textContent = !res ? 'Keine Verbindung. Bitte erneut versuchen.'
    : res.status === 413 ? 'Die Datei ist zu groß (höchstens 50 MB).'
    : (d.error || `Hochladen fehlgeschlagen (Fehler ${res.status}).`);
  errEl.classList.remove('hidden');
}
async function deleteDocument(id,name) {
  if (!confirm(`„${name}" löschen?`)) return;
  const r = await apiFetch(`/api/admin/documents/${id}`,{method:'DELETE'});
  if (!r?.ok) alert(r?.data?.error || 'Fehler beim Löschen');
  loadDocuments();
}

// Drag & drop
const uploadZone=document.getElementById('adminUploadZone');
if (uploadZone) {
  uploadZone.addEventListener('dragover',e=>{e.preventDefault();uploadZone.classList.add('dragover');});
  uploadZone.addEventListener('dragleave',()=>uploadZone.classList.remove('dragover'));
  uploadZone.addEventListener('drop',e=>{e.preventDefault();uploadZone.classList.remove('dragover');if(e.dataTransfer.files.length) setSelectedFiles(e.dataTransfer.files);});
}

// Modal backdrop close
['newEmpModal','editEmpModal','folderModal','uploadModal','editCodeModal','passwordModal','editDocModal'].forEach(id=>{
  document.getElementById(id)?.addEventListener('click',e=>{if(e.target.id===id){
    if(id==='newEmpModal') closeNewEmpModal();
    else if(id==='editEmpModal') closeEditEmpModal();
    else if(id==='folderModal') closeFolderModal();
    else if(id==='uploadModal') closeUploadModal();
    else if(id==='editCodeModal') closeEditCodeModal();
    else if(id==='passwordModal') closePasswordModal();
    else if(id==='editDocModal') closeEditDocModal();
  }});
});

// ===== ANKÜNDIGUNGEN =====
async function loadAnnouncementsAdmin() {
  const [r] = await Promise.all([apiFetch('/api/admin/announcements'), docData.documents.length ? null : loadDocuments()]);
  fillAnnDocPick();
  if (!r) return;
  renderAnnouncementAdminList(r.data);
}

// Anhänge für die neue Ankündigung: hochgeladene Dateien (annFiles) und vorhandene Dokumente (annDocIds).
let annFiles = [], annDocIds = [];
function fillAnnDocPick() {
  const sel = document.getElementById('annDocPick');
  const folderName = new Map(docData.folders.map(f => [f.id, f.name]));
  const docs = [...docData.documents].sort((a, b) => a.original_name.localeCompare(b.original_name, 'de'));
  sel.innerHTML = '<option value="">Dokument aus dem Portal wählen</option>' + docs.map(d =>
    `<option value="${d.id}">${escHtml(d.original_name)}${folderName.get(d.folder_id) ? ' (' + escHtml(folderName.get(d.folder_id)) + ')' : ''}</option>`).join('');
}
function addAnnFiles(input) {
  annFiles.push(...input.files);
  input.value = '';
  renderAnnAttachments();
}
function addAnnDoc(sel) {
  const id = Number(sel.value);
  if (id && !annDocIds.includes(id)) annDocIds.push(id);
  sel.value = '';
  renderAnnAttachments();
}
function removeAnnAttachment(kind, i) {
  if (kind === 'file') annFiles.splice(i, 1); else annDocIds.splice(i, 1);
  renderAnnAttachments();
}
function renderAnnAttachments() {
  const docName = (id) => (docData.documents.find(d => d.id === id) || {}).original_name || 'Dokument';
  const chip = (name, kind, i) => `<span class="att">${icon('clip', 16)}<span>${escHtml(name)}</span>
    <button type="button" class="att-remove" title="Entfernen" aria-label="${escHtml(name)} entfernen" onclick="removeAnnAttachment('${kind}', ${i})">${icon('x', 14)}</button></span>`;
  document.getElementById('annAttList').innerHTML =
    annFiles.map((f, i) => chip(f.name, 'file', i)).join('') + annDocIds.map((id, i) => chip(docName(id), 'doc', i)).join('');
}
function renderAnnouncementAdminList(list) {
  const container = document.getElementById('announcementAdminList');
  if (!list.length) {
    container.innerHTML = '<div class="card" style="text-align:center;padding:24px;color:var(--text-tertiary);font-size:14px;">Noch keine Ankündigungen.</div>';
    return;
  }
  container.innerHTML = `<div class="card" style="padding:0;overflow:hidden;">${list.map(a => {
    const date = new Date(a.created_at+'Z').toLocaleDateString('de-DE');
    const confirmLine = a.requires_confirmation
      ? `<div class="announcement-admin-stats">${icon('eye',13)} ${a.seen}/${a.totalEmployees} gesehen · ✓ ${a.confirmed}/${a.totalEmployees} bestätigt</div>`
        + (a.missing && a.missing.length ? `<div class="announcement-admin-stats">Fehlt noch: ${a.missing.map(escHtml).join(', ')}</div>` : '')
      : `<div class="announcement-admin-stats">${icon('eye',13)} ${a.seen}/${a.totalEmployees} gesehen</div>`;
    return `<div class="announcement-admin-row">
      <div class="announcement-admin-content">
        <div style="font-weight:700;font-size:15px;">${escHtml(a.title)}</div>
        ${a.body ? `<div style="font-size:13px;color:var(--gray-dark);margin-top:2px;">${escHtml(a.body)}</div>` : ''}
        ${attachmentLinks(a.attachments)}
        <div style="font-size:12px;color:var(--text-tertiary);margin-top:4px;">${date}</div>
        ${confirmLine}
      </div>
      <button class="btn btn-danger btn-sm" onclick="deleteAnnouncement(${a.id})">${icon('trash',16)}</button>
    </div>`;
  }).join('')}</div>`;
}
async function createAnnouncement() {
  const errEl = document.getElementById('annError'); errEl.classList.add('hidden');
  const title = document.getElementById('annTitle').value.trim();
  const body = document.getElementById('annBody').value.trim();
  const requires_confirmation = document.getElementById('annRequiresConfirmation').checked;
  if (!title) { errEl.textContent = 'Titel erforderlich.'; errEl.classList.remove('hidden'); return; }
  const fd = new FormData();
  fd.append('title', title);
  fd.append('body', body);
  fd.append('requires_confirmation', requires_confirmation ? 'true' : 'false');
  fd.append('document_ids', JSON.stringify(annDocIds));
  annFiles.forEach(f => fd.append('files', f, f.name));
  const r = await apiFetch('/api/admin/announcements', { method:'POST', body: fd });
  if (!r?.ok) { errEl.textContent = r?.data?.error || 'Veröffentlichen hat nicht geklappt. Bitte prüfe die Internetverbindung und versuch es noch einmal.'; errEl.classList.remove('hidden'); return; }
  annFiles = []; annDocIds = []; renderAnnAttachments();
  document.getElementById('annTitle').value = '';
  document.getElementById('annBody').value = '';
  document.getElementById('annRequiresConfirmation').checked = false;
  loadAnnouncementsAdmin();
}
async function deleteAnnouncement(id) {
  if (!confirm('Ankündigung löschen?')) return;
  const r = await apiFetch(`/api/admin/announcements/${id}`, { method:'DELETE' });
  if (!r?.ok) {
    alert('Löschen hat nicht geklappt. Bitte prüfe die Internetverbindung und versuch es noch einmal.');
  }
  loadAnnouncementsAdmin();
}

// ===== CODES (Türen, WLAN, Schlösser, usw.) =====
let editingCodeId = null;
async function loadAccessCodes() {
  const r = await apiFetch('/api/access-codes');
  if (!r) return;
  renderAccessCodeAdminList(r.data);
}
function renderAccessCodeAdminList(list) {
  const container = document.getElementById('accessCodeAdminList');
  if (!list.length) {
    container.innerHTML = `<div class="card" style="text-align:center;padding:24px;color:var(--text-tertiary);font-size:14px;">Noch keine Codes angelegt.</div>`;
    return;
  }
  container.innerHTML = `<div class="card" style="padding:0;overflow:hidden;">${list.map(c => `
    <div class="announcement-admin-row">
      <span class="doc-icon" style="margin-right:12px;">${icon('key')}</span>
      <div class="announcement-admin-content">
        <div style="font-weight:700;font-size:15px;">${escHtml(c.label)}</div>
        <div style="font-family:ui-monospace,monospace;font-size:15px;margin-top:2px;letter-spacing:0.5px;">${escHtml(c.code)}</div>
        ${c.note ? `<div style="font-size:13px;color:var(--text-secondary);margin-top:2px;">${escHtml(c.note)}</div>` : ''}
      </div>
      <div style="display:flex;gap:8px;flex-shrink:0;">
        <button class="btn btn-secondary btn-sm" title="Bearbeiten" onclick="openEditCodeModal(${c.id},${escHtml(JSON.stringify(c.label))},${escHtml(JSON.stringify(c.code))},${escHtml(JSON.stringify(c.note||''))})">${icon('edit',16)}</button>
        <button class="btn btn-danger btn-sm" title="Löschen" onclick="deleteAccessCode(${c.id})">${icon('trash',16)}</button>
      </div>
    </div>`).join('')}</div>`;
}
async function createAccessCode() {
  const errEl = document.getElementById('codeError'); errEl.classList.add('hidden');
  const label = document.getElementById('codeLabel').value.trim();
  const code = document.getElementById('codeValue').value.trim();
  const note = document.getElementById('codeNote').value.trim();
  if (!label || !code) { errEl.textContent = 'Bezeichnung und Code erforderlich.'; errEl.classList.remove('hidden'); return; }
  const r = await apiFetch('/api/admin/access-codes', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ label, code, note }) });
  if (!r?.ok) { errEl.textContent = r?.data?.error || 'Fehler'; errEl.classList.remove('hidden'); return; }
  document.getElementById('codeLabel').value = '';
  document.getElementById('codeValue').value = '';
  document.getElementById('codeNote').value = '';
  loadAccessCodes();
}
function openEditCodeModal(id, label, code, note) {
  editingCodeId = id;
  document.getElementById('editCodeLabel').value = label;
  document.getElementById('editCodeValue').value = code;
  document.getElementById('editCodeNote').value = note || '';
  document.getElementById('editCodeError').classList.add('hidden');
  document.getElementById('editCodeModal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}
function closeEditCodeModal() { document.getElementById('editCodeModal').classList.add('hidden'); document.body.style.overflow = ''; editingCodeId = null; }
async function saveAccessCode() {
  const errEl = document.getElementById('editCodeError'); errEl.classList.add('hidden');
  const label = document.getElementById('editCodeLabel').value.trim();
  const code = document.getElementById('editCodeValue').value.trim();
  const note = document.getElementById('editCodeNote').value.trim();
  if (!label || !code) { errEl.textContent = 'Bezeichnung und Code erforderlich.'; errEl.classList.remove('hidden'); return; }
  const r = await apiFetch(`/api/admin/access-codes/${editingCodeId}`, { method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ label, code, note }) });
  if (!r?.ok) { errEl.textContent = r?.data?.error || 'Fehler'; errEl.classList.remove('hidden'); return; }
  closeEditCodeModal(); loadAccessCodes();
}
async function deleteAccessCode(id) {
  if (!confirm('Code löschen?')) return;
  const r = await apiFetch(`/api/admin/access-codes/${id}`, { method:'DELETE' });
  if (!r?.ok) alert(r?.data?.error || 'Fehler beim Löschen');
  loadAccessCodes();
}

// ===== PUSH =====
// Gehört das Browser-Abo zum aktuellen Schlüssel des Servers? Nach neuen Schlüsseln kämen sonst keine Mitteilungen an.
function sameServerKey(sub, key) {
  const old = sub.options && sub.options.applicationServerKey;
  if (!old) return false;
  const a = new Uint8Array(old), b = urlBase64ToUint8Array(key);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
// Eigene Benachrichtigungen auf diesem Gerät (Abo im Browser).
function ownPushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}
function setOwnPushState(on, text) {
  document.getElementById('ownPushInput').checked = on;
  document.getElementById('ownPushStatus').textContent = text;
}
async function initOwnPush() {
  const input = document.getElementById('ownPushInput');
  if (!ownPushSupported()) {
    input.disabled = true;
    setOwnPushState(false, 'Auf dem iPhone erst das Portal zum Home-Bildschirm hinzufügen.');
    return;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub && Notification.permission === 'granted') {
      const r = await fetch('/api/push/subscribe', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(sub.toJSON()) });
      setOwnPushState(r.ok, r.ok ? 'Du bekommst hier Benachrichtigungen.' : 'Nicht gespeichert. Bitte erneut einschalten.');
    } else if (Notification.permission === 'denied') {
      setOwnPushState(false, 'Im Browser blockiert. Bitte in den Einstellungen erlauben.');
    } else {
      setOwnPushState(false, 'Aus');
    }
  } catch (e) { setOwnPushState(false, 'Nicht verfügbar.'); input.disabled = true; }
}
async function toggleOwnPush(on) {
  const input = document.getElementById('ownPushInput');
  input.disabled = true;
  try {
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    if (!on) {
      if (existing) {
        await fetch('/api/push/subscribe', { method:'DELETE', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ endpoint: existing.endpoint }) });
        await existing.unsubscribe();
      }
      setOwnPushState(false, 'Aus');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      setOwnPushState(false, perm === 'denied' ? 'Im Browser blockiert. Bitte in den Einstellungen erlauben.' : 'Aus');
      return;
    }
    const { key } = await fetch('/api/push/vapid-public-key').then(r => r.json());
    let sub = existing;
    if (sub && !sameServerKey(sub, key)) {
      await fetch('/api/push/subscribe', { method:'DELETE', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
      await sub.unsubscribe();
      sub = null;
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
    const saved = await fetch('/api/push/subscribe', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(sub.toJSON()) });
    if (!saved.ok) throw new Error('Nicht gespeichert. Bitte erneut versuchen.');
    setOwnPushState(true, 'Du bekommst hier Benachrichtigungen.');
  } catch (err) {
    setOwnPushState(!on, `Fehler: ${err.message}`);
  } finally {
    input.disabled = false;
  }
}

// Begrüßung über dem Seitentitel der Startseite (nur Anzeige)
function setGreeting(fullName) {
  const first = String(fullName || '').trim().split(/\s+/)[0];
  document.getElementById('helloLine').textContent = first ? `Servus, ${first}.` : 'Servus.';
  document.getElementById('todayLine').textContent =
    new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
}

// Init
(async () => {
  const r = await apiFetch('/api/me');
  if (!r || r.data.role !== 'admin') { window.location.href = '/login.html'; return; }
  if (r.data.mustChangePassword) { location.replace('/neues-passwort.html'); return; }
  if (window.MFThemeMenu) MFThemeMenu.sync(r.data.theme);
  myPrograms = Array.isArray(r.data.programs) ? r.data.programs : [];
  manageAdmins = !!r.data.manageAdmins;
  setGreeting(r.data.full_name);
  document.getElementById('pwUser').value = r.data.username || '';
  document.getElementById('weakPasswordBanner').classList.toggle('hidden', !r.data.weakPassword);
  initOfflineBanner();
  renderPushMenuBtn();
  loadPushSetting();
  // Sprung aus der Push-Mitteilung oder vom Formular: #eventabschluss oder #eventabschluss=<Rentman-Projekt>
  const m = location.hash.match(/^#eventabschluss(?:=([^&]+))?$/);
  // Rückweg aus der Personalakte: #mitarbeiter (bzw. #mitarbeiter=hinweise gefiltert) öffnet die Mitarbeiterliste.
  const team = location.hash.match(/^#mitarbeiter(=hinweise)?$/);
  if (location.hash === '#verfuegbarkeiten') {
    history.replaceState(null, '', location.pathname + location.search);
    showTab('home');
    showTab('verfuegbarkeiten');
  } else if (team) {
    history.replaceState(null, '', location.pathname + location.search);
    showTab('home');
    openEmployees(!!team[1]);
  } else if (m) {
    eaOpenId = m[1] ? decodeURIComponent(m[1]) : null;
    history.replaceState(null, '', location.pathname + location.search);
    showTab('home');
    showTab('eventabschluss');
  } else showTab('home');
})();

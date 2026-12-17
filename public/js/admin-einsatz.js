'use strict';
// Admin: Verfügbarkeiten. Antworten auf Anfragen aus Rentman (Verfügbarkeit oder Planungsentwurf) je Projekt und Tag;
// nur für den Inhaber die Prüfung der Rentman-Verbindung (nur lesen).
// Nutzt apiFetch aus admin.js und escHtml, eaDay, eaTime, statusChip aus shared.js.

let eiData = null;
const eiOpen = new Set();   // aufgeklappte Projekte bleiben beim Neuzeichnen offen

async function loadVerfuegbarkeiten() {
  const r = await apiFetch('/api/admin/einsatz/uebersicht');
  const box = document.getElementById('eiContent');
  if (!r?.ok) { box.innerHTML = '<p class="ea-muted">Die Verfügbarkeiten konnten nicht geladen werden. Bitte die Seite neu laden.</p>'; return; }
  eiData = r.data;
  renderVerfuegbarkeiten();
}

const eiSpan = (start, end) => (eaIsoDay(start) === eaIsoDay(end) || Date.parse(end) - Date.parse(start) <= 86400000
  ? `${eaDay(start)}, ${eaTime(start)} bis ${eaTime(end)} Uhr` : `${eaDay(start)} ${eaTime(start)} bis ${eaDay(end)} ${eaTime(end)} Uhr`);
const eiCount = c => `${c.yes} ${c.yes === 1 ? 'kann' : 'können'}, ${c.no} nicht, ${c.open} offen`;

const EI_ANSWER = { yes: 'kann', no: 'kann nicht' };
function eiPerson(p, days) {
  const multi = days.length > 1;
  const ans = p.answers.map(a => {
    const text = a.answer ? EI_ANSWER[a.answer] : 'offen';
    const kind = a.answer === 'yes' ? 'done' : a.answer === 'no' ? 'none' : 'todo';
    return `${multi ? `<span class="ei-day">${escHtml(eaDay(days.find(d => d.day === a.day)?.start || a.day))}</span>` : ''}${statusChip(kind, text)}`;
  }).join(' ');
  // Ältere Antworten aus der Testphase stammen aus der App, alle neuen aus Rentman.
  const src = p.answers.some(a => a.source === 'app') ? 'in der App (Testphase)' : p.answers.some(a => a.source === 'rentman') ? 'in Rentman' : '';
  return `<div class="ei-person">
    <div class="ei-person-head"><span class="list-row-title">${escHtml(p.name)}</span><span class="ei-answers">${ans}</span></div>
    <div class="list-row-sub">${[src, p.at ? `${eaDay(p.at)} ${eaTime(p.at)}` : ''].filter(Boolean).map(escHtml).join(', ')}</div>
    ${p.note ? `<p class="ei-note-text">„${escHtml(p.note)}“</p>` : ''}
  </div>`;
}
function eiProject(g) {
  const title = g.name ? `${g.name}${g.number ? ` (${g.number})` : ''}` : 'Ohne Projekt';
  const sub = [eiSpan(g.start, g.end), g.fn, g.expiration ? `Antwort bis ${eaDay(g.expiration)} ${eaTime(g.expiration)} Uhr` : ''].filter(Boolean).join(', ');
  return `<details class="ei-project ea-fold" data-key="${escHtml(g.key)}"${eiOpen.has(g.key) ? ' open' : ''}>
    <summary><span class="list-row-info"><span class="list-row-title">${escHtml(title)}</span>
      <span class="list-row-sub">${escHtml(sub)}</span><span class="ei-total">${escHtml(eiCount(g.total))}</span></span></summary>
    ${g.days.length > 1 ? `<ul class="ei-days">${g.days.map(d => `<li><span class="ei-day">${escHtml(eaDay(d.start))}</span> ${escHtml(eiCount(d))}</li>`).join('')}</ul>` : ''}
    <div class="ei-people">${g.people.map(p => eiPerson(p, g.days)).join('')}</div>
  </details>`;
}

function renderVerfuegbarkeiten() {
  const d = eiData;
  document.getElementById('eiOwnerCheck').hidden = !d.owner;
  document.getElementById('eiContent').innerHTML = `
    <p class="ea-muted ei-intro">Wer auf eure Anfragen in Rentman (Verfügbarkeit oder Planungsentwurf) geantwortet hat, je Projekt und Tag. Die Mitarbeiter antworten in der Rentman-App, die Übersicht liest alle 5 Minuten nach. Einplanen macht ihr weiter im Crewplaner.</p>
    <section class="home-block" aria-labelledby="eiAskHead">
      <h3 class="section-title" id="eiAskHead">Anfragen</h3>
      ${d.projects.length ? d.projects.map(eiProject).join('') : '<p class="ea-muted">Gerade keine offene Anfrage.</p>'}
    </section>`;
  document.getElementById('eiContent').querySelectorAll('details.ei-project').forEach(el => el.addEventListener('toggle', () => {
    if (el.open) eiOpen.add(el.dataset.key); else eiOpen.delete(el.dataset.key);
  }));
}

// Nur Inhaber: liest die Anfragen aus Rentman (nur Anzahlen, nichts wird geschrieben).
async function eiCheckRentman(btn) {
  const out = document.getElementById('eiCheckResult');
  btn.disabled = true;
  out.textContent = 'Prüfe Rentman …';
  const d = await apiFetch('/api/admin/einsatz/diagnose');
  const line = d?.ok
    ? `Lesen klappt: ${d.data.verfuegbarkeit.anzahl} Anfragen (Verfügbarkeit oder Planungsentwurf), davon ${d.data.verfuegbarkeit.mitFunktion} mit Projekt und ${d.data.verfuegbarkeit.mitAppKonto} an Personen mit App-Konto.`
    : `Lesen klappt nicht: ${d?.data?.error || 'unbekannter Fehler'}.`;
  out.innerHTML = `<p>${escHtml(line)}</p>`;
  btn.disabled = false;
}

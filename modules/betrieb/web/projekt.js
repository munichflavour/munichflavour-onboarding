'use strict';
// Ein Projekt (Projekte (Test), Phase 2a): Kopf, Kunde und Ort, Zeitplan, Angaben, Material nach Gruppen.
// Importierte Projekte nur zum Ansehen. Preise zeigt die Seite nicht (die API liefert sie nicht).
(function () {
  const { $, esc, api, errorText, tag } = window.BT;
  const id = new URLSearchParams(location.search).get('id');

  // Projektzeiten immer in Münchner Zeit, egal wo das Gerät steht.
  const TZ = 'Europe/Berlin';
  const zeit = iso => (iso ? new Date(iso).toLocaleString('de-DE', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  const nurZeit = iso => new Date(iso).toLocaleTimeString('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  const tagVon = iso => new Date(iso).toLocaleDateString('de-DE', { timeZone: TZ });
  const gleicherTag = (a, b) => tagVon(a) === tagVon(b);
  const spanne = (von, bis) => `${zeit(von)} bis ${gleicherTag(von, bis) ? nurZeit(bis) : zeit(bis)}`;
  const menge = m => (m === null || m === undefined ? '' : String(m).replace('.', ','));
  const feld = (label, value) => (value === null || value === undefined || value === '' ? '' : `<div class="bt-dl-row"><dt>${esc(label)}</dt><dd>${value}</dd></div>`);
  const mehrzeilig = text => esc(text).replace(/\n/g, '<br>');

  function kontakt(titel, k, ap) {
    if (!k && !ap) return '';
    const adresse = k ? [[k.strasse, k.hausnummer].filter(Boolean).join(' '), [k.plz, k.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ') : '';
    const person = ap ? [esc(ap.name), ...[ap.telefon, ap.handy].filter(Boolean).map(t => `<a href="tel:${esc(t.replace(/\s/g, ''))}">${esc(t)}</a>`),
      ap.email ? `<a href="mailto:${esc(ap.email)}">${esc(ap.email)}</a>` : ''].filter(Boolean).join('<br>') : '';
    return feld(titel, k ? `${esc(k.name)}${adresse ? `<br><span class="bt-hint">${esc(adresse)}</span>` : ''}` : '') +
      feld(`Ansprechpartner ${titel === 'Kunde' ? 'Kunde' : 'Ort'}`, person);
  }

  function position(pos) {
    const kinder = pos.kinder || [];
    const zusatz = [pos.optional ? tag('Optional') : '', pos.von && pos.bis ? `<span class="bt-hint">${esc(spanne(pos.von, pos.bis))}</span>` : ''].join(' ');
    const notizen = [pos.bemerkung, pos.interneBemerkung ? `Intern: ${pos.interneBemerkung}` : ''].filter(Boolean)
      .map(t => `<span class="bt-pos-notiz">${mehrzeilig(t)}</span>`).join('');
    const kopf = `<span class="bt-pos-menge">${esc(menge(pos.menge))}</span><span class="bt-pos-name">${esc(pos.name)} ${zusatz}${notizen}</span>`;
    if (!kinder.length) return `<div class="bt-pos">${kopf}</div>`;
    return `<div class="bt-pos bt-pos-set">
      <button type="button" class="bt-set-toggle" aria-expanded="false">${kopf}<svg class="bt-set-pfeil" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>
      <div class="bt-set-kinder hidden">${kinder.map(position).join('')}</div>
    </div>`;
  }

  function material(p) {
    const gruppen = p.gruppen.filter(g => g.positionen.length || g.bemerkung);
    if (p.ohneGruppe.length) gruppen.push({ id: 0, name: 'Ohne Gruppe', positionen: p.ohneGruppe });
    if (!gruppen.length) return '<p class="bt-empty">Kein Material eingetragen.</p>';
    return gruppen.map(g => `<div class="bt-gruppe">
      <h4 class="bt-sub">${esc(g.name)}</h4>
      ${g.bemerkung ? `<p class="bt-hint">${mehrzeilig(g.bemerkung)}</p>` : ''}
      <div class="bt-rows">${g.positionen.map(position).join('') || '<p class="bt-empty">Leer.</p>'}</div>
    </div>`).join('');
  }

  function render(p) {
    document.title = `${p.name}: Projekte (Test)`;
    $('projektTitel').textContent = p.name;
    $('projektKopf').innerHTML = [p.nummer ? `Nr. ${esc(p.nummer)}` : '', esc(p.status ? p.status.name : ''), esc(p.art ? p.art.name : '')].filter(Boolean).join(', ') +
      ' ' + tag(p.test ? 'Test' : 'Rentman') + (p.verschwunden ? ' ' + tag('Nicht mehr in Rentman') : '');
    $('projektAktionen').innerHTML = p.rentmanUrl ? `<a class="btn btn-secondary" href="${esc(p.rentmanUrl)}" target="_blank" rel="noopener">In Rentman öffnen</a>` : '';
    const plan = p.zeitplan.length
      ? p.zeitplan.map(z => `<div class="bt-dl-row"><dt>${esc(z.abschnitt)}</dt><dd>${esc(spanne(z.von, z.bis))}</dd></div>`).join('')
      : '<p class="bt-empty">Keine Zeiten eingetragen.</p>';
    $('projektInhalt').innerHTML = `<section class="bt-sec" aria-labelledby="h-angaben">
        <h3 class="section-title" id="h-angaben">Zeitplan</h3>
        <dl class="bt-dl" id="zeitplan">${plan}</dl>
        <h3 class="section-title bt-mt">Angaben</h3>
        <dl class="bt-dl">
          ${kontakt('Kunde', p.kunde, p.kundeAp)}
          ${kontakt('Ort', p.ort, p.ortAp)}
          ${feld('Gäste', p.gaeste !== null && p.gaeste !== undefined ? esc(p.gaeste) : '')}
          ${feld('Anlass', esc(p.anlass || ''))}
          ${feld('Projektleitung', esc(p.projektleitung || ''))}
          ${feld('Schlagworte', esc(p.schlagworte || ''))}
          ${feld('Hinweise', p.hinweise ? mehrzeilig(p.hinweise) : '')}
        </dl>
      </section>
      <section class="bt-sec" aria-labelledby="h-material">
        <h3 class="section-title" id="h-material">Material</h3>
        ${material(p)}
      </section>`;
  }

  $('projektInhalt').addEventListener('click', (e) => {
    const b = e.target.closest('.bt-set-toggle');
    if (!b) return;
    const offen = b.getAttribute('aria-expanded') === 'true';
    b.setAttribute('aria-expanded', String(!offen));
    b.nextElementSibling.classList.toggle('hidden', offen);
  });

  async function load() {
    if (!/^\d+$/.test(id || '')) { $('projektKopf').textContent = ''; $('projektMsg').textContent = 'Projekt nicht gefunden.'; return; }
    const r = await api('GET', `/api/betrieb/projekte/${id}`);
    if (!r.ok) { $('projektKopf').textContent = ''; $('projektMsg').textContent = errorText(r, 'Projekt nicht geladen.'); return; }
    render(r.data);
  }
  load();
})();

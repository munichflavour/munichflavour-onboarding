// Anfragen: Liste (Neu/Erledigt), Detailansicht und „In Rentman anlegen“. Nur für Admins.
// Alle Angaben aus Anfragen und Rentman werden ausschließlich als Text gesetzt (textContent), nie als HTML.
(function () {
  'use strict';

  var API = '/api/anfragen';
  var ICON_PATHS = {
    back: '<path d="M15 18l-6-6 6-6"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    external: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>',
    alert: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4.5M12 17.5v.01"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    inbox: '<path d="M3 13l2.5-7.5A2 2 0 0 1 7.4 4h9.2a2 2 0 0 1 1.9 1.5L21 13"/><path d="M3 13v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5h-5.5a3.5 3.5 0 0 1-7 0z"/>',
    minus: '<path d="M6 12h12"/>',
    phone: '<path d="M5 3h3l2 5-2.5 1.5a11 11 0 0 0 7 7L16 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
  };
  // Statusschild wie auf der Admin-Startseite (statusChip in /js/shared.js): Leiste, Symbol im Kreis, Schild
  var ST_ICONS = {
    todo: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    done: '<path d="M5 12l5 5 9-10"/>',
    none: '<path d="M6 12h12"/>',
  };
  var ROW_ST = { neu: ['todo', 'inbox'], in_arbeit: ['todo', 'inbox'], angelegt: ['done', 'check'], abgelehnt: ['none', 'minus'],
    zurueckgerufen: ['done', 'check'] };
  var STATUS = { neu: 'Neu', in_arbeit: 'In Arbeit', angelegt: 'In Rentman angelegt', abgelehnt: 'Abgelehnt', zurueckgerufen: 'Zurückgerufen' };
  // Schritte mit eigener Rentman-ID (Bestätigung mit ID möglich) und wie sie heißen
  var ID_SCHRITTE = { kundeId: 'Kunde', ansprechpartnerId: 'Ansprechpartner', projektId: 'Projekt', ortId: 'Ort' };
  var SCHRITT_TEXT = { kundeId: 'ob der Kunde angelegt wurde', ansprechpartnerId: 'ob der Ansprechpartner angelegt wurde',
    projektId: 'ob das Projekt angelegt wurde', name: 'ob der Projektname gesetzt wurde',
    kunde: 'ob der Kunde am Projekt gesetzt wurde', ortId: 'ob der Ort angelegt wurde', ort: 'ob der Ort am Projekt gesetzt wurde' };
  // Felder beim Erfassen von Hand: wie im Website-Formular
  var HAND_FELDER = [
    { label: 'Name', id: 'Name', hint: 'Name oder Firma' }, { label: 'E-Mail', id: 'EMail', mode: 'email' },
    { label: 'Telefon', id: 'Telefon', mode: 'tel' }, { label: 'Datum', id: 'Datum', hint: 'z. B. 12.6.2027 oder 12.6.2027 – 13.6.2027' },
    { label: 'Uhrzeit', id: 'Uhrzeit' }, { label: 'Gäste', id: 'Gaeste', mode: 'numeric' }, { label: 'Anlass', id: 'Anlass' },
    { label: 'Straße und Hausnummer', id: 'Strasse' }, { label: 'PLZ', id: 'PLZ', mode: 'numeric' }, { label: 'Ort', id: 'Ort' },
    { label: 'Bar', id: 'Bar', hint: 'mehrere mit Komma trennen' }, { label: 'Getränke', id: 'Getraenke', hint: 'mehrere mit Komma trennen' },
    { label: 'Branding', id: 'Branding' }, { label: 'Nachricht', id: 'Nachricht', area: true },
    { label: 'Aufmerksam durch', id: 'Aufmerksam' }, { label: 'Sprache', id: 'Sprache' },
  ];

  var view = document.getElementById('view');
  var S = { tab: 'neu', id: null, d: null, form: null, vorlagen: null, kunden: null, personen: {}, orte: null, orteAuto: null,
    busy: false, error: null, result: null, seq: 0 };

  // ===== Hilfen =====
  function icon(name, size) {
    var s = size || 18;
    var span = document.createElement('span');
    span.className = 'anf-ico';
    span.setAttribute('aria-hidden', 'true');
    // Nur feste Pfade aus ICON_PATHS, nie Daten
    span.innerHTML = '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ICON_PATHS[name] + '</svg>';
    return span;
  }
  // h('div', {class, id, text, attrs:{}, on:{}}, kinder...)
  function h(tag, props) {
    var el = document.createElement(tag);
    var p = props || {};
    if (p.class) el.className = p.class;
    if (p.id) el.id = p.id;
    if (p.text != null) el.textContent = String(p.text);
    if (p.attrs) Object.keys(p.attrs).forEach(function (k) { if (p.attrs[k] != null && p.attrs[k] !== false) el.setAttribute(k, p.attrs[k] === true ? '' : String(p.attrs[k])); });
    if (p.on) Object.keys(p.on).forEach(function (k) { el.addEventListener(k, p.on[k]); });
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { add(el, x); }); return; }
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  function api(method, url, body) {
    var opts = { method: method, credentials: 'same-origin', headers: {} };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    return fetch(url, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (r.status === 403 && data && data.error === 'Kein Zugriff') { location.href = '/login.html'; }
        return { ok: r.ok, status: r.status, data: data };
      });
    }, function () {
      return { ok: false, status: 0, data: { error: 'Keine Verbindung. Bitte später erneut versuchen.' } };
    });
  }

  function dateDe(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '.' + p[1] + '.' + p[0] : ''; }
  function stamp(ts) {
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function dayCount(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000) + 1; }
  function zeitraum(v, datumText) {
    if (v.start && v.end && v.end !== v.start) return dateDe(v.start) + ' bis ' + dateDe(v.end) + ' (' + dayCount(v.start, v.end) + ' Tage)';
    if (v.start) return dateDe(v.start);
    return datumText || 'Datum offen';
  }
  var dash = function (v) { return v == null || String(v).trim() === '' ? '–' : String(v); };
  var lower = function (s) { return String(s || '').trim().toLowerCase(); };
  var digits = function (s) { return String(s || '').replace(/\D/g, ''); };
  var telHref = function (s) { return 'tel:' + String(s || '').replace(/[^\d+]/g, ''); };

  // ===== Ansichten =====
  function go(hash) { if (location.hash.slice(1) === hash) route(); else location.hash = hash; }
  function route() {
    var hash = decodeURIComponent(location.hash.slice(1));
    S.seq++;
    if (/^\d+$/.test(hash)) return showDetail(Number(hash));
    S.id = null;
    if (hash === 'von-hand') return showHand();
    showList(hash === 'erledigt' ? 'erledigt' : 'neu');
  }

  // ----- Liste -----
  function showList(tab) {
    S.tab = tab;
    var seq = S.seq;
    clear(view);
    var woche = h('p', { id: 'woche', class: 'page-meta anf-woche', text: ' ' });
    var titel = h('h2', { id: 'anfTitel', class: 'page-title', text: 'Anfragen' });
    var head = h('div', { class: 'page-head anf-page-head' }, woche, titel);
    var quick = h('button', { id: 'handBtn', class: 'anf-quick', attrs: { type: 'button' }, on: { click: function () { go('von-hand'); } } },
      icon('plus', 22),
      h('span', { class: 'anf-quick-text' },
        h('span', { class: 'anf-quick-title', text: 'Anfrage von Hand anlegen' }),
        h('span', { class: 'anf-quick-sub', text: 'Für Anfragen per Telefon oder E-Mail' })));
    var tabs = h('nav', { class: 'tabs anf-tabs', attrs: { 'aria-label': 'Anfragen' } },
      ['neu', 'erledigt'].map(function (t) {
        return h('button', { class: 'tab-btn' + (t === tab ? ' active' : ''), text: t === 'neu' ? 'Neu' : 'Erledigt',
          attrs: { type: 'button', 'data-tab': t, 'aria-pressed': String(t === tab) },
          on: { click: function () { go(t === 'erledigt' ? 'erledigt' : ''); } } });
      }));
    var list = h('div', { id: 'list', class: 'anf-list' }, h('p', { class: 'anf-muted', text: 'Wird geladen …' }));
    add(view, [head, quick, tabs, list]);
    api('GET', API + '?status=' + tab).then(function (r) {
      if (seq !== S.seq) return;
      clear(list);
      if (!r.ok) {
        titel.textContent = 'Nicht geladen';
        add(list, h('div', { class: 'alert alert-error', text: r.data.error || 'Die Anfragen konnten nicht geladen werden.' }));
        return;
      }
      var n = r.data.woche;
      woche.textContent = 'Diese Woche: ' + n + ' ' + (n === 1 ? 'Anfrage' : 'Anfragen');
      var offen = r.data.offen;
      titel.textContent = !offen ? 'Alles erledigt' : offen === 1 ? '1 neue Anfrage' : offen + ' neue Anfragen';
      if (!r.data.anfragen.length) {
        add(list, h('p', { class: 'anf-empty', text: tab === 'neu' ? 'Keine neuen Anfragen.' : 'Noch keine erledigten Anfragen.' }));
        return;
      }
      r.data.anfragen.forEach(function (a) { add(list, listRow(a)); });
    });
  }

  function stChip(kind, text) {
    var span = h('span', { class: 'st-chip st-' + kind });
    span.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ST_ICONS[kind] + '</svg>';
    add(span, text);
    return span;
  }

  function listRow(a) {
    var st = ROW_ST[a.status] || ROW_ST.neu;
    var rueckruf = a.art === 'rueckruf';
    var sub = [a.name || 'Ohne Namen'];
    if (rueckruf) { if (a.telefon) sub.push(a.telefon); }
    else if (a.gaeste != null) sub.push(a.gaeste + ' Gäste');
    var meta = h('span', { class: 'anf-row-meta' }, stChip(st[0], STATUS[a.status] || 'Neu'));
    if (rueckruf) add(meta, h('span', { class: 'anf-chip', text: 'Rückruf' }));
    if (a.quelle === 'hand') add(meta, h('span', { class: 'anf-chip', text: 'von Hand' }));
    add(meta, h('span', { class: 'anf-row-stamp', text: 'Eingang ' + stamp(a.eingang_at) }));
    var title = rueckruf ? 'Rückruf · ' + (a.grund || 'ohne Angabe') : (a.anlass || 'Anfrage') + ' · ' + (a.datumText || 'Datum offen');
    return h('a', { class: 'list-row anf-row-link st-row-' + st[0], attrs: { href: '#' + a.id } },
      h('span', { class: 'anf-row-circle' }, icon(rueckruf && st[0] === 'todo' ? 'phone' : st[1], 20)),
      h('span', { class: 'list-row-info' },
        h('span', { class: 'list-row-title', text: title }),
        h('span', { class: 'anf-row-sub', text: sub.join(' · ') }),
        meta),
      icon('chevron', 20));
  }

  // ----- Von Hand anlegen -----
  function showHand() {
    clear(view);
    var err = h('div', { id: 'handError', class: 'alert alert-error hidden', attrs: { role: 'alert' } });
    var fields = HAND_FELDER.map(function (f) {
      var id = 'hand-' + f.id;
      var input = f.area
        ? h('textarea', { id: id, attrs: { rows: 5, maxlength: 5000 } })
        : h('input', { id: id, attrs: { type: 'text', inputmode: f.mode === 'numeric' ? 'numeric' : f.mode, autocomplete: 'off', maxlength: 5000 } });
      input.dataset.label = f.label;
      return h('div', { class: 'form-group' }, h('label', { text: f.label, attrs: { for: id } }), input,
        f.hint ? h('div', { class: 'anf-help', text: f.hint }) : null);
    });
    var save = h('button', { id: 'handSave', class: 'btn btn-primary', text: 'Anfrage speichern', attrs: { type: 'submit' } });
    var form = h('form', { id: 'handForm', class: 'anf-card', attrs: { novalidate: true } },
      h('h2', { class: 'anf-h2', text: 'Anfrage von Hand anlegen' }),
      h('p', { class: 'anf-muted', text: 'Für eine Anfrage, die nicht automatisch angekommen ist. Sie wird als „von Hand angelegt“ gekennzeichnet.' }),
      h('div', { class: 'anf-hand-grid' }, fields), err,
      h('div', { class: 'anf-actions' }, save,
        h('a', { class: 'btn btn-secondary', text: 'Abbrechen', attrs: { href: '#' } })));
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var felder = [];
      form.querySelectorAll('input, textarea').forEach(function (el) {
        if (el.value.trim()) felder.push({ label: el.dataset.label, value: el.value.trim() });
      });
      if (!document.getElementById('hand-Name').value.trim()) {
        err.textContent = 'Bitte einen Namen eingeben.'; err.classList.remove('hidden');
        document.getElementById('hand-Name').focus();
        return;
      }
      save.disabled = true;
      api('POST', API, { felder: felder }).then(function (r) {
        save.disabled = false;
        if (!r.ok) { err.textContent = r.data.error || 'Speichern hat nicht geklappt.'; err.classList.remove('hidden'); return; }
        location.hash = String(r.data.id);
      });
    });
    add(view, [backButton(), form]);
    document.getElementById('hand-Name').focus();
  }

  function backButton() {
    return h('button', { id: 'zurListe', class: 'btn btn-secondary btn-sm anf-back-list', attrs: { type: 'button' },
      on: { click: function () { go(S.tab === 'erledigt' ? 'erledigt' : ''); } } },
    icon('back', 16), 'Alle Anfragen');
  }

  // ----- Detail -----
  function showDetail(id) {
    if (S.id !== id) {
      S.id = id; S.d = null; S.form = null; S.kunden = null; S.personen = {}; S.orte = null; S.orteAuto = null;
      S.error = null; S.result = null; S.busy = false; S.loeschen = false;
    }
    clear(view);
    add(view, [backButton(), h('div', { id: 'detail' }, h('p', { class: 'anf-muted', text: 'Wird geladen …' }))]);
    loadDetail(id);
  }

  function loadDetail(id) {
    var seq = S.seq;
    return api('GET', API + '/' + id).then(function (r) {
      if (seq !== S.seq || S.id !== id) return;
      var box = document.getElementById('detail');
      if (!r.ok) {
        clear(box);
        add(box, h('div', { class: 'alert alert-error', text: r.status === 404 ? 'Diese Anfrage gibt es nicht.' : (r.data.error || 'Die Anfrage konnte nicht geladen werden.') }));
        return;
      }
      S.d = r.data;
      if (!S.form) S.form = initForm(r.data);
      renderDetail();
      var st = r.data.anfrage.status;
      if (st === 'neu' || st === 'in_arbeit') { loadVorlagen(); if (S.kunden == null || S.kunden === 'fehler') loadKunden(); if (S.orteAuto == null) loadOrteAuto(); }
    });
  }

  function initForm(d) {
    var v = d.vorschlag;
    var loc = v.veranstaltungsort || {};
    var eigen = loc.art === 'eigener';   // eigener Veranstaltungsort: Felder für „Neuer Ort“ und die Suche daraus
    return {
      projektname: v.projektname || '', start: v.start || '', vorlageId: v.vorlageId ? String(v.vorlageId) : '',
      kunde: null, art: v.art === 'company' ? 'company' : 'private', kName: v.firma || d.normalisiert.name || '',
      kVorname: v.vorname || '', kNachname: v.nachname || '', kEmail: d.normalisiert.email || '', kTelefon: d.normalisiert.telefon || '',
      ap: '', apVorname: v.apVorname || '', apNachname: v.apNachname || '',
      ort: 'keiner', ortId: '', ortSuche: eigen ? (loc.name || loc.text || '') : '', ortName: '',
      ortStrasse: (eigen ? loc.strasse : v.strasse) || '', ortHausnummer: (eigen ? loc.hausnummer : v.hausnummer) || '',
      ortPlz: (eigen ? loc.plz : v.plz) || '', ortOrt: (eigen ? loc.ort : v.ort) || '', ortManuell: false, unsicher: '', unsicherId: '',
    };
  }

  function renderDetail() {
    var d = S.d, a = d.anfrage, n = d.normalisiert;
    var box = document.getElementById('detail');
    clear(box);
    var meta = 'Eingang ' + stamp(a.eingang_at) + ' · ' + (STATUS[a.status] || a.status);
    if (a.quelle === 'hand') meta += ' · von Hand angelegt';
    var head = h('div', { class: 'anf-head' },
      h('h2', { text: a.art === 'rueckruf' ? 'Rückruf · ' + (n.grund || 'ohne Angabe') : (n.anlass || 'Anfrage') + ' · ' + zeitraum(d.vorschlag, n.datumText) }),
      h('div', { class: 'anf-meta', text: meta }));
    var grid = h('div', { class: 'anf-grid' }, infoColumn(d), h('aside', { id: 'rm', class: 'anf-rm', attrs: { 'aria-label': 'In Rentman anlegen' } }));
    add(box, [head, grid]);
    renderPanel();
  }

  function section(title, rows, extra) {
    return h('section', { class: 'anf-sec' }, h('h3', { class: 'section-title', text: title }),
      rows ? h('dl', { class: 'anf-dl' }, rows.map(function (r) {
        return h('div', { class: 'anf-row' }, h('dt', { text: r[0] }), r[1] instanceof Node ? h('dd', {}, r[1]) : h('dd', { text: dash(r[1]) }));
      })) : null, extra);
  }

  function ortText(loc) {
    loc = loc || {};
    if (loc.art === 'eigener') return loc.text;
    if (loc.art === 'kunde') return 'An der Kundenadresse' + (loc.text ? ' („' + loc.text + '“)' : '');
    return loc.text || '';
  }

  function infoColumn(d) {
    var n = d.normalisiert;
    var adresse = [n.strasseHausnr, [n.plz, n.ort].filter(Boolean).join(' '), n.adresseFreitext].filter(Boolean).join('\n');
    var bar = n.bars.length > 1
      ? h('span', {}, n.bars.join(', '), h('span', { class: 'anf-note', text: 'mehrere Bars, im Gespräch klären' }))
      : n.bars.join(', ');
    var mail = n.email ? h('a', { text: n.email, attrs: { href: 'mailto:' + n.email } }) : '';
    var tel = n.telefon ? h('a', { text: n.telefon, attrs: { href: telHref(n.telefon) } }) : '';
    if (d.anfrage.art === 'rueckruf') {
      var rs = [
        section('Rückruf', [['Name', n.name], ['Telefon', tel], ['Worum geht es?', n.grund], ['Sprache', n.sprache], ['Von Seite', n.seite]]),
        section('Kurze Notiz', null, h('p', { class: 'anf-msg', text: dash(n.notiz) })),
      ];
      if (n.weitere.length) rs.push(section('Weitere Angaben', n.weitere.map(function (w) { return [w.label || 'Ohne Bezeichnung', w.value]; })));
      return h('div', { class: 'anf-info' }, rs);
    }
    var secs = [
      section('Veranstaltung', [['Datum', n.datumText], ['Uhrzeit', n.uhrzeit], ['Gäste', n.gaeste], ['Anlass', n.anlass],
        ['Ort', ortText(d.vorschlag.veranstaltungsort)]]),
      section('Wünsche', [['Bar', bar], ['Getränke', n.getraenke.join(', ')], ['Branding', n.branding]]),
      section('Nachricht des Kunden', null, h('p', { class: 'anf-msg', text: dash(n.nachricht) })),
      section('Kunde', [['Name', n.name], ['Firma oder privat', d.vorschlag.art === 'company' ? 'Firma' : 'Privat'], ['Adresse', adresse], ['E-Mail', mail],
        ['Telefon', tel], ['Sprache', n.sprache], ['Aufmerksam durch', n.aufmerksamDurch]]),
    ];
    if (n.weitere.length) secs.push(section('Weitere Angaben', n.weitere.map(function (w) { return [w.label || 'Ohne Bezeichnung', w.value]; })));
    return h('div', { class: 'anf-info' }, secs);
  }

  // ===== Rentman-Bereich =====
  function hasIds(f) { return !!f && Object.keys(ID_SCHRITTE).some(function (k) { return f[k]; }); }

  function renderPanel() {
    var rm = document.getElementById('rm');
    if (!rm || !S.d) return;
    var focus = document.activeElement && rm.contains(document.activeElement) ? focusKey(document.activeElement) : null;
    clear(rm);
    var a = S.d.anfrage;
    if (S.result) add(rm, resultBox(S.result));
    else if (a.status === 'angelegt') add(rm, doneBox());
    else if (a.status === 'abgelehnt') add(rm, rejectedBox());
    else if (a.status === 'zurueckgerufen') add(rm, calledBox());
    else {
      if (a.art === 'rueckruf' && a.status === 'neu') add(rm, rueckrufBox());
      add(rm, formBox());
    }
    if (!S.busy) add(rm, deleteBox());
    if (focus) { var el = rm.querySelector(focus); if (el) el.focus(); }
  }
  function focusKey(el) {
    if (el.id) return '#' + el.id;
    if (el.name && el.value != null) return 'input[name="' + el.name + '"][value="' + String(el.value).replace(/"/g, '') + '"]';
    return null;
  }

  function resultBox(res) {
    return h('div', { id: 'rmResult', class: 'anf-card anf-done' },
      h('div', { class: 'anf-done-head' }, icon('check', 22), h('h3', { text: 'In Rentman angelegt' })),
      h('p', { class: 'anf-big', text: 'Projekt ' + (res.projektNummer != null ? res.projektNummer : res.projektId) }),
      byWhom(), projectLink(res.url), todoList(res.todo), notizBox());
  }
  function todoList(todo) {
    return h('div', null,
      h('div', { class: 'anf-todo-title', text: 'In Rentman noch erledigen' }),
      h('ul', { class: 'anf-todo' }, (todo || []).map(function (t) { return h('li', { text: t }); })));
  }
  function projectLink(url) {
    if (!url) return null;
    return h('a', { class: 'btn btn-primary btn-full', attrs: { href: url, target: '_blank', rel: 'noopener' } }, 'Projekt in Rentman öffnen', icon('external', 16));
  }
  function byWhom() {
    var a = S.d.anfrage, t = [];
    if (S.d.statusVon) t.push('von ' + S.d.statusVon);
    if (a.status_at) t.push('am ' + stamp(a.status_at));
    return t.length ? h('p', { class: 'anf-muted', text: t.join(' ') }) : null;
  }
  // Rentman lässt die Projektnotiz nicht über die API schreiben: fertiger Text zum Kopieren.
  function notizBox() {
    if (!S.d.notiz) return null;
    var area = h('textarea', { id: 'notizText', class: 'anf-notiz', attrs: { readonly: true, rows: 9, 'aria-label': 'Notiz für Rentman' } });
    area.value = S.d.notiz;
    var label = h('span', { text: 'Notiz kopieren' });
    var btn = h('button', { id: 'notizKopieren', class: 'btn btn-secondary btn-full', attrs: { type: 'button' } }, icon('copy', 18), label);
    var done = function () { label.textContent = 'Kopiert'; setTimeout(function () { label.textContent = 'Notiz kopieren'; }, 2500); };
    btn.addEventListener('click', function () {
      var fallback = function () { area.focus(); area.select(); try { if (document.execCommand('copy')) done(); } catch (e) { /* Text bleibt markiert */ } };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(area.value).then(done, fallback);
      else fallback();
    });
    return h('div', { class: 'anf-notiz-box' },
      h('h4', { class: 'anf-notiz-title', text: 'Notiz für Rentman' }),
      h('p', { class: 'anf-help', text: 'Rentman lässt Notizen nicht automatisch eintragen. Kopieren und im Projekt unter Notizen einfügen.' }),
      area, btn);
  }
  function doneBox() {
    var a = S.d.anfrage;
    return h('div', { id: 'rmDone', class: 'anf-card anf-done' },
      h('div', { class: 'anf-done-head' }, icon('check', 22), h('h3', { text: 'In Rentman angelegt' })),
      h('p', { class: 'anf-big', text: 'Projekt ' + (a.rentman_project_number || a.rentman_project_id || '') }),
      byWhom(), projectLink(S.d.rentmanUrl), Array.isArray(S.d.todo) ? todoList(S.d.todo) : null, notizBox());
  }
  function rejectedBox() {
    var f = S.d.anfrage.fortschritt;
    return h('div', { id: 'rmDone', class: 'anf-card' },
      h('h3', { class: 'anf-h3', text: 'Abgelehnt' }), byWhom(),
      h('p', { class: 'anf-muted', text: 'In Rentman wurde dadurch nichts geändert.' }),
      hasIds(f) ? bestandBox(f) : null,
      errorBox(),
      h('button', { id: 'oeffnenBtn', class: 'btn btn-secondary btn-full', text: 'Wieder öffnen', attrs: { type: 'button' }, on: { click: reopen } }));
  }

  // Rückruf: anrufen und danach als zurückgerufen markieren. Ein Auftrag daraus geht weiter über „In Rentman anlegen“.
  function rueckrufBox() {
    var n = S.d.normalisiert;
    return h('div', { id: 'rmRueckruf', class: 'anf-card anf-rueckruf' },
      h('h3', { class: 'anf-h3', text: 'Rückruf erbeten' }),
      h('p', { class: 'anf-big', text: n.name || 'Ohne Namen' }),
      n.telefon ? h('a', { id: 'anrufenBtn', class: 'btn btn-primary btn-full', attrs: { href: telHref(n.telefon) } }, icon('phone', 18), 'Anrufen ' + n.telefon)
        : h('p', { class: 'anf-warn', text: 'Keine Telefonnummer angegeben.' }),
      errorBox(),
      h('button', { id: 'zurueckgerufenBtn', class: 'btn btn-secondary btn-full', attrs: { type: 'button', disabled: S.busy }, on: { click: markCalled } },
        icon('check', 18), 'Zurückgerufen'),
      h('p', { class: 'anf-help', text: 'Schiebt den Rückruf unter Erledigt. Wird daraus ein Auftrag, unten Datum und Vorlage eintragen und in Rentman anlegen.' }));
  }
  function calledBox() {
    return h('div', { id: 'rmDone', class: 'anf-card anf-done' },
      h('div', { class: 'anf-done-head' }, icon('check', 22), h('h3', { text: 'Zurückgerufen' })), byWhom(),
      errorBox(),
      h('button', { id: 'oeffnenBtn', class: 'btn btn-secondary btn-full', text: 'Wieder öffnen', attrs: { type: 'button' }, on: { click: reopen } }));
  }

  function bestandBox(f) {
    var items = [];
    if (f.kundeId) items.push(h('li', { text: 'Kunde (ID ' + f.kundeId + ')' }));
    if (f.ansprechpartnerId) items.push(h('li', { text: 'Ansprechpartner (ID ' + f.ansprechpartnerId + ')' }));
    if (f.projektId) {
      var label = 'Projekt ' + (f.projektNummer != null ? f.projektNummer : '(ID ' + f.projektId + ')');
      items.push(h('li', {}, S.d.rentmanUrl ? h('a', { text: label, attrs: { href: S.d.rentmanUrl, target: '_blank', rel: 'noopener' } }) : label));
    }
    if (f.ortId) items.push(h('li', { text: 'Ort (ID ' + f.ortId + ')' }));
    var wirkungslos = [];
    if (f.kundeId) wirkungslos.push('Kunde');
    if (f.ansprechpartnerId) wirkungslos.push('Ansprechpartner');
    if (f.projektId) wirkungslos.push('Vorlage', 'Startdatum');
    if (f.name) wirkungslos.push('Projektname');
    if (f.ortId || f.ort) wirkungslos.push('Ort');
    var satz = wirkungslos.length > 1 ? wirkungslos.slice(0, -1).join(', ') + ' und ' + wirkungslos[wirkungslos.length - 1] : wirkungslos[0];
    return h('div', { id: 'rmBestand', class: 'anf-warn' },
      h('div', { class: 'anf-warn-title', text: 'Schon in Rentman' }),
      h('ul', { class: 'anf-list-plain' }, items),
      h('p', { text: 'Schon angelegte Teile werden wiederverwendet, nichts wird doppelt angelegt.' + (satz ? ' Änderungen an ' + satz + ' wirken sich nicht mehr aus.' : '') }));
  }

  function unsicherBox(schritt) {
    var F = S.form;
    var mitId = !!ID_SCHRITTE[schritt];
    var opts;
    if (mitId) {
      opts = [
        radio('unsicher', 'gefunden', F.unsicher === 'gefunden', 'In Rentman gefunden', null, function () { F.unsicher = 'gefunden'; renderPanel(); }),
        F.unsicher === 'gefunden' ? h('div', { class: 'anf-sub form-group' },
          h('label', { text: 'Rentman-ID von ' + ID_SCHRITTE[schritt], attrs: { for: 'unsicherId' } }),
          textInput('unsicherId', 'unsicherId', { inputmode: 'numeric', placeholder: 'z. B. 1234' })) : null,
        radio('unsicher', 'nicht', F.unsicher === 'nicht', 'Nicht angelegt', 'wird jetzt angelegt', function () { F.unsicher = 'nicht'; renderPanel(); }),
      ];
    } else {
      opts = [radio('unsicher', 'geprueft', F.unsicher === 'geprueft', 'Ich habe in Rentman nachgesehen', 'der Schritt wird noch einmal ausgeführt', function () { F.unsicher = 'geprueft'; renderPanel(); })];
    }
    return h('fieldset', { id: 'rmUnsicher', class: 'anf-warn' },
      h('legend', { class: 'anf-warn-title', text: 'Bitte zuerst in Rentman prüfen' }),
      h('p', { text: 'Beim letzten Versuch ist unklar geblieben, ' + (SCHRITT_TEXT[schritt] || 'was schon angelegt ist') + '. Bitte in Rentman nachsehen.' }),
      opts);
  }

  // Testanfragen löschen: erst nachfragen. Sie verschwinden aus Listen und Zählern, in Rentman ändert sich nichts.
  function deleteBox() {
    if (!S.loeschen) {
      return h('div', { class: 'anf-delete' },
        h('button', { id: 'loeschenBtn', class: 'anf-linkbtn anf-muted', text: 'Testanfrage löschen', attrs: { type: 'button' },
          on: { click: function () { S.loeschen = true; renderPanel(); var b = document.getElementById('loeschenOkBtn'); if (b) b.focus(); } } }));
    }
    var angelegt = S.d.anfrage.status === 'angelegt' || hasIds(S.d.anfrage.fortschritt);
    return h('div', { class: 'anf-card anf-delete-confirm', attrs: { role: 'group', 'aria-label': 'Testanfrage löschen' } },
      h('p', { text: 'Die Anfrage verschwindet aus allen Listen und zählt nicht mehr zu „Diese Woche“.' +
        (angelegt ? ' Was schon in Rentman angelegt ist, bleibt dort und muss dort gelöscht werden.' : ' In Rentman ändert sich nichts.') }),
      h('div', { class: 'anf-delete-actions' },
        h('button', { id: 'loeschenOkBtn', class: 'btn btn-danger', text: 'Endgültig löschen', attrs: { type: 'button' }, on: { click: remove } }),
        h('button', { class: 'btn btn-secondary', text: 'Abbrechen', attrs: { type: 'button' },
          on: { click: function () { S.loeschen = false; renderPanel(); var b = document.getElementById('loeschenBtn'); if (b) b.focus(); } } })));
  }
  function remove() {
    var id = S.id;
    S.error = null;
    api('POST', API + '/' + id + '/loeschen').then(function (r) {
      if (S.id !== id) return;
      S.loeschen = false;
      if (!r.ok) { S.error = r.data.error || 'Löschen hat nicht geklappt.'; renderPanel(); return; }
      go(S.tab === 'erledigt' ? 'erledigt' : '');
    });
  }

  function errorBox() {
    return S.error ? h('div', { id: 'rmError', class: 'alert alert-error', text: S.error, attrs: { role: 'alert' } }) : null;
  }

  // Ein Optionsfeld mit Beschriftung, groß genug zum Tippen
  function radio(name, value, checked, title, sub, onPick) {
    var input = h('input', { attrs: { type: 'radio', name: name, value: value, checked: checked } });
    input.addEventListener('change', function () { if (input.checked) onPick(); });
    return h('label', { class: 'anf-opt' }, input, h('span', { class: 'anf-opt-text' },
      h('span', { class: 'anf-opt-title', text: title }), sub ? h('span', { class: 'anf-opt-sub', text: sub }) : null));
  }
  function textInput(id, key, attrs) {
    var input = h('input', { id: id, attrs: Object.assign({ type: 'text', autocomplete: 'off' }, attrs || {}) });
    input.value = S.form[key] || '';
    input.addEventListener('input', function () { S.form[key] = input.value; updateButton(); });
    return input;
  }
  function field(label, id, key, attrs, help) {
    return h('div', { class: 'form-group' }, h('label', { text: label, attrs: { for: id } }), textInput(id, key, attrs),
      help ? h('div', { class: 'anf-help', text: help }) : null);
  }

  function formBox() {
    applyOrtVorschlag();
    var a = S.d.anfrage, f = a.fortschritt, F = S.form, n = S.d.normalisiert;
    var unsicher = f && f.unsicher && f.unsicher.schritt;
    var form = h('form', { id: 'rmForm', class: 'anf-card', attrs: { novalidate: true, 'data-bereit': S.vorlagen && S.vorlagen !== 'laedt' && S.kunden && S.kunden !== 'laedt' && S.orteAuto && S.orteAuto !== 'laedt' ? '1' : null } });
    form.addEventListener('submit', function (e) { e.preventDefault(); submit(); });
    add(form, h('h3', { class: 'anf-h3', text: 'In Rentman anlegen' }));
    if (a.status === 'in_arbeit') add(form, h('p', { class: 'anf-muted', text: 'Das Anlegen wurde nicht abgeschlossen. Mit „Fortsetzen“ geht es an der Stelle weiter.' }));
    if (hasIds(f)) add(form, bestandBox(f));
    if (unsicher) add(form, unsicherBox(unsicher));

    add(form, field('Projektname', 'projektname', 'projektname', { maxlength: 200 }));
    add(form, kundeBlock(n));

    var start = h('input', { id: 'start', attrs: { type: 'date' } });
    start.value = F.start;
    start.addEventListener('input', function () { F.start = start.value; updateButton(); });
    var end = S.d.vorschlag.end;
    add(form, h('div', { class: 'form-group' }, h('label', { text: 'Startdatum', attrs: { for: 'start' } }), start,
      end && end !== S.d.vorschlag.start ? h('div', { class: 'anf-help', text: 'Die Anfrage geht bis ' + dateDe(end) + '. Den Zeitraum passt du danach in Rentman an.' }) : null));

    add(form, vorlageBlock(n));
    add(form, ortBlock());
    add(form, errorBox());
    add(form, h('p', { id: 'rmHint', class: 'anf-help', attrs: { 'aria-live': 'polite' } }));
    add(form, h('button', { id: 'anlegenBtn', class: 'btn btn-primary btn-full', attrs: { type: 'submit' },
      text: S.busy ? 'Wird in Rentman angelegt …' : (a.status === 'in_arbeit' ? 'Fortsetzen' : 'Projekt in Rentman anlegen') }));
    add(form, h('div', { class: 'anf-reject' },
      h('button', { id: 'ablehnenBtn', class: 'btn btn-secondary btn-sm', text: 'Ablehnen / Spam', attrs: { type: 'button', disabled: S.busy }, on: { click: reject } }),
      h('span', { class: 'anf-help', text: 'Nur im Portal, in Rentman passiert nichts.' })));
    setTimeout(updateButton);
    return form;
  }

  function kundeBlock(n) {
    var F = S.form;
    var fs = h('fieldset', { class: 'anf-fs' }, h('legend', { text: 'Kunde' }));
    if (S.kunden == null || S.kunden === 'laedt') { add(fs, h('p', { class: 'anf-muted', text: 'Suche in Rentman nach vorhandenen Kontakten …' })); return fs; }
    if (S.kunden === 'fehler') {
      add(fs, h('div', { class: 'alert alert-error' }, 'Die Suche in Rentman hat nicht geklappt. ',
        h('button', { class: 'anf-linkbtn', text: 'Erneut suchen', attrs: { type: 'button' }, on: { click: loadKunden } })));
    } else if (S.kunden.length) {
      add(fs, h('p', { class: 'anf-help', text: S.kunden.length === 1 ? 'In Rentman gibt es einen passenden Kontakt:' : 'In Rentman gibt es passende Kontakte:' }));
      S.kunden.forEach(function (k) {
        var sub = [k.type === 'company' ? 'Firma' : k.type === 'private' ? 'Privat' : '', k.email, k.visit && k.visit.city].filter(Boolean).join(' · ');
        add(fs, radio('kunde', String(k.id), F.kunde === String(k.id), k.name || ('Kontakt ' + k.id), sub, function () { F.kunde = String(k.id); F.ap = ''; apVorschlag(k); renderPanel(); loadPersonen(k); }));
      });
    } else {
      add(fs, h('p', { class: 'anf-help', text: 'Kein passender Kontakt in Rentman gefunden.' }));
    }
    add(fs, radio('kunde', 'neu', F.kunde === 'neu', 'Neuen Kunden anlegen', 'mit den Angaben aus der Anfrage', function () { F.kunde = 'neu'; renderPanel(); }));

    var hit = F.kunde && F.kunde !== 'neu' && Array.isArray(S.kunden) ? S.kunden.find(function (k) { return String(k.id) === F.kunde; }) : null;
    if (hit) {
      var diff = [];
      if (n.email && lower(hit.email) !== lower(n.email)) diff.push('E-Mail' + (hit.email ? ' (' + hit.email + ')' : ' (keine)'));
      if (n.telefon && digits(hit.phone) !== digits(n.telefon)) diff.push('Telefon' + (hit.phone ? ' (' + hit.phone + ')' : ' (keins)'));
      if (diff.length) add(fs, h('p', { class: 'anf-warn anf-diff', text: 'In Rentman steht eine andere Angabe: ' + diff.join(', ') + '. Rentman wird nicht geändert, die Angaben aus der Anfrage stehen unter Kunde.' }));
      if (hit.type === 'company' || hit.type === 'private') add(fs, apBlock(hit));
    }
    if (F.kunde === 'neu') {
      var sub = h('div', { class: 'anf-sub' });
      add(sub, h('div', { class: 'anf-seg', attrs: { role: 'radiogroup', 'aria-label': 'Art des Kunden' } },
        radio('art', 'company', F.art === 'company', 'Firma', null, function () { F.art = 'company'; renderPanel(); }),
        radio('art', 'private', F.art === 'private', 'Privat', null, function () {
          F.art = 'private';
          if (!F.kVorname && !F.kNachname) { var t = F.kName.trim().replace(/\s+/g, ' '), i = t.lastIndexOf(' '); F.kVorname = i < 0 ? '' : t.slice(0, i); F.kNachname = i < 0 ? t : t.slice(i + 1); }
          renderPanel();
        })));
      add(sub, field(F.art === 'company' ? 'Firmenname' : 'Name', 'kName', 'kName', { maxlength: 200 }));
      if (F.art === 'private') {
        add(sub, h('div', { class: 'anf-two' }, field('Vorname', 'kVorname', 'kVorname'), field('Nachname', 'kNachname', 'kNachname')));
        add(sub, h('div', { class: 'anf-help', text: 'Wird in Rentman auch als Kontaktperson am Projekt eingetragen.' }));
      }
      add(sub, h('div', { class: 'anf-two' }, field('E-Mail', 'kEmail', 'kEmail', { inputmode: 'email' }), field('Telefon', 'kTelefon', 'kTelefon', { inputmode: 'tel' })));
      if (F.art === 'company') {
        add(sub, h('div', { class: 'anf-subtitle', text: 'Ansprechpartner' }));
        add(sub, h('div', { class: 'anf-two' }, field('Vorname', 'apVorname', 'apVorname'), field('Nachname', 'apNachname', 'apNachname')));
        add(sub, h('div', { class: 'anf-help', text: 'Pflicht bei Firmen. Bekommt E-Mail und Telefon aus der Anfrage.' }));
      }
      if (kundenAdresse()) add(sub, h('div', { class: 'anf-help', text: 'Der neue Kunde bekommt die Adresse aus der Anfrage als Besuchs-, Post- und Rechnungsadresse.' }));
      add(fs, sub);
    }
    return fs;
  }

  function apBlock(hit) {
    var F = S.form;
    var privat = hit.type === 'private';
    var box = h('div', { class: 'anf-sub' }, h('div', { class: 'anf-subtitle', text: privat ? 'Kontaktperson' : 'Ansprechpartner' }));
    if (privat) add(box, h('div', { class: 'anf-help', text: 'Der Auftraggeber wird in Rentman Kontaktperson am Projekt.' }));
    var list = S.personen[hit.id];
    if (list === undefined || list === 'laedt') add(box, h('p', { class: 'anf-muted', text: 'Ansprechpartner werden geladen …' }));
    else if (list === 'fehler') add(box, h('p', { class: 'anf-help', text: 'Ansprechpartner konnten nicht geladen werden.' }));
    else list.forEach(function (p) {
      add(box, radio('ap', String(p.id), F.ap === String(p.id), [p.firstname, p.lastname].filter(Boolean).join(' ') || ('Person ' + p.id), p.email || null, function () { F.ap = String(p.id); renderPanel(); }));
    });
    add(box, radio('ap', 'neu', F.ap === 'neu', privat ? 'Neue Kontaktperson aus der Anfrage anlegen' : 'Neuen Ansprechpartner aus der Anfrage anlegen', null, function () { F.ap = 'neu'; renderPanel(); }));
    if (F.ap === 'neu') add(box, h('div', { class: 'anf-two' }, field('Vorname', 'apVorname', 'apVorname'), field('Nachname', 'apNachname', 'apNachname')));
    return box;
  }

  function vorlageBlock(n) {
    var F = S.form;
    var sel = h('select', { id: 'vorlage' });
    add(sel, h('option', { text: S.vorlagen === 'fehler' ? 'Vorlagen nicht geladen' : Array.isArray(S.vorlagen) ? 'Bitte wählen' : 'Vorlagen werden geladen …', attrs: { value: '' } }));
    if (Array.isArray(S.vorlagen)) {
      S.vorlagen.slice().sort(function (x, y) { return String(x.name).localeCompare(String(y.name), 'de'); }).forEach(function (t) {
        add(sel, h('option', { text: t.name, attrs: { value: String(t.id) } }));
      });
    }
    sel.value = F.vorlageId;
    if (Array.isArray(S.vorlagen) && sel.value !== F.vorlageId) F.vorlageId = '';   // Vorlage gibt es nicht (mehr)
    sel.addEventListener('change', function () { F.vorlageId = sel.value; updateButton(); });
    var hint = null;
    if (n.bars.length > 1) hint = 'Bars laut Anfrage: ' + n.bars.join(', ') + '. Mehrere Bars, im Gespräch klären.';
    else if (S.d.vorschlag.vorlageId && F.vorlageId === String(S.d.vorschlag.vorlageId)) hint = 'Vorschlag nach der Anfrage.';
    return h('div', { class: 'form-group' }, h('label', { text: 'Vorlage', attrs: { for: 'vorlage' } }), h('div', { class: 'anf-select' }, sel),
      hint ? h('div', { class: 'anf-help', text: hint }) : null,
      S.vorlagen === 'fehler' ? h('div', { class: 'alert alert-error anf-mt' }, 'Die Vorlagen aus Rentman konnten nicht geladen werden. ',
        h('button', { class: 'anf-linkbtn', text: 'Erneut laden', attrs: { type: 'button' }, on: { click: function () { S.vorlagen = null; loadVorlagen(); } } })) : null);
  }

  function ortBlock() {
    var F = S.form;
    var fs = h('fieldset', { class: 'anf-fs' }, h('legend', { text: 'Ort der Veranstaltung' }));
    if (!F.ortManuell && S.ortGrund) add(fs, h('p', { id: 'ortVorschlag', class: 'anf-help', text: 'Vorschlag: ' + S.ortGrund }));
    var pick = function (v) { return function () { F.ort = v; F.ortManuell = true; renderPanel(); if (v === 'vorhanden' && S.orte == null) searchOrte(); }; };
    add(fs, radio('ort', 'keiner', F.ort === 'keiner', 'Keiner', 'setzt ihr später in Rentman', pick('keiner')));
    add(fs, radio('ort', 'kunde', F.ort === 'kunde', 'Wie Kunde', 'der Kunde ist auch der Ort', pick('kunde')));
    if (F.ort === 'kunde' && F.kunde && F.kunde !== 'neu') add(fs, h('div', { class: 'anf-sub anf-help', text: 'Die Adresse des vorhandenen Kunden in Rentman bleibt unverändert.' }));
    add(fs, radio('ort', 'vorhanden', F.ort === 'vorhanden', 'Vorhandener Ort', 'in Rentman suchen', pick('vorhanden')));
    if (F.ort === 'vorhanden') {
      var sub = h('div', { class: 'anf-sub' });
      var q = textInput('ortSuche', 'ortSuche', { type: 'search', placeholder: 'Name oder Adresse', 'aria-label': 'Ort suchen' });
      q.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); searchOrte(); } });
      add(sub, h('div', { class: 'anf-search' }, q,
        h('button', { id: 'ortSucheBtn', class: 'btn btn-secondary', attrs: { type: 'button', 'aria-label': 'Suchen' }, on: { click: searchOrte } }, icon('search'), h('span', { class: 'anf-hide-sm', text: 'Suchen' }))));
      if (S.orte === 'laedt') add(sub, h('p', { class: 'anf-muted', text: 'Suche läuft …' }));
      else if (S.orte === 'fehler') add(sub, h('p', { class: 'anf-help', text: 'Die Suche in Rentman hat nicht geklappt. Bitte erneut suchen.' }));
      else if (Array.isArray(S.orte)) {
        if (!S.orte.length) add(sub, h('p', { class: 'anf-help', text: 'Keine passenden Orte gefunden.' }));
        S.orte.forEach(function (o) {
          var v = o.visit || {};
          var adr = [[v.street, v.number].filter(Boolean).join(' '), [v.postalcode, v.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
          add(sub, radio('ortId', String(o.id), F.ortId === String(o.id), o.name || ('Kontakt ' + o.id), adr || null, function () { F.ortId = String(o.id); F.ortManuell = true; updateButton(); }));
        });
      }
      add(fs, sub);
    }
    add(fs, radio('ort', 'neu', F.ort === 'neu', 'Neuer Ort', 'wird im Ordner Veranstaltungsorte angelegt', pick('neu')));
    if (F.ort === 'neu') {
      add(fs, h('div', { class: 'anf-sub' },
        field('Name des Orts', 'ortName', 'ortName', { maxlength: 200, placeholder: 'z. B. Messe München' }),
        h('div', { class: 'anf-two anf-two-street' }, field('Straße', 'ortStrasse', 'ortStrasse'), field('Hausnummer', 'ortHausnummer', 'ortHausnummer')),
        h('div', { class: 'anf-two anf-two-city' }, field('PLZ', 'ortPlz', 'ortPlz', { inputmode: 'numeric' }), field('Stadt', 'ortOrt', 'ortOrt'))));
    }
    return fs;
  }

  // ===== Prüfen und Absenden =====
  function missing() {
    var F = S.form, f = S.d.anfrage.fortschritt;
    var unsicher = f && f.unsicher && f.unsicher.schritt;
    if (unsicher) {
      if (!F.unsicher) return 'Bitte zuerst bestätigen, was du in Rentman gefunden hast.';
      if (F.unsicher === 'gefunden' && !/^\d+$/.test(F.unsicherId.trim())) return 'Bitte die Rentman-ID eingeben.';
    }
    if (!F.projektname.trim()) return 'Bitte einen Projektnamen eingeben.';
    if (!F.kunde) return 'Bitte einen Kunden wählen oder einen neuen anlegen.';
    if (F.kunde === 'neu' && !F.kName.trim()) return 'Bitte einen Namen für den neuen Kunden eingeben.';
    var firma = F.kunde === 'neu' ? F.art === 'company' : (S.kunden || []).some(function (k) { return String(k.id) === F.kunde && k.type === 'company'; });
    if (firma && F.kunde !== 'neu' && !F.ap) return 'Bitte einen Ansprechpartner wählen oder neu anlegen.';
    if (firma && (F.kunde === 'neu' || F.ap === 'neu') && !F.apVorname.trim() && !F.apNachname.trim()) return 'Bitte einen Namen für den Ansprechpartner eingeben.';
    if (!firma && F.kunde !== 'neu' && F.ap === 'neu' && !F.apVorname.trim() && !F.apNachname.trim()) return 'Bitte einen Namen für die Kontaktperson eingeben.';
    if (!F.start) return 'Bitte ein Startdatum wählen.';
    if (!F.vorlageId) return 'Bitte eine Vorlage wählen.';
    if (F.ort === 'vorhanden' && !F.ortId) return 'Bitte einen vorhandenen Ort wählen.';
    if (F.ort === 'neu' && !F.ortName.trim()) return 'Bitte einen Namen für den neuen Ort eingeben.';
    return '';
  }
  function updateButton() {
    var btn = document.getElementById('anlegenBtn');
    var hint = document.getElementById('rmHint');
    if (!btn || !S.form) return;
    var m = missing();
    btn.disabled = S.busy || !!m;
    if (hint) hint.textContent = S.busy ? '' : m;
  }

  // Die Adressfelder der Anfrage sind die Kundenadresse.
  function kundenAdresse() {
    var v = S.d.vorschlag;
    var a = { strasse: v.strasse || '', hausnummer: v.hausnummer || '', plz: v.plz || '', ort: v.ort || '' };
    return a.strasse || a.hausnummer || a.plz || a.ort ? a : null;
  }

  function body() {
    var F = S.form, n = S.d.normalisiert, v = S.d.vorschlag, a = S.d.anfrage;
    var t = function (s) { return String(s || '').trim(); };
    var b = { projektname: t(F.projektname), start: F.start, vorlageId: Number(F.vorlageId), ansprechpartner: null };
    if (F.kunde === 'neu') {
      b.kunde = { neu: { type: F.art, name: t(F.kName), email: t(F.kEmail), phone: t(F.kTelefon) } };
      if (kundenAdresse()) b.kunde.neu.adresse = kundenAdresse();
      if (F.art === 'private') {
        b.kunde.neu.firstname = t(F.kVorname); b.kunde.neu.surname = t(F.kNachname);
        // Der Auftraggeber wird Kontaktperson am Projekt (ohne Vor- und Nachname: der Name als Nachname).
        var pv = t(F.kVorname), pn = t(F.kNachname);
        if (!pv && !pn) pn = t(F.kName);
        b.ansprechpartner = { neu: { firstname: pv, lastname: pn, email: t(F.kEmail), phone: t(F.kTelefon) } };
      }
      if (F.art === 'company') {
        b.ansprechpartner = { neu: { firstname: t(F.apVorname), lastname: t(F.apNachname), email: t(F.kEmail), phone: t(F.kTelefon) } };
      }
    } else {
      b.kunde = { id: Number(F.kunde) };
      var hit = (S.kunden || []).find(function (k) { return String(k.id) === F.kunde; });
      if (hit && (hit.type === 'company' || hit.type === 'private')) {
        if (F.ap === 'neu') b.ansprechpartner = { neu: { firstname: t(F.apVorname), lastname: t(F.apNachname), email: n.email || '', phone: n.telefon || '' } };
        else if (F.ap) b.ansprechpartner = { id: Number(F.ap) };
      }
    }
    if (F.ort === 'kunde') b.ort = { art: 'kunde', strasse: v.strasse || '', hausnummer: v.hausnummer || '', plz: v.plz || '', ort: v.ort || '' };
    else if (F.ort === 'vorhanden') b.ort = { art: 'vorhanden', id: Number(F.ortId) };
    else if (F.ort === 'neu') b.ort = { art: 'neu', name: t(F.ortName), strasse: t(F.ortStrasse), hausnummer: t(F.ortHausnummer), plz: t(F.ortPlz), ort: t(F.ortOrt) };
    else b.ort = { art: 'keiner' };
    if (a.status === 'in_arbeit') b.fortsetzen = true;
    var f = a.fortschritt;
    if (f && f.unsicher && F.unsicher) {
      b.bestaetigt = { schritt: f.unsicher.schritt, vorhandeneId: F.unsicher === 'gefunden' ? Number(F.unsicherId.trim()) : null };
    }
    return b;
  }

  function submit() {
    if (S.busy || missing()) { updateButton(); return; }
    var id = S.id;
    S.busy = true; S.error = null;
    renderPanel();
    api('POST', API + '/' + id + '/anlegen', body()).then(function (r) {
      if (S.id !== id) return;
      S.busy = false;
      if (r.ok) {
        S.result = r.data;
        S.d.anfrage.status = 'angelegt';
        renderDetail();
        loadDetail(id);   // holt „von … am …“
        var res = document.getElementById('rmResult');
        if (res) res.scrollIntoView({ block: 'nearest' });
        return;
      }
      S.error = r.data.error || 'Das Anlegen hat nicht geklappt.';
      S.form.unsicher = ''; S.form.unsicherId = '';
      if (r.data.fortschritt) S.d.anfrage.fortschritt = r.data.fortschritt;
      // Stand neu laden (Status, Fortschritt, Link); die Eingaben im Formular bleiben
      loadDetail(id).then(function () {
        var err = document.getElementById('rmError');
        if (err) err.scrollIntoView({ block: 'nearest' });
      });
    });
  }

  function reject() {
    var id = S.id;
    S.error = null;
    api('POST', API + '/' + id + '/ablehnen').then(function (r) {
      if (S.id !== id) return;
      if (!r.ok) S.error = r.data.error || 'Ablehnen hat nicht geklappt.';
      loadDetail(id);
    });
  }
  function markCalled() {
    var id = S.id;
    S.error = null;
    api('POST', API + '/' + id + '/zurueckgerufen').then(function (r) {
      if (S.id !== id) return;
      if (!r.ok) S.error = r.data.error || 'Das hat nicht geklappt.';
      loadDetail(id);
    });
  }
  function reopen() {
    var id = S.id;
    S.error = null;
    api('POST', API + '/' + id + '/oeffnen').then(function (r) {
      if (S.id !== id) return;
      if (!r.ok) S.error = r.data.error || 'Wieder öffnen hat nicht geklappt.';
      loadDetail(id);
    });
  }

  // ===== Rentman lesen =====
  function loadVorlagen() {
    if (Array.isArray(S.vorlagen) || S.vorlagen === 'laedt') return;
    S.vorlagen = 'laedt';
    api('GET', API + '/vorlagen').then(function (r) {
      S.vorlagen = r.ok && Array.isArray(r.data) ? r.data : 'fehler';
      renderPanel();
    });
  }
  function loadKunden() {
    var id = S.id;
    S.kunden = 'laedt';
    renderPanel();
    api('GET', API + '/' + id + '/kunden').then(function (r) {
      if (S.id !== id) return;
      S.kunden = r.ok && Array.isArray(r.data) ? r.data : 'fehler';
      if (S.form && !S.form.kunde && Array.isArray(S.kunden) && !S.kunden.length) S.form.kunde = 'neu';
      renderPanel();
    });
  }
  // Ansprechpartner aus der Anfrage: vorhandene Person (Name oder E-Mail gleich) wählen, sonst neu vorausfüllen.
  function apVorschlag(k) {
    var F = S.form, v = S.d.vorschlag, list = S.personen[k.id];
    if (!F || F.ap || F.kunde !== String(k.id) || !Array.isArray(list)) return;
    var privat = k.type === 'private';
    var vn = privat ? (v.vorname || F.kVorname) : v.apVorname, nn = privat ? (v.nachname || F.kNachname) : v.apNachname;
    var name = lower([vn, nn].join(' ').replace(/\s+/g, ' ').trim()), mail = lower(S.d.normalisiert.email);
    var hit = list.find(function (p) {
      return (name && lower([p.firstname, p.lastname].filter(Boolean).join(' ')) === name) || (mail && lower(p.email) === mail);
    });
    if (hit) F.ap = String(hit.id);
    else if (name) {
      F.ap = 'neu';
      if (privat && !F.apVorname.trim() && !F.apNachname.trim()) { F.apVorname = vn || ''; F.apNachname = nn || ''; }
    }
  }
  function loadPersonen(k) {
    if ((k.type !== 'company' && k.type !== 'private') || Array.isArray(S.personen[k.id]) || S.personen[k.id] === 'laedt') return;
    S.personen[k.id] = 'laedt';
    api('GET', API + '/kontakte/' + k.id + '/personen').then(function (r) {
      S.personen[k.id] = r.ok && Array.isArray(r.data) ? r.data : 'fehler';
      apVorschlag(k);
      renderPanel();
    });
  }
  // Vorschlag für den Ort aus dem Veranstaltungsort der Anfrage (leer oder „gleich wie Adresse“: an der Kundenadresse).
  // Gilt, bis jemand selbst einen Ort wählt.
  function ortVorschlag() {
    var loc = S.d.vorschlag.veranstaltungsort || {};
    if (loc.art === 'keiner') return { art: 'keiner', grund: 'In der Anfrage steht keine Adresse. Den Ort setzt ihr später in Rentman.' };
    if (loc.art === 'kunde') {
      return { art: 'kunde', grund: loc.text ? 'Laut Anfrage („' + loc.text + '“) ist die Veranstaltung an der Adresse des Kunden.'
        : 'Kein eigener Veranstaltungsort angegeben: Die Veranstaltung ist an der Adresse des Kunden.' };
    }
    if (S.orteAuto == null || S.orteAuto === 'laedt') return null;
    if (S.orteAuto === 'fehler') return { art: 'keiner', grund: 'Die Suche nach dem Veranstaltungsort in Rentman hat nicht geklappt. Bitte selbst wählen.' };
    // mit PLZ hat der Server nach der Adresse gesucht, sonst nach dem Namen: dann zählt nur der genau gleiche Name
    var name = String(loc.name || loc.text || '');
    var treffer = loc.plz ? S.orteAuto : S.orteAuto.filter(function (o) { return lower(o.name) === lower(name); });
    if (treffer.length) {
      var o = treffer[0];
      return { art: 'vorhanden', id: String(o.id), grund: 'Den Veranstaltungsort gibt es in Rentman schon als „' + (o.name || ('Kontakt ' + o.id)) + '“.' };
    }
    if (!name && loc.strasse) name = [[loc.strasse, loc.hausnummer].filter(Boolean).join(' '), loc.ort].filter(Boolean).join(', ');
    return { art: 'neu', name: name.slice(0, 200),
      grund: 'Den Veranstaltungsort „' + loc.text + '“ gibt es in Rentman noch nicht. Prüf den Namen, oder such unter „Vorhandener Ort“ danach.' };
  }
  function applyOrtVorschlag() {
    var F = S.form;
    if (!F || F.ortManuell) return;
    var s = ortVorschlag();
    if (!s) return;
    S.ortGrund = s.grund;
    if (s.art === 'vorhanden') {
      if (!Array.isArray(S.orte)) S.orte = S.orteAuto;
      F.ortId = s.id;
    }
    if (s.art === 'neu' && F.ort !== 'neu' && !F.ortName) F.ortName = s.name;
    F.ort = s.art;
  }
  function loadOrteAuto() {
    var id = S.id, loc = S.d.vorschlag.veranstaltungsort || {};
    S.ortGrund = null;
    if (loc.art !== 'eigener') { S.orteAuto = []; renderPanel(); return; }   // an der Kundenadresse: nichts zu suchen
    // mit Straße und PLZ vergleicht der Server die Adresse, sonst wird nach dem Namen gesucht
    var q = loc.strasse && loc.plz ? '' : String(loc.name || loc.text || '').slice(0, 100);
    S.orteAuto = 'laedt';
    api('GET', API + '/' + id + '/orte' + (q ? '?q=' + encodeURIComponent(q) : '')).then(function (r) {
      if (S.id !== id) return;
      S.orteAuto = r.ok && Array.isArray(r.data) ? r.data : 'fehler';
      renderPanel();
    });
  }
  function searchOrte() {
    var id = S.id;
    S.orte = 'laedt';
    renderPanel();
    api('GET', API + '/' + id + '/orte?q=' + encodeURIComponent(S.form.ortSuche.trim())).then(function (r) {
      if (S.id !== id) return;
      S.orte = r.ok && Array.isArray(r.data) ? r.data : 'fehler';
      if (Array.isArray(S.orte) && !S.orte.some(function (o) { return String(o.id) === S.form.ortId; })) S.form.ortId = '';
      renderPanel();
    });
  }

  window.addEventListener('hashchange', route);
  route();
})();

// Schalter "Darstellung" in der Kopfzeile aller Seiten und Programme (Portal, Anfragen, Catering,
// Kartengenerator, Buchhaltung). Speichert die Wahl im Konto (PUT /api/me/theme) und im Cookie
// (theme.js), damit alle Programme sie übernehmen. Steht immer links neben Push, "Zum Portal" oder
// Abmelden. Das Aussehen bringt der Schalter selbst mit (Farben über die Variablen der Seite).
(function () {
  var CSS = [
    '.theme-menu { position: relative; flex-shrink: 0; }',
    '.theme-panel.hidden { display: none; }',
    '.theme-menu-btn {',
    '  display: flex; align-items: center; justify-content: center;',
    '  width: var(--min-touch, 48px); height: var(--min-touch, 48px); padding: 0;',
    '  background: transparent; border: 2px solid var(--header-btn-line, var(--border-strong)); border-radius: var(--radius, 4px);',
    '  color: var(--text); cursor: pointer;',
    '}',
    '.theme-menu-btn:hover, .theme-menu-btn[aria-expanded="true"] { background: var(--hover); }',
    '.theme-panel {',
    '  position: absolute; right: 0; top: calc(100% + 8px); z-index: 210;',
    '  width: min(280px, calc(100vw - 24px));',
    '  background: var(--surface); border: 1px solid var(--border-strong); border-radius: var(--radius, 4px);',
    '  box-shadow: 0 12px 32px rgba(0,0,0,0.25); padding: 14px;',
    '}',
    '@media (max-width: 600px) {',
    '  .theme-menu { position: static; }',
    '  .theme-panel { right: 12px; top: calc(100% + 6px); }',
    '}',
    '.theme-panel-title { font-family: var(--f-mono, ui-monospace, monospace); font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: var(--text-secondary); margin-bottom: 10px; }',
    '.theme-options { display: flex; flex-direction: column; gap: 6px; }',
    '.theme-option {',
    '  display: flex; flex-direction: column; align-items: flex-start; gap: 1px;',
    '  width: 100%; min-height: var(--min-touch, 48px); padding: 8px 12px 8px 40px; position: relative;',
    '  background: transparent; border: 1.5px solid var(--border); border-radius: var(--radius, 4px);',
    '  color: var(--text); font: inherit; font-size: 15px; font-weight: 600; text-align: left; cursor: pointer;',
    '}',
    '.theme-option::before {',
    '  content: ""; position: absolute; left: 12px; top: 50%; width: 18px; height: 18px; margin-top: -9px;',
    '  border-radius: 50%; border: 2px solid var(--text-tertiary); box-sizing: border-box;',
    '}',
    '.theme-option[aria-checked="true"] { border-color: var(--text); border-width: 2px; }',
    '.theme-option[aria-checked="true"]::before { border: 6px solid var(--text); }',
    '.theme-option-sub { font-size: 12px; color: var(--text-secondary); }',
    '.theme-option:focus-visible, .theme-menu-btn:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }',
    '.theme-panel-note { font-size: 12px; color: var(--text-secondary); margin-top: 10px; }',
    '.theme-panel-account { border-top: 1px solid var(--border); margin-top: 12px; padding-top: 12px; }',
    '.theme-panel-account .theme-option { width: 100%; padding-left: 12px; justify-content: center; }',
    '.theme-panel-account .theme-option::before, .theme-panel-account .theme-option::after { display: none; }',
  ].join('\n');

  var OPTIONS = [
    { value: 'dark', label: 'Dunkel' },
    { value: 'light', label: 'Hell' },
    { value: 'auto', label: 'Automatisch', sub: 'wie am Gerät eingestellt' },
  ];
  var ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/></svg>';

  function el(html) { var d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }

  function addStyle() {
    if (document.getElementById('mf-theme-menu-css')) return;
    var st = document.createElement('style');
    st.id = 'mf-theme-menu-css';
    st.textContent = CSS;
    // Vorn im <head>, damit eine Seite einzelne Regeln mit eigenem CSS überschreiben kann.
    document.head.insertBefore(st, document.head.firstChild);
  }

  function build() {
    var header = document.querySelector('header');
    if (!header || !window.MFTheme || header.querySelector('.theme-menu')) return null;
    addStyle();
    var wrap = el(
      '<div class="theme-menu">' +
        '<button type="button" class="theme-menu-btn" id="themeMenuBtn" aria-haspopup="dialog" aria-expanded="false" aria-controls="themePanel" aria-label="Darstellung" title="Darstellung">' + ICON + '</button>' +
        '<div class="theme-panel hidden" id="themePanel" role="dialog" aria-label="Darstellung">' +
          '<div class="theme-panel-title">Darstellung</div>' +
          '<div class="theme-options" role="radiogroup" aria-label="Darstellung"></div>' +
          '<div class="theme-panel-note" id="themeNote">Gilt für dein Konto, auf allen Geräten.</div>' +
          (typeof window.openPasswordModal === 'function'
            ? '<div class="theme-panel-account"><button type="button" class="theme-option" id="themePasswordBtn"><span class="theme-option-label">Passwort ändern</span></button></div>'
            : '') +
        '</div>' +
      '</div>');
    var group = wrap.querySelector('.theme-options');
    OPTIONS.forEach(function (o) {
      var b = el('<button type="button" class="theme-option" role="radio" data-theme-value="' + o.value + '">' +
        '<span class="theme-option-label">' + o.label + '</span>' +
        (o.sub ? '<span class="theme-option-sub">' + o.sub + '</span>' : '') + '</button>');
      b.addEventListener('click', function () { choose(o.value); });
      group.appendChild(b);
    });
    var pwBtn = wrap.querySelector('#themePasswordBtn');
    if (pwBtn) pwBtn.addEventListener('click', function () { toggle(false); window.openPasswordModal(); });
    var anchor = header.querySelector('.portal-back') || header.querySelector('.push-menu') || header.querySelector('.logout-btn');
    if (anchor) anchor.parentNode.insertBefore(wrap, anchor);
    else header.appendChild(wrap);
    wrap.querySelector('.theme-menu-btn').addEventListener('click', function () { toggle(); });
    document.addEventListener('click', function (e) { if (!e.target.closest('.theme-menu')) toggle(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isOpen()) { toggle(false); document.getElementById('themeMenuBtn').focus(); }
    });
    mark();
    return wrap;
  }

  function isOpen() { var p = document.getElementById('themePanel'); return p && !p.classList.contains('hidden'); }

  function toggle(force) {
    var panel = document.getElementById('themePanel');
    if (!panel) return;
    var open = force !== undefined ? force : panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !open);
    document.getElementById('themeMenuBtn').setAttribute('aria-expanded', String(open));
  }

  function mark() {
    var current = window.MFTheme.get();
    var opts = document.querySelectorAll('.theme-options .theme-option');
    for (var i = 0; i < opts.length; i++) {
      opts[i].setAttribute('aria-checked', String(opts[i].getAttribute('data-theme-value') === current));
    }
  }

  function choose(value) {
    window.MFTheme.set(value);
    mark();
    var note = document.getElementById('themeNote');
    fetch('/api/me/theme', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme: value }),
    }).then(function (r) {
      if (!r.ok) throw new Error();
      if (note) note.textContent = 'Gespeichert. Gilt für dein Konto, auf allen Geräten.';
    }).catch(function () {
      if (note) note.textContent = 'Nur auf diesem Gerät übernommen. Bitte später noch einmal wählen.';
    });
  }

  // Wahl aus dem Konto übernehmen (nach /api/me), z. B. auf einem neuen Gerät.
  function sync(theme) {
    if (!theme || !window.MFTheme || theme === window.MFTheme.get()) return;
    window.MFTheme.set(theme);
    mark();
  }

  window.MFThemeMenu = { sync: sync };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();

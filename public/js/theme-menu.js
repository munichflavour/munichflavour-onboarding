// Schalter "Darstellung" in der Kopfzeile (Admin und Mitarbeiter).
// Speichert die Wahl im Konto (PUT /api/me/theme) und im Cookie (theme.js),
// damit alle Programme im Portal sie übernehmen.
(function () {
  var OPTIONS = [
    { value: 'dark', label: 'Dunkel' },
    { value: 'light', label: 'Hell' },
    { value: 'auto', label: 'Automatisch', sub: 'wie am Gerät eingestellt' },
  ];
  var ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/></svg>';

  function el(html) { var d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }

  function build() {
    var header = document.querySelector('header');
    if (!header || !window.MFTheme) return null;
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
    var anchor = header.querySelector('.push-menu') || header.querySelector('.logout-btn');
    header.insertBefore(wrap, anchor);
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

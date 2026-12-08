// Darstellung (Hell/Dunkel/Automatisch). Wird im <head> vor dem Stylesheet geladen,
// damit beim Seitenaufbau sofort die richtigen Farben gelten. Die Wahl liegt im
// Cookie mf_theme, damit auch Catering, Kartengenerator und Buchhaltung sie lesen.
(function () {
  var KEY = 'mf_theme';
  var VALID = ['dark', 'light', 'auto'];
  var COLORS = { dark: '#000000', light: '#f4f4f5' };
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

  function readPref() {
    var m = document.cookie.match(/(?:^|;\s*)mf_theme=([a-z]+)/);
    var v = m ? m[1] : 'dark';
    return VALID.indexOf(v) >= 0 ? v : 'dark';
  }

  function resolve(pref) {
    if (pref === 'auto') return media && media.matches ? 'light' : 'dark';
    return pref;
  }

  function apply() {
    var mode = resolve(readPref());
    var root = document.documentElement;
    root.setAttribute('data-theme', mode);
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', COLORS[mode]);
    return mode;
  }

  function set(pref) {
    if (VALID.indexOf(pref) < 0) pref = 'dark';
    document.cookie = KEY + '=' + pref + '; path=/; max-age=31536000; SameSite=Lax';
    return apply();
  }

  apply();
  // meta theme-color steht im <head> nach diesem Skript: nach dem Parsen nachziehen.
  document.addEventListener('DOMContentLoaded', apply);
  if (media) {
    var onChange = function () { if (readPref() === 'auto') apply(); };
    if (media.addEventListener) media.addEventListener('change', onChange);
    else if (media.addListener) media.addListener(onChange);
  }

  window.MFTheme = { get: readPref, mode: function () { return resolve(readPref()); }, set: set };
})();

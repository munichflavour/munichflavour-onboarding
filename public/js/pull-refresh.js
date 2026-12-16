// Runterziehen zum Aktualisieren, nur in der installierten App vom Home-Bildschirm: iOS bietet es dort nicht an,
// in Safari bleibt das eingebaute Ziehen. Ganz oben weit genug ziehen und loslassen lädt die Seite neu.
// Gesperrt, solange ein Fenster offen ist oder ein Feld den Fokus hat; nicht gespeicherte Eingaben fragen vorher nach.
// Als nicht gespeichert gilt ein geändertes Textfeld der Seite, auch in einer gerade ausgeblendeten Unterseite, aber nicht
// in einem geschlossenen Fenster. Seiten, die Eingaben selbst als Entwurf sichern (Abschlussliste), tragen data-pull-entwurf am <body>.
(function () {
  const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  if (!standalone || !document.body) return;

  const START = 8;          // ab so vielen Pixeln Zug nach unten gilt die Geste
  const READY = 64;         // Weg des Anzeigers, ab dem Loslassen neu lädt (etwa doppelter Fingerweg)
  const MAX = 96;
  const TEXT_TYPES = ['text', 'email', 'tel', 'url', 'number', 'date', 'time', 'datetime-local', 'month', 'password', 'textarea'];

  const ptr = document.createElement('div');
  ptr.className = 'ptr';
  ptr.setAttribute('aria-hidden', 'true');
  ptr.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M12 4v14M6 12l6 6 6-6"/></svg>';
  document.body.appendChild(ptr);

  let startY = null, startX = 0, active = false, dist = 0;

  const atTop = () => (window.scrollY || document.documentElement.scrollTop || 0) <= 0;
  function blocked() {
    if (document.querySelector('.modal-overlay:not(.hidden), [role="dialog"]:not(.hidden)')) return true;
    const a = document.activeElement;
    return !!(a && a !== document.body && a.matches('input, textarea, select, [contenteditable="true"]'));
  }
  function unsaved() {
    if (document.body.hasAttribute('data-pull-entwurf')) return false;
    return [...document.querySelectorAll('input, textarea')].some(f =>
      TEXT_TYPES.includes(f.type) && !f.readOnly && !f.disabled && !f.closest('.modal-overlay') && f.value !== f.defaultValue);
  }

  function show(d) {
    dist = d;
    ptr.style.transform = `translate(-50%, ${d * 1.6 - 40}px)`;   // unter die Kopfzeile
    ptr.style.opacity = String(Math.min(1, d / READY));
    ptr.classList.toggle('ptr-ready', d >= READY);
  }
  function reset() {
    startY = null; active = false;
    ptr.classList.add('ptr-back');
    show(0);
    setTimeout(() => ptr.classList.remove('ptr-back'), 200);
  }

  document.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || !atTop() || blocked()) { startY = null; return; }
    startY = e.touches[0].clientY; startX = e.touches[0].clientX; active = false;
  }, { passive: true });

  document.addEventListener('touchmove', e => {
    if (startY === null) return;
    const dy = e.touches[0].clientY - startY, dx = e.touches[0].clientX - startX;
    if (!active) {
      if (dy < 0 || Math.abs(dx) > dy) { startY = null; return; }   // hoch oder seitwärts: normales Wischen
      if (dy < START) return;
      if (!atTop()) { startY = null; return; }
      active = true;
    }
    if (e.cancelable) e.preventDefault();                           // kein Gummiband, die Seite bleibt stehen
    show(Math.min(MAX, (dy - START) * 0.5));
  }, { passive: false });

  function end() {
    if (!active) { startY = null; return; }
    if (dist < READY) { reset(); return; }
    if (unsaved() && !window.confirm('Deine Eingaben sind noch nicht gespeichert und gehen beim Neuladen verloren. Trotzdem neu laden?')) { reset(); return; }
    startY = null; active = false;
    ptr.classList.add('ptr-loading');
    ptr.querySelector('path').setAttribute('d', 'M20 12a8 8 0 1 1-8-8');
    show(READY);
    window.location.reload();
  }
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', reset);
})();

// Einrichtung nach dem Einladungslink: zeigt passend zum Gerät, wie die App auf den Home-Bildschirm kommt und
// dass man sich darin anmeldet (auf dem iPhone teilt die installierte App die Anmeldung nicht mit Safari).
// Ohne Token und ohne Anmeldung nutzbar, damit „Link kopieren“ in Safari weiterführt. In der App selbst: zur Anmeldung.
(function () {
  var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  if (standalone) { location.replace('/login.html'); return; }

  var $ = function (id) { return document.getElementById(id); };
  var ua = navigator.userAgent || '';
  var ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var android = /Android/.test(ua);
  var device = ios ? 'ios' : android ? 'android' : 'desktop';
  var url = location.origin + '/einrichten.html';

  $(device === 'ios' ? 'setupIos' : device === 'android' ? 'setupAndroid' : 'setupDesktop').classList.remove('hidden');
  if (device === 'desktop') {
    $('setupUrl').textContent = url;
    $('stepLogin').classList.add('hidden');
    $('intro').textContent = 'Am besten richtest du die App gleich am Handy ein.';
    $('skipLink').textContent = 'Am Computer im Browser weiter';
  }

  try {
    if (sessionStorage.getItem('mf-passwort-neu')) $('pwDone').classList.remove('hidden');
  } catch (e) { /* ohne Speicher: keine Bestätigung */ }

  // Anmeldetext, mit Benutzernamen, wenn diese Sitzung angemeldet ist (direkt nach dem Passwort).
  function loginText(username) {
    var p = $('loginText');
    p.textContent = '';
    p.append(ios
      ? 'Öffne die App über das neue Symbol „Munich Flavour“ auf deinem Home-Bildschirm. Sie fragt einmal nach der Anmeldung: '
      : 'Öffne die App über das neue Symbol „Munich Flavour“. Fragt sie nach der Anmeldung, gib ein: ');
    if (username) {
      p.append('Benutzername ');
      var b = document.createElement('strong');
      b.textContent = username;
      p.append(b, ' und dein neues Passwort.');
    } else {
      p.append('deinen Benutzernamen aus der Nachricht und dein Passwort.');
    }
  }
  loginText(null);

  fetch('/api/me').then(function (r) { return r.ok ? r.json() : null; }).then(function (me) {
    if (!me) return;
    loginText(me.username);
    var first = String(me.full_name || '').split(' ')[0];
    if (first) $('title').textContent = 'Fast geschafft, ' + first;
    $('skipLink').href = me.role === 'admin' ? '/admin.html' : '/employee.html';
  }).catch(function () { /* ohne Verbindung bleibt der allgemeine Text */ });

  Array.prototype.forEach.call(document.querySelectorAll('.copy-link'), function (btn) {
    btn.addEventListener('click', function () {
      var done = function () { btn.textContent = 'Link kopiert'; };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, function () { window.prompt('Link zum Kopieren:', url); });
      } else {
        window.prompt('Link zum Kopieren:', url);
      }
    });
  });

  // Android/Chrome: eigener Knopf, sobald Chrome das Installieren anbietet.
  var installEvent = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installEvent = e;
    if (device !== 'android') return;
    $('installBtn').classList.remove('hidden');
    $('androidSteps').classList.add('hidden');
    $('androidShot').classList.add('hidden');
  });
  $('installBtn').addEventListener('click', function () {
    if (!installEvent) return;
    installEvent.prompt();
    installEvent = null;
    $('installBtn').classList.add('hidden');
  });
})();

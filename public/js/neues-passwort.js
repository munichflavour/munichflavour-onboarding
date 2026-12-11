// Einmaliger Pflichtwechsel: Wer noch ein Passwort nach dem alten Schema hat, vergibt hier ein eigenes.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var home = '/employee.html';
  function fail(msg) { $('error').textContent = msg; $('error').classList.remove('hidden'); }

  fetch('/api/me').then(function (r) {
    if (r.status === 401) { location.replace('/login.html'); return null; }
    return r.json();
  }).then(function (me) {
    if (me && me.role === 'admin') home = '/admin.html';
    if (me && !me.mustChangePassword) location.replace(home);
    else $('current').focus();
  }).catch(function () {});

  $('pwForm').addEventListener('submit', function (e) {
    e.preventDefault();
    $('error').classList.add('hidden');
    var current = $('current').value;
    var password = $('password').value;
    if (!current) return fail('Bitte dein bisheriges Passwort eingeben.');
    if (password.length < 10) return fail('Das neue Passwort muss mindestens 10 Zeichen haben.');
    if (password !== $('repeat').value) return fail('Die beiden neuen Passwörter sind nicht gleich.');
    var btn = $('submitBtn');
    btn.disabled = true;
    fetch('/api/me/password', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ current: current, password: password }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, data: d }; }); })
      .then(function (r) {
        btn.disabled = false;
        if (r.status === 401) return location.replace('/login.html');
        if (!r.ok) return fail(r.data.error || 'Das Passwort konnte nicht gespeichert werden.');
        location.replace(home);
      })
      .catch(function () { btn.disabled = false; fail('Keine Verbindung. Bitte erneut versuchen.'); });
  });

  $('logoutBtn').addEventListener('click', function () {
    fetch('/api/logout', { method: 'POST' }).finally(function () { location.replace('/login.html'); });
  });
})();

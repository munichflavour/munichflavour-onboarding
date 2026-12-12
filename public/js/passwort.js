// Einladungslink: /passwort.html#<token>. Der Mitarbeiter vergibt hier sein Passwort und ist danach angemeldet.
(function () {
  var token = location.hash.slice(1);
  // Den Token nicht in der Adresszeile oder im Verlauf stehen lassen.
  if (token) history.replaceState(null, '', location.pathname);

  var $ = function (id) { return document.getElementById(id); };
  function fail(msg, gone) {
    $('error').textContent = msg;
    $('error').classList.remove('hidden');
    if (gone) {
      $('title').textContent = 'Link nicht mehr gültig';
      $('intro').textContent = 'Die Geschäftsleitung kann dir jederzeit einen neuen Link schicken. Hast du schon ein Passwort, melde dich einfach an.';
      $('pwForm').classList.add('hidden');
      $('toLogin').classList.remove('hidden');
    }
  }
  function post(url, body) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (data) { return { status: r.status, ok: r.ok, data: data }; }); });
  }

  if (!token) { fail('In diesem Link fehlt etwas. Öffne bitte den ganzen Link aus deiner Nachricht.', true); return; }

  post('/api/invite/info', { token: token }).then(function (r) {
    if (!r.ok) return fail(r.data.error || 'Der Link konnte nicht geprüft werden.', r.status === 410);
    var first = r.data.fullName.split(' ')[0];
    $('title').textContent = r.data.reset ? 'Neues Passwort vergeben' : 'Willkommen, ' + first;
    $('intro').textContent = r.data.reset
      ? 'Dein Passwort wurde zurückgesetzt. Vergib jetzt ein neues.'
      : 'Vergib dein Passwort für die App von Munich Flavour. Merk dir auch deinen Benutzernamen, du brauchst ihn bei jeder Anmeldung.';
    $('username').value = r.data.username;
    $('pwForm').classList.remove('hidden');
    $('password').focus();
  }).catch(function () { fail('Keine Verbindung. Bitte lade die Seite neu.'); });

  $('pwForm').addEventListener('submit', function (e) {
    e.preventDefault();
    $('error').classList.add('hidden');
    var password = $('password').value;
    if (password.length < 10) return fail('Das Passwort muss mindestens 10 Zeichen haben.');
    if (password !== $('repeat').value) return fail('Die beiden Passwörter sind nicht gleich.');
    var btn = $('submitBtn');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>';
    post('/api/invite/accept', { token: token, password: password }).then(function (r) {
      if (!r.ok) {
        btn.disabled = false;
        btn.textContent = 'Passwort speichern und anmelden';
        return fail(r.data.error || 'Das Passwort konnte nicht gespeichert werden.', r.status === 410);
      }
      location.replace(r.data.role === 'admin' ? '/admin.html' : '/employee.html');
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = 'Passwort speichern und anmelden';
      fail('Keine Verbindung. Bitte erneut versuchen.');
    });
  });
})();

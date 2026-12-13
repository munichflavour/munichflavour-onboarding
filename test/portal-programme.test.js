const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

// Programm-Freigaben: Mitarbeiter bekommen einzelne Programme (Kartengenerator, Catering-Kalkulator),
// ohne Admin zu werden.
let P, admin, lisa, lisaId;
test.before(async () => {
  P = await startPortal();
  P.addUser('chef', 'chefpass1', 'admin', 'Chef');
  admin = P.client(); await admin.login('chef', 'chefpass1');
  lisaId = P.addUser('lisa', 'lisapass1', 'employee', 'Lisa');
  lisa = P.client(); await lisa.login('lisa', 'lisapass1');
});
test.after(() => P.close());

const setPrograms = (programs, id = lisaId, who = admin) =>
  who.call('PUT', `/api/admin/employees/${id}/programs`, { programs });

test('ohne Freigabe: kein Kartengenerator, kein Catering-Kalkulator', async () => {
  assert.deepEqual((await lisa.call('GET', '/api/me')).json.programs, []);
  assert.equal((await lisa.call('GET', '/karten/api/einstellungen')).status, 403);
  assert.equal((await lisa.call('GET', '/api/catering/lock-status')).status, 403);
  const page = await lisa.call('GET', '/karten/');
  assert.equal(page.status, 403, 'angemeldet ohne Freigabe: Hinweis statt Login-Schleife');
  assert.match(page.text, /keine Freigabe/);
  assert.equal((await lisa.call('GET', '/catering/')).status, 403);
});

test('Admin gibt den Kartengenerator frei: Mitarbeiter kommt durch, sofort ohne neues Anmelden', async () => {
  assert.equal((await setPrograms(['karten'])).status, 200);
  assert.deepEqual((await lisa.call('GET', '/api/me')).json.programs, ['karten']);
  // 503 = an der Berechtigung vorbei, nur der Dienst ist im Test nicht eingerichtet
  assert.equal((await lisa.call('GET', '/karten/api/einstellungen')).status, 503);
  assert.equal((await lisa.call('GET', '/api/catering/lock-status')).status, 403, 'Catering bleibt gesperrt');
  const emp = (await admin.call('GET', '/api/admin/employees')).json.find(e => e.id === lisaId);
  assert.deepEqual(emp.programs, ['karten']);
});

test('Catering-Freigabe: Zugang, aber das Catering-Passwort gilt weiterhin', async () => {
  assert.equal((await setPrograms(['karten', 'catering'])).status, 200);
  assert.deepEqual((await lisa.call('GET', '/api/me')).json.programs.sort(), ['catering', 'karten']);
  const st = await lisa.call('GET', '/api/catering/lock-status');
  assert.equal(st.status, 200);
  assert.equal(st.json.unlocked, false);
  assert.equal((await lisa.call('GET', '/api/catering/status')).status, 423);
});

test('Freigabe entziehen wirkt beim nächsten Aufruf', async () => {
  assert.equal((await setPrograms([])).status, 200);
  assert.equal((await lisa.call('GET', '/karten/api/einstellungen')).status, 403);
  assert.equal((await lisa.call('GET', '/api/catering/lock-status')).status, 403);
});

test('ungültige Eingaben und fehlende Rechte', async () => {
  assert.equal((await setPrograms(['buchhaltung'])).status, 400);
  assert.equal((await setPrograms('karten')).status, 400);
  assert.equal((await setPrograms(['karten'], 9999)).status, 404);
  assert.equal((await setPrograms(['karten'], lisaId, lisa)).status, 403, 'Mitarbeiter darf sich nichts selbst freigeben');
  const chefId = P.db.prepare("SELECT id FROM users WHERE username = 'chef'").get().id;
  // Für Admins gilt hier die Liste der Admin-Programme (test/admin-programme.test.js), Mitarbeiter-Schlüssel allein reichen nicht.
  assert.equal((await setPrograms(['quatsch'], chefId)).status, 400);
});

test('Mitarbeiter löschen entfernt auch die Freigaben', async () => {
  const id = P.addUser('tom', 'tompass12');
  assert.equal((await setPrograms(['karten'], id)).status, 200);
  assert.equal((await admin.call('DELETE', `/api/admin/employees/${id}`)).status, 200);
  assert.equal(P.db.prepare('SELECT COUNT(*) AS n FROM user_programs WHERE user_id = ?').get(id).n, 0);
});

test('Zurück aus einem Programm: Admin zu "Programme", Mitarbeiter zur Startseite', async () => {
  assert.equal((await admin.call('GET', '/zurueck')).headers.get('location'), '/admin.html#programme');
  assert.equal((await lisa.call('GET', '/zurueck')).headers.get('location'), '/employee.html');
  assert.equal((await P.client().call('GET', '/zurueck')).headers.get('location'), '/login.html');
});

test('Rentman-Diagnose nur für Admins, auch bei Catering-Freigabe und entsperrtem Kalkulator (S2)', async () => {
  assert.equal((await setPrograms(['catering'])).status, 200);
  process.env.CATERING_OHNE_PASSWORT = '1';   // Kalkulator gilt als entsperrt
  try {
    const st = await lisa.call('GET', '/api/catering/status');
    assert.equal(st.status, 200);
    assert.equal(st.json.admin, false);
    assert.equal((await lisa.call('GET', '/api/catering/rentman/diagnose/1')).status, 403);
    assert.equal((await admin.call('GET', '/api/catering/status')).json.admin, true);
    // Admin kommt an der Berechtigung vorbei (503: Rentman ist im Test nicht eingerichtet)
    assert.equal((await admin.call('GET', '/api/catering/rentman/diagnose/1')).status, 503);
  } finally {
    delete process.env.CATERING_OHNE_PASSWORT;
    await setPrograms([]);
  }
});

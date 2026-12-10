// T3: Jede Route unter /api/admin/ ist nur für Admins. Die Liste kommt aus der Routentabelle von Express,
// damit auch neue Routen automatisch geprüft werden, wenn jemand requireAdmin vergisst.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');

let P, employee, adminRoutes;
test.before(async () => {
  P = await startPortal();
  P.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  P.addUser('test.mitarbeiter', 'pw-mitarbeiter-1');
  employee = P.client(); await employee.login('test.mitarbeiter', 'pw-mitarbeiter-1');
  adminRoutes = P.app._router.stack
    .filter(l => l.route && typeof l.route.path === 'string' && l.route.path.startsWith('/api/admin/'))
    .flatMap(l => Object.keys(l.route.methods).map(m => ({ method: m.toUpperCase(), path: l.route.path })));
});
test.after(() => P.close());

// Platzhalter wie :id durch eine vorhandene ID ersetzen (1 ist der Admin, 2 der Mitarbeiter)
const concrete = p => p.replace(/:[A-Za-z_]+/g, '2');

test('Routentabelle enthält die Admin-Routen, kein Router ist unter /api/admin eingehängt', () => {
  assert.ok(adminRoutes.length >= 20, `nur ${adminRoutes.length} Admin-Routen gefunden`);
  for (const r of ['GET /api/admin/employees', 'DELETE /api/admin/employees/:id', 'PUT /api/admin/settings', 'POST /api/admin/access-codes']) {
    assert.ok(adminRoutes.some(a => `${a.method} ${a.path}` === r), `${r} fehlt in der Liste`);
  }
  // Ein eingehängter Router würde oben nicht gefunden; dann muss dieser Test erweitert werden.
  const routers = P.app._router.stack.filter(l => !l.route && l.name === 'router' && l.regexp.test('/api/admin/x'));
  assert.equal(routers.length, 0, 'Router unter /api/admin: Test erweitern');
});

for (const who of ['anonym', 'mitarbeiter']) {
  test(`jede /api/admin/-Route lehnt ${who === 'anonym' ? 'Nicht-Angemeldete' : 'Mitarbeiter'} ab`, async () => {
    const c = who === 'anonym' ? P.client() : employee;
    const failures = [];
    for (const { method, path } of adminRoutes) {
      const r = await c.call(method, concrete(path), method === 'GET' ? undefined : {});
      if (![401, 403].includes(r.status)) failures.push(`${method} ${path}: ${r.status}`);
    }
    assert.deepEqual(failures, []);
    assert.ok(P.db.prepare("SELECT id FROM users WHERE username = 'test.mitarbeiter'").get(), 'Mitarbeiter nicht gelöscht');
  });
}

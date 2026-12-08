const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startPortal } = require('./portal-helpers');

let portal;
test.before(async () => { portal = await startPortal(); portal.addUser('lisa', 'test1234'); });
test.after(() => portal.close());

test('Darstellung: Standard dunkel, pro Person speicherbar, ungültige Werte abgelehnt', async () => {
  const lisa = portal.client();
  await lisa.login('lisa', 'test1234');
  assert.equal((await lisa.call('GET', '/api/me')).json.theme, 'dark');
  for (const t of ['light', 'auto', 'dark', 'light']) {
    const r = await lisa.call('PUT', '/api/me/theme', { theme: t });
    assert.equal(r.status, 200, t);
    assert.equal(r.json.theme, t);
  }
  assert.equal((await lisa.call('GET', '/api/me')).json.theme, 'light');
  for (const bad of ['blau', '', null, 3]) assert.equal((await lisa.call('PUT', '/api/me/theme', { theme: bad })).status, 400, String(bad));
  // Auf einem anderen Gerät gilt dieselbe Einstellung
  const handy = portal.client();
  await handy.login('lisa', 'test1234');
  assert.equal((await handy.call('GET', '/api/me')).json.theme, 'light');
  assert.equal((await portal.client().call('PUT', '/api/me/theme', { theme: 'light' })).status, 401);
});

test('Darstellung: jede Portalseite lädt theme.js im Kopf, vor dem Stylesheet', () => {
  for (const f of ['login.html', 'admin.html', 'employee.html', 'view.html']) {
    const html = fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');
    const i = html.indexOf('<script src="/js/theme.js"></script>');
    assert.ok(i > 0 && i < html.indexOf('</head>'), f);
    assert.ok(i < html.indexOf('stylesheet'), `${f}: vor dem CSS`);
  }
  for (const f of ['../modules/catering/web/index.html', '../modules/catering/lock.html']) {
    assert.match(fs.readFileSync(path.join(__dirname, f), 'utf8'), /<script src="\/js\/theme\.js"><\/script>/, f);
  }
});

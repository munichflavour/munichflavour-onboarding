// Die Programme haben kein eigenes Passwort mehr: Wer freigegeben ist, kommt mit der Anmeldung direkt hinein.
// Auch wenn die alte Variable BUCHHALTUNG_PASSWORT noch gesetzt ist, fragt nichts mehr danach.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const seen = [];
const target = http.createServer((req, res) => { seen.push(req.url); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); });
let P, chef, lisa;
const html = { headers: { accept: 'text/html,application/xhtml+xml', 'sec-fetch-dest': 'document' } };

test.before(async () => {
  await new Promise(r => target.listen(0, '127.0.0.1', r));
  process.env.BUCHHALTUNG_URL = `http://127.0.0.1:${target.address().port}`;
  process.env.BUCHHALTUNG_TOKEN = 'test-token-0123456789';
  process.env.BUCHHALTUNG_PASSWORT = 'alte-variable-noch-gesetzt';
  const { startPortal } = require('./portal-helpers');
  P = await startPortal();
  P.addUser('chef', 'geheim-passwort-1', 'admin');
  const lisaId = P.addUser('lisa', 'geheim-passwort-2', 'employee');
  chef = P.client(); lisa = P.client();
  await chef.login('chef', 'geheim-passwort-1');
  await lisa.login('lisa', 'geheim-passwort-2');
  assert.equal((await chef.call('PUT', `/api/admin/employees/${lisaId}/programs`, { programs: ['catering'] })).status, 200);
  P.db.prepare("INSERT INTO anfragen (quelle, eingang_at, felder, status) VALUES ('hand', ?, '[]', 'neu')").run(new Date().toISOString());
});
test.after(async () => { delete process.env.BUCHHALTUNG_PASSWORT; target.close(); await P.close(); });

test('Buchhaltung und Finanzen gehen ohne Passwort auf', async () => {
  seen.length = 0;
  for (const p of ['/buchhaltung/', '/buchhaltung/finanzen']) {
    const r = await chef.call('GET', p, undefined, html);
    assert.equal(r.status, 200, p);
    assert.doesNotMatch(r.text, /Passwort erforderlich/, p);
  }
  assert.equal((await chef.call('GET', '/buchhaltung/api/documents')).status, 200);
  assert.deepEqual(seen, ['/', '/finanzen', '/api/documents']);
});

test('Anfragen gehen ohne Passwort auf', async () => {
  const page = await chef.call('GET', '/anfragen/', undefined, html);
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.text, /Passwort erforderlich/);
  const list = await chef.call('GET', '/api/anfragen');
  assert.equal(list.status, 200);
  assert.equal(list.json.anfragen.length, 1);
});

test('Catering-Kalkulator geht ohne Passwort auf, für Admin und freigegebene Mitarbeiter', async () => {
  for (const who of [chef, lisa]) {
    const page = await who.call('GET', '/catering/', undefined, html);
    assert.equal(page.status, 200);
    assert.doesNotMatch(page.text, /Passwort erforderlich/);
    assert.equal((await who.call('GET', '/catering/core.js')).status, 200);
    assert.equal((await who.call('GET', '/api/catering/status')).status, 200);
  }
});

test('die alten Entsperr-Adressen und Sperrseiten gibt es nicht mehr', async () => {
  for (const p of ['/api/buchhaltung/unlock', '/api/catering/unlock']) {
    assert.notEqual((await chef.call('POST', p, { password: 'alte-variable-noch-gesetzt' })).status, 200, p);
  }
  for (const f of ['modules/buchhaltung/lock.html', 'modules/catering/lock.html', 'modules/buchhaltung/lock.js', 'modules/catering/lock.js']) {
    assert.equal(fs.existsSync(path.join(__dirname, '..', f)), false, f);
  }
});

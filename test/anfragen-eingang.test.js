const test = require('node:test');
const assert = require('node:assert/strict');
const { startPortal } = require('./portal-helpers');
const { sign } = require('./anfragen-helpers');

const SECRET = 'test-geheimnis-eingang';
process.env.ANFRAGEN_WEBHOOK_SECRET = SECRET;

let P;
const pushes = [];
test.before(async () => {
  P = await startPortal();
  P.app.locals.anfragenNotify = (a) => { pushes.push(a); };
});
test.after(() => P.close());

const payload = (over = {}) => ({
  id: 'n-1', form_name: 'anfrage', created_at: '2026-12-01T10:00:00Z',
  ordered_human_fields: [
    { name: 'name', title: 'Name', value: 'Erika Muster' },
    { name: 'anlass', title: 'Anlass', value: 'Firmenfeier' },
    { name: 'datum', title: 'Datum', value: '12.06.2027' },
    { name: 'gaeste', title: 'Gäste', value: '150' },
  ],
  ...over,
});

// Bewusst ohne Origin-Kopf, wie Netlify.
async function post(bodyObj, { secret = SECRET, raw, signature } = {}) {
  const body = raw !== undefined ? raw : JSON.stringify(bodyObj);
  const headers = { 'content-type': 'application/json' };
  const sig = signature !== undefined ? signature : sign(body, secret);
  if (sig) headers['x-webhook-signature'] = sig;
  const res = await fetch(P.base + '/api/anfragen/eingang', { method: 'POST', headers, body });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, json };
}
const count = () => P.db.prepare('SELECT COUNT(*) c FROM anfragen').get().c;

test('ohne Origin-Kopf angenommen (kein CSRF-Fehler)', async () => {
  const r = await post(payload({ id: 'n-csrf' }));
  assert.equal(r.status, 200);
});

test('gültige Meldung gespeichert, Status neu', async () => {
  pushes.length = 0;
  const r = await post(payload());
  assert.equal(r.status, 200);
  const row = P.db.prepare("SELECT * FROM anfragen WHERE netlify_id = 'n-1'").get();
  assert.equal(row.status, 'neu');
  assert.equal(row.quelle, 'netlify');
  assert.equal(row.form_name, 'anfrage');
  assert.ok(row.eingang_at);
  assert.equal(JSON.parse(row.felder).find(f => f.key === 'anlass').value, 'Firmenfeier');
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].id, row.id);
  assert.equal(pushes[0].title, 'Neue Anfrage');
  assert.equal(pushes[0].body, 'Firmenfeier · 12.06.2027 · 150 Gäste · Erika Muster');
  assert.equal(pushes[0].url, `/anfragen/#${row.id}`);
});

test('ungültige Signatur 401, nichts gespeichert', async () => {
  const before = count();
  const r = await post(payload({ id: 'n-bad' }), { secret: 'falsch' });
  assert.equal(r.status, 401);
  const r2 = await post(payload({ id: 'n-bad' }), { signature: '' });
  assert.equal(r2.status, 401);
  assert.equal(count(), before);
});

test('gültige Signatur, aber kein JSON: 400, nichts gespeichert', async () => {
  const before = count();
  const r = await post(null, { raw: 'kein json{' });
  assert.equal(r.status, 400);
  assert.equal(count(), before);
});

test('ohne Geheimnis 503', async () => {
  delete process.env.ANFRAGEN_WEBHOOK_SECRET;
  try {
    const before = count();
    const r = await post(payload({ id: 'n-503' }));
    assert.equal(r.status, 503);
    assert.equal(count(), before);
  } finally { process.env.ANFRAGEN_WEBHOOK_SECRET = SECRET; }
});

test('gleiche Meldung zweimal: eine Zeile, ein Push', async () => {
  pushes.length = 0;
  const p = payload({ id: 'n-dup' });
  assert.equal((await post(p)).status, 200);
  assert.equal((await post(p)).status, 200);
  assert.equal(P.db.prepare("SELECT COUNT(*) c FROM anfragen WHERE netlify_id = 'n-dup'").get().c, 1);
  assert.equal(pushes.length, 1);
});

test('anderes Formular ignoriert', async () => {
  const before = count();
  const r = await post(payload({ id: 'n-other', form_name: 'newsletter' }));
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ignoriert: true });
  assert.equal(count(), before);
});

test('Feld mit 6000 Zeichen gekürzt gespeichert', async () => {
  const p = payload({ id: 'n-long' });
  p.ordered_human_fields.push({ name: 'nachricht', title: 'Nachricht', value: 'x'.repeat(6000) });
  assert.equal((await post(p)).status, 200);
  const row = P.db.prepare("SELECT felder FROM anfragen WHERE netlify_id = 'n-long'").get();
  assert.equal(JSON.parse(row.felder).find(f => f.key === 'nachricht').value.length, 5000);
});

test('Push-Fehler lässt den Eingang nicht scheitern', async () => {
  P.app.locals.anfragenNotify = () => { throw new Error('boom'); };
  try {
    const r = await post(payload({ id: 'n-pushfail' }));
    assert.equal(r.status, 200);
    assert.ok(P.db.prepare("SELECT 1 FROM anfragen WHERE netlify_id = 'n-pushfail'").get());
  } finally { P.app.locals.anfragenNotify = (a) => { pushes.push(a); }; }
});

// Die Pause in der Glocke gilt nur für Mitarbeiter. Admin-Mitteilungen (neue Anfrage, neue Auslage) kommen trotzdem.
const test = require('node:test');
const assert = require('node:assert/strict');
const webpush = require('web-push');
const { startPortal } = require('./portal-helpers');
const { sign } = require('./anfragen-helpers');

const SECRET = 'test-geheimnis-push';
process.env.ANFRAGEN_WEBHOOK_SECRET = SECRET;

const sent = [];
const realSend = webpush.sendNotification;
let P;
test.before(async () => {
  webpush.sendNotification = async (sub, payload) => { sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) }); return {}; };
  P = await startPortal();
  const admin = P.addUser('chef', 'geheim-passwort-1', 'admin');
  const emp = P.addUser('mit', 'geheim-passwort-2', 'employee');
  const add = P.db.prepare('INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)');
  add.run(admin, 'https://push.example.com/admin', 'k', 'a');
  add.run(emp, 'https://push.example.com/mitarbeiter', 'k', 'a');
  P.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('push_enabled', 'false')").run();
});
test.after(() => { webpush.sendNotification = realSend; return P.close(); });

test('neue Anfrage meldet sich beim Admin, auch wenn Mitarbeiter-Mitteilungen pausiert sind', async () => {
  const body = JSON.stringify({ id: 'n-push', form_name: 'anfrage', created_at: '2026-12-01T10:00:00Z',
    ordered_human_fields: [{ name: 'name', title: 'Name', value: 'Erika Muster' }, { name: 'anlass', title: 'Anlass', value: 'Geburtstag' }] });
  const res = await fetch(P.base + '/api/anfragen/eingang', { method: 'POST', body,
    headers: { 'content-type': 'application/json', 'x-webhook-signature': sign(body, SECRET) } });
  assert.equal(res.status, 200);
  for (let i = 0; i < 50 && !sent.length; i++) await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(sent.map(s => s.endpoint), ['https://push.example.com/admin']);
  assert.equal(sent[0].payload.title, 'Neue Anfrage');
});

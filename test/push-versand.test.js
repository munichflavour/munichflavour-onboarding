// Q1: Mitteilungen bleiben kurz (Push-Dienste nehmen nur etwa 4 KB), abgelaufene Abos werden gelöscht,
// andere Fehler landen im Log (nur der Statuscode), die Sendefunktionen melden { gesendet, fehler }.
const test = require('node:test');
const assert = require('node:assert/strict');
const webpush = require('web-push');
const { startPortal } = require('./portal-helpers');

const sent = [];
let answer = () => Promise.resolve({});
const realSend = webpush.sendNotification;
let P, admin, empId, adminId;
test.before(async () => {
  webpush.sendNotification = (sub, payload) => { sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) }); return answer(sub); };
  P = await startPortal();
  adminId = P.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  empId = P.addUser('test.eins', 'pw-eins-12345', 'employee', 'Testperson Eins');
  admin = P.client(); await admin.login('chef', 'geheim-passwort-1');
});
test.after(() => { webpush.sendNotification = realSend; return P.close(); });

const addSub = (userId, endpoint) => P.db.prepare('INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)').run(userId, endpoint, 'k', 'a');
const subsOf = id => P.db.prepare('SELECT endpoint FROM push_subscriptions WHERE user_id = ? ORDER BY id').all(id).map(r => r.endpoint);
const waitFor = async cond => { for (let i = 0; i < 100 && !cond(); i++) await new Promise(r => setTimeout(r, 10)); };

test('lange Ankündigung: Mitteilung höchstens 200 Zeichen, gekürzt mit …', async () => {
  addSub(empId, 'https://fcm.googleapis.com/fcm/send/lang');
  sent.length = 0;
  const res = await admin.call('POST', '/api/admin/announcements', { title: 'Info', body: 'x'.repeat(5000) });
  assert.equal(res.status, 200);
  await waitFor(() => sent.length);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.body.length, 200);
  assert.ok(sent[0].payload.body.endsWith('…'));
  P.db.prepare('DELETE FROM push_subscriptions').run();
});

// M2: 401/403 deuten eher auf ein Problem beim Portal (z. B. VAPID-Signatur) als auf ein abgelaufenes Abo hin:
// nur loggen, nicht löschen.
test('Abo weg (404, 410): wird gelöscht; anderer Fehler (auch 401, 403): Logzeile nur mit Statuscode', async () => {
  for (const code of [401, 403, 404, 410, 500]) addSub(empId, `https://fcm.googleapis.com/fcm/send/s${code}`);
  addSub(empId, 'https://fcm.googleapis.com/fcm/send/ok');
  answer = sub => {
    const m = /s(\d+)$/.exec(sub.endpoint);
    if (!m) return Promise.resolve({});
    const err = new Error('Received unexpected response code'); err.statusCode = Number(m[1]); err.body = 'geheimer Inhalt';
    return Promise.reject(err);
  };
  const logs = [];
  const realErr = console.error;
  console.error = (...a) => logs.push(a.join(' '));
  let r;
  try { r = await P.push.sendPushToUser(empId, 'Titel', 'Text'); } finally { console.error = realErr; answer = () => Promise.resolve({}); }
  assert.deepEqual(r, { gesendet: 1, fehler: 5 });
  assert.deepEqual(subsOf(empId), ['https://fcm.googleapis.com/fcm/send/s401', 'https://fcm.googleapis.com/fcm/send/s403',
    'https://fcm.googleapis.com/fcm/send/s500', 'https://fcm.googleapis.com/fcm/send/ok']);
  assert.equal(logs.length, 3);
  for (const code of ['401', '403', '500']) assert.ok(logs.some(l => l.includes(code)), `Logzeile mit ${code}`);
  for (const l of logs) assert.doesNotMatch(l, /fcm|geheim|Titel|Text/);
  P.db.prepare('DELETE FROM push_subscriptions').run();
});

test('Admins: ohne Abo { gesendet: 0, fehler: 0 }, Titel wird auch gekürzt', async () => {
  assert.deepEqual(await P.push.sendPushToAdmins('T', 'B'), { gesendet: 0, fehler: 0 });
  addSub(adminId, 'https://fcm.googleapis.com/fcm/send/admin');
  sent.length = 0;
  assert.deepEqual(await P.push.sendPushToAdmins('t'.repeat(300), 'B'), { gesendet: 1, fehler: 0 });
  assert.equal(sent[0].payload.title.length, 200);
});

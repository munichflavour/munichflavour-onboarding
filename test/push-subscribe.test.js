// S5: Push-Abos nur bei bekannten Push-Diensten, höchstens 5 je Person, Versand parallel mit Zeitlimit.
const test = require('node:test');
const assert = require('node:assert/strict');
const webpush = require('web-push');
const { startPortal } = require('./portal-helpers');

const calls = [];
const realSend = webpush.sendNotification;
let P, emp, admin, empId;
test.before(async () => {
  // Der erste Versand antwortet nie (wie ein Push-Dienst, der hängt), alle weiteren sofort.
  webpush.sendNotification = (sub, payload, options) => {
    calls.push({ endpoint: sub.endpoint, options });
    return calls.length === 1 ? new Promise(() => {}) : Promise.resolve({});
  };
  P = await startPortal();
  P.addUser('chef', 'geheim-passwort-1', 'admin', 'Chef');
  empId = P.addUser('test.eins', 'pw-eins-12345', 'employee', 'Testperson Eins');
  admin = P.client(); await admin.login('chef', 'geheim-passwort-1');
  emp = P.client(); await emp.login('test.eins', 'pw-eins-12345');
});
test.after(() => { webpush.sendNotification = realSend; return P.close(); });

const sub = endpoint => ({ endpoint, keys: { p256dh: 'k', auth: 'a' } });
const subsOf = id => P.db.prepare('SELECT endpoint FROM push_subscriptions WHERE user_id = ? ORDER BY id').all(id).map(r => r.endpoint);

test('nur https-Adressen bekannter Push-Dienste werden angenommen', async () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/a1', 'https://updates.push.services.mozilla.com/wpush/v2/a2',
    'https://wns2-par02p.notify.windows.com/w/?token=a3', 'https://web.push.apple.com/a4']) {
    assert.equal((await emp.call('POST', '/api/push/subscribe', sub(ok))).status, 200, ok);
  }
  for (const bad of ['http://fcm.googleapis.com/fcm/send/x', 'https://push.example.com/x', 'https://fcm.googleapis.com.example.com/x',
    'https://push.services.mozilla.com.example.com/x', 'https://evilnotify.windows.com/x', 'keine-adresse', 42]) {
    assert.equal((await emp.call('POST', '/api/push/subscribe', sub(bad))).status, 400, String(bad));
  }
  assert.equal(subsOf(empId).length, 4);
});

test('höchstens 5 Abos je Person, das älteste wird ersetzt', async () => {
  const before = subsOf(empId);
  for (const n of ['b1', 'b2']) assert.equal((await emp.call('POST', '/api/push/subscribe', sub('https://fcm.googleapis.com/fcm/send/' + n))).status, 200);
  const now = subsOf(empId);
  assert.equal(now.length, 5);
  assert.ok(!now.includes(before[0]), 'ältestes Abo entfernt');
  assert.ok(now.includes('https://fcm.googleapis.com/fcm/send/b2'));
});

test('Versand parallel mit Zeitlimit: ein hängender Dienst hält die anderen Geräte nicht auf', async () => {
  calls.length = 0;
  assert.equal((await admin.call('PUT', `/api/admin/employees/${empId}/overtime`, { hours: 3, note: '' })).status, 200);
  for (let i = 0; i < 50 && calls.length < 5; i++) await new Promise(r => setTimeout(r, 20));
  assert.equal(calls.length, 5, 'alle Geräte bekommen die Mitteilung');
  assert.ok(calls.every(c => c.options && c.options.timeout === 10000));
});

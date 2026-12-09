'use strict';
const crypto = require('node:crypto');

const b64u = (buf) => Buffer.from(buf).toString('base64url');

// Baut ein kompaktes JWS (HS256) so, wie Netlify es im Kopf X-Webhook-Signature schickt.
function sign(body, secret, payloadOverrides = {}, headerOverrides = {}) {
  const raw = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  const header = { alg: 'HS256', typ: 'JWT', ...headerOverrides };
  const payload = {
    iss: 'netlify',
    sha256: crypto.createHash('sha256').update(raw).digest('hex'),
    ...payloadOverrides,
  };
  const head = b64u(JSON.stringify(header));
  const pay = b64u(JSON.stringify(payload));
  const mac = crypto.createHmac('sha256', secret).update(`${head}.${pay}`).digest();
  return `${head}.${pay}.${b64u(mac)}`;
}

module.exports = { sign };

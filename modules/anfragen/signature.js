'use strict';
const crypto = require('node:crypto');

function decodeJson(part) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

// Prüft den Kopf X-Webhook-Signature von Netlify (JWS, HS256).
// Gibt bei jeder Unstimmigkeit false zurück und wirft nie.
function verifyNetlifySignature(rawBody, signature, secret) {
  try {
    if (!secret || typeof signature !== 'string' || !Buffer.isBuffer(rawBody)) return false;
    const parts = signature.split('.');
    if (parts.length !== 3) return false;
    const [head, pay, mac] = parts;

    const header = decodeJson(head);
    if (!header || header.alg !== 'HS256') return false;

    const expected = crypto.createHmac('sha256', secret).update(`${head}.${pay}`).digest();
    const given = Buffer.from(mac, 'base64url');
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return false;

    const payload = decodeJson(pay);
    if (!payload || payload.iss !== 'netlify') return false;
    const hash = crypto.createHash('sha256').update(rawBody).digest('hex');
    return typeof payload.sha256 === 'string' && payload.sha256.toLowerCase() === hash;
  } catch {
    return false;
  }
}

module.exports = { verifyNetlifySignature };

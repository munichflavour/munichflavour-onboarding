'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sign } = require('./anfragen-helpers');
const { verifyNetlifySignature } = require('../modules/anfragen/signature');

const SECRET = 'geheim';
const body = Buffer.from('{"name":"Anna"}');

test('gültige Signatur wird angenommen', () => {
  assert.equal(verifyNetlifySignature(body, sign(body, SECRET), SECRET), true);
});

test('falsches Geheimnis abgelehnt', () => {
  assert.equal(verifyNetlifySignature(body, sign(body, 'anderes'), SECRET), false);
});

test('veränderter Text abgelehnt', () => {
  const sig = sign(Buffer.from('{"a":1}'), SECRET);
  assert.equal(verifyNetlifySignature(Buffer.from('{"a":2}'), sig, SECRET), false);
});

test('iss nicht netlify abgelehnt', () => {
  assert.equal(verifyNetlifySignature(body, sign(body, SECRET, { iss: 'andere' }), SECRET), false);
});

test('alg none abgelehnt', () => {
  assert.equal(verifyNetlifySignature(body, sign(body, SECRET, {}, { alg: 'none' }), SECRET), false);
});

test('fehlender Kopf abgelehnt', () => {
  assert.equal(verifyNetlifySignature(body, undefined, SECRET), false);
});

test('fehlendes Geheimnis abgelehnt', () => {
  assert.equal(verifyNetlifySignature(body, sign(body, SECRET), ''), false);
});

test('kaputtes JWS (zwei Teile) abgelehnt, ohne Ausnahme', () => {
  const zwei = sign(body, SECRET).split('.').slice(0, 2).join('.');
  assert.doesNotThrow(() => verifyNetlifySignature(body, zwei, SECRET));
  assert.equal(verifyNetlifySignature(body, zwei, SECRET), false);
  assert.equal(verifyNetlifySignature(body, 'a.b.c', SECRET), false);
  assert.equal(verifyNetlifySignature(body, 'x.%%%.y', SECRET), false);
});

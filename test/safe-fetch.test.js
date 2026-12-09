'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isPublicAddress, parsePublicUrl } = require('../lib/safe-fetch');

test('public IP addresses are accepted and non-public ranges are rejected', () => {
  assert.equal(isPublicAddress('8.8.8.8'), true);
  assert.equal(isPublicAddress('2606:4700:4700::1111'), true);
  assert.equal(isPublicAddress('127.0.0.1'), false);
  assert.equal(isPublicAddress('10.0.0.1'), false);
  assert.equal(isPublicAddress('192.168.1.1'), false);
  assert.equal(isPublicAddress('169.254.1.2'), false);
  assert.equal(isPublicAddress('::1'), false);
  assert.equal(isPublicAddress('not-an-ip'), false);
});

test('upstream URL validation allows only public HTTP(S) URL shapes', () => {
  assert.equal(parsePublicUrl('https://cdn.example/video.m3u8').protocol, 'https:');
  assert.throws(() => parsePublicUrl('file:///etc/passwd'), /HTTP and HTTPS/);
  assert.throws(() => parsePublicUrl('http://localhost/video'), /Private and local/);
  assert.throws(() => parsePublicUrl('http://127.0.0.1/video'), /Private or non-public/);
  assert.throws(() => parsePublicUrl('https://user:pass@example.com/video'), /credentials/);
  assert.throws(() => parsePublicUrl('not a URL'), /valid upstream URL/);
});

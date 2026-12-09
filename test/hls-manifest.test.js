'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { makeProxyUrl, rewriteHlsManifest } = require('../lib/hls-manifest');

test('rewrites relative and absolute playlist resources through the proxy', () => {
  const playlist = [
    '#EXTM3U',
    '#EXT-X-KEY:METHOD=AES-128,URI="../keys/key.bin"',
    '#EXT-X-MAP:URI="init.mp4"',
    '720/playlist.m3u8?token=a%2Fb',
    'https://cdn.example/seg/001.ts?sig=abc'
  ].join('\n');

  const rewritten = rewriteHlsManifest(playlist, 'https://cdn.example/path/master.m3u8', 'https://player.example/embed');
  const lines = rewritten.split('\n');
  assert.equal(new URL(lines[1].match(/URI="([^"]+)"/)[1], 'https://proxy.example').searchParams.get('url'),
    'https://cdn.example/keys/key.bin');
  assert.equal(new URL(lines[2].match(/URI="([^"]+)"/)[1], 'https://proxy.example').searchParams.get('url'),
    'https://cdn.example/path/init.mp4');
  assert.equal(new URL(lines[3], 'https://proxy.example').searchParams.get('url'),
    'https://cdn.example/path/720/playlist.m3u8?token=a%2Fb');
  assert.equal(new URL(lines[4], 'https://proxy.example').searchParams.get('url'),
    'https://cdn.example/seg/001.ts?sig=abc');
  assert.ok(lines[1].includes(encodeURIComponent('https://player.example/embed')));
});

test('proxy URLs preserve resource URLs and optional referer', () => {
  const url = new URL(makeProxyUrl('https://cdn.example/a.ts?x=1', 'https://embed.example/'), 'https://proxy.example');
  assert.equal(url.pathname, '/api/proxy/hls/resource');
  assert.equal(url.searchParams.get('url'), 'https://cdn.example/a.ts?x=1');
  assert.equal(url.searchParams.get('referer'), 'https://embed.example/');
});

test('rejects non-playlist input and leaves non-HTTP URI schemes intact', () => {
  assert.throws(() => rewriteHlsManifest('not a playlist', 'https://cdn.example/master.m3u8'), /valid HLS playlist/);
  const rewritten = rewriteHlsManifest(
    '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="data:application/octet-stream;base64,AA=="',
    'https://cdn.example/master.m3u8'
  );
  assert.match(rewritten, /URI="data:application\/octet-stream;base64,AA=="/);
});

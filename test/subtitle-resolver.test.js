'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeSubTitle,
  buildSubtitleUrls
} = require('../lib/subtitle-resolver');

test('normalizes anime titles for IMDb subtitle lookup', () => {
  assert.equal(normalizeSubTitle('SPY×FAMILY Season 2'), 'spyxfamily');
  assert.equal(normalizeSubTitle('Attack on Titan: 2nd Season'), 'attack on titan');
  assert.equal(normalizeSubTitle('Naruto'), 'naruto');
});

test('builds proxy VTT and downloadable SRT/VTT URLs', () => {
  const urls = buildSubtitleUrls('https://subs5.strem.io/en/file/123', 'Naruto Ep 1');
  assert.equal(urls.rawUrl, 'https://subs5.strem.io/en/file/123');
  assert.equal(urls.proxyVttUrl, '/api/proxy/subtitle?url=https%3A%2F%2Fsubs5.strem.io%2Fen%2Ffile%2F123');
  assert.match(urls.downloadSrtUrl, /^\/api\/download\/subtitle\?subUrl=.*format=srt$/);
  assert.match(urls.downloadVttUrl, /^\/api\/download\/subtitle\?subUrl=.*format=vtt$/);
  assert.equal(buildSubtitleUrls('', 'Naruto Ep 1'), null);
});

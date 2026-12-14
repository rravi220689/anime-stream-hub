'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getOfficialCatalogLinks } = require('../lib/official-catalog-links');

const officialChannels = {
  retrocrush: 'https://www.retrocrush.tv/',
  plex: 'https://watch.plex.tv/category/anime',
  museIndia: 'https://www.youtube.com/@MuseIndiaChannel',
  aniOneIndia: 'https://www.youtube.com/@AniOneIN',
  museAsia: 'https://www.youtube.com/@MuseAsia',
  aniOneAsia: 'https://www.youtube.com/AniOneAsia'
};

test('adds official free channel catalogs for every anime title', () => {
  assert.deepEqual(getOfficialCatalogLinks({ title: { native: '\u9032\u6483\u306e\u5de8\u4eba' } }), officialChannels);
  assert.deepEqual(getOfficialCatalogLinks(null), officialChannels);
});

test('adds Tencent Video search alongside official channels for Chinese titles', () => {
  assert.deepEqual(
    getOfficialCatalogLinks({ title: { native: '\u4e00\u5ff5\u6c38\u6052 \u7b2c\u56db\u5b63' } }),
    {
      ...officialChannels,
      tencent: 'https://v.qq.com/x/search/?q=%E4%B8%80%E5%BF%B5%E6%B0%B8%E6%81%92%20%E7%AC%AC%E5%9B%9B%E5%AD%A3'
    }
  );
});

test('does not add Tencent Video search for Japanese or missing native titles', () => {
  assert.deepEqual(getOfficialCatalogLinks({ title: { native: '\u9032\u6483\u306e\u5de8\u4eba' } }), officialChannels);
  assert.deepEqual(getOfficialCatalogLinks({ title: { native: '' } }), officialChannels);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getOfficialCatalogLinks } = require('../lib/official-catalog-links');

const defaultChannels = {
  mxPlayer: 'https://www.mxplayer.in/show-list/anime',
  crunchyroll: 'https://www.crunchyroll.com/',
  jioHotstar: 'https://www.hotstar.com/in',
  retrocrush: 'https://www.retrocrush.tv/',
  plex: 'https://watch.plex.tv/category/anime',
  archiveOrg: 'https://archive.org/details/animationandcartoons',
  museIndia: 'https://www.youtube.com/@MuseIndiaChannel',
  aniOneIndia: 'https://www.youtube.com/@AniOneIN',
  museAsia: 'https://www.youtube.com/@MuseAsia',
  aniOneAsia: 'https://www.youtube.com/AniOneAsia'
};

test('adds official free channel catalogs for every anime title', () => {
  const links = getOfficialCatalogLinks({
    title: { english: 'Attack on Titan', native: '\u9032\u6483\u306e\u5de8\u4eba' }
  });
  assert.equal(links.mxPlayer, 'https://www.mxplayer.in/show-list/anime');
  assert.equal(links.crunchyroll, 'https://www.crunchyroll.com/search?q=Attack%20on%20Titan');
  assert.equal(links.jioHotstar, 'https://www.hotstar.com/in/explore?search_query=Attack%20on%20Titan');
  assert.equal(links.museIndia, 'https://www.youtube.com/@MuseIndiaChannel/search?query=Attack%20on%20Titan');
  assert.equal(links.tencent, undefined);
  assert.deepEqual(getOfficialCatalogLinks(null), defaultChannels);
});

test('adds Tencent Video search alongside official channels for Chinese titles', () => {
  const links = getOfficialCatalogLinks({ title: { native: '\u4e00\u5ff5\u6c38\u6052 \u7b2c\u56db\u5b63' } });
  assert.equal(
    links.tencent,
    'https://v.qq.com/x/search/?q=%E4%B8%80%E5%BF%B5%E6%B0%B8%E6%81%92%20%E7%AC%AC%E5%9B%9B%E5%AD%A3'
  );
  assert.equal(links.mxPlayer, 'https://www.mxplayer.in/show-list/anime');
});

test('does not add Tencent Video search for Japanese or missing native titles', () => {
  assert.deepEqual(getOfficialCatalogLinks({ title: { native: '\u9032\u6483\u306e\u5de8\u4eba' } }), defaultChannels);
  assert.deepEqual(getOfficialCatalogLinks({ title: { native: '' } }), defaultChannels);
});

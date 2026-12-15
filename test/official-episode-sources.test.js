'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildOfficialEpisodeSources } = require('../lib/official-episode-sources');

const AVAILABILITY_URL = 'https://www.justwatch.com/us/search?q=Example';

test('uses the verified official playlist for in-site full-episode playback', () => {
  const sources = buildOfficialEpisodeSources({
    anime: {
      title: { english: 'GOD MARS' },
      trailer: { site: 'youtube', id: 'promo123' }
    },
    streamEp: null,
    episodeNumber: 3,
    availabilityUrl: AVAILABILITY_URL
  });

  assert.equal(sources.length, 2);
  assert.equal(sources[0].type, 'official-youtube-playlist');
  assert.equal(sources[0].playlistOptions.index, 2);
  assert.deepEqual(sources[1], {
    name: 'Open official YouTube playlist',
    type: 'official-external',
    site: 'YouTube',
    url: 'https://www.youtube.com/playlist?list=PLj2Ugc-vxcWGDWFMIlD5i-gz3u2s4tMa-'
  });
  assert.ok(sources.every(source => source.type !== 'youtube'));
});

test('keeps a provider episode link without adding its trailer as an episode source', () => {
  const sources = buildOfficialEpisodeSources({
    anime: {
      title: { english: 'Uncatalogued Series' },
      trailer: { site: 'youtube', id: 'promo456' }
    },
    streamEp: {
      title: 'Episode 1',
      site: 'Crunchyroll',
      url: 'https://www.crunchyroll.com/watch/ABC123/episode-1'
    },
    episodeNumber: 1,
    availabilityUrl: AVAILABILITY_URL
  });

  assert.deepEqual(sources.map(source => source.type), ['official-external']);
  assert.equal(sources[0].site, 'Crunchyroll');
  assert.ok(sources.every(source => !/trailer|preview/i.test(source.name)));
});

test('shows legal availability instead of a promo when no full episode source is verified', () => {
  const sources = buildOfficialEpisodeSources({
    anime: {
      title: { english: 'Uncatalogued Series' },
      trailer: { site: 'youtube', id: 'promo789' }
    },
    streamEp: null,
    episodeNumber: 1,
    availabilityUrl: AVAILABILITY_URL
  });

  assert.deepEqual(sources, [{
    name: 'Find full episode (JustWatch)',
    type: 'official-external',
    site: 'JustWatch',
    url: AVAILABILITY_URL
  }]);
});

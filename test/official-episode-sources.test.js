'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildOfficialEpisodeSources } = require('../lib/official-episode-sources');

test('returns only the curated official in-site playlist', () => {
  const sources = buildOfficialEpisodeSources({
    anime: { title: { english: 'GOD MARS' }, trailer: { site: 'youtube', id: 'promo123' } },
    episodeNumber: 3
  });

  assert.deepEqual(sources, [{
    name: 'Official YouTube: GOD MARS',
    type: 'official-youtube-playlist',
    playlistId: 'PLj2Ugc-vxcWGDWFMIlD5i-gz3u2s4tMa-',
    playlistOptions: {
      listType: 'playlist',
      list: 'PLj2Ugc-vxcWGDWFMIlD5i-gz3u2s4tMa-',
      index: 2
    }
  }]);
});

test('does not list external-only provider links as in-site playback sources', () => {
  const sources = buildOfficialEpisodeSources({
    anime: { title: { english: 'Uncatalogued Series' } },
    streamEp: {
      title: 'Episode 1',
      site: 'Crunchyroll',
      url: 'https://www.crunchyroll.com/watch/ABC123/episode-1'
    },
    episodeNumber: 1,
    availabilityUrl: 'https://www.justwatch.com/us/search?q=Example'
  });

  assert.deepEqual(sources, []);
});

test('returns no source when there is no verified embeddable full episode', () => {
  const sources = buildOfficialEpisodeSources({
    anime: { title: { english: 'Uncatalogued Series' }, trailer: { site: 'youtube', id: 'promo789' } },
    episodeNumber: 1
  });

  assert.deepEqual(sources, []);
});

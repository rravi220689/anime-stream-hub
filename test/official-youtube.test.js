'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  OFFICIAL_YOUTUBE_PLAYLISTS,
  findOfficialPlaylist,
  buildPlaylistLoadOptions
} = require('../lib/official-youtube');

test('finds official playlists from English, Romaji, native, and synonym titles', () => {
  assert.equal(findOfficialPlaylist({
    title: { english: 'We Rent Tsukumogami', romaji: 'Tsukumogami Kashimasu' }
  }).playlistId, 'PLj2Ugc-vxcWHnPJDXLZMmBqVm37XnI06x');

  assert.equal(findOfficialPlaylist({
    title: { english: null, romaji: 'Jitsu wa Watashi wa', native: null },
    synonyms: ['Actually, I am...']
  }).title, 'Actually, I am...');
});

test('does not match unrelated or merely similar titles', () => {
  assert.equal(findOfficialPlaylist({
    title: { english: 'Attack on Titan', romaji: 'Shingeki no Kyojin' }
  }), null);
  assert.equal(findOfficialPlaylist({
    title: { english: 'Lupin the 3rd Part 5', romaji: null }
  }), null);
});

test('all curated playlist ids have valid YouTube identifier shapes', () => {
  assert.ok(OFFICIAL_YOUTUBE_PLAYLISTS.length >= 30);
  for (const source of OFFICIAL_YOUTUBE_PLAYLISTS) {
    assert.match(source.playlistId, /^[\w-]{10,}$/);
    assert.ok(source.aliases.length > 0);
  }
});

test('maps episode numbers to the YouTube IFrame API zero-based playlist index', () => {
  assert.deepEqual(
    buildPlaylistLoadOptions('PLj2Ugc-vxcWGDWFMIlD5i-gz3u2s4tMa-', 4),
    {
      listType: 'playlist',
      list: 'PLj2Ugc-vxcWGDWFMIlD5i-gz3u2s4tMa-',
      index: 3
    }
  );
  assert.throws(() => buildPlaylistLoadOptions('bad id', 1), /playlist id/);
  assert.throws(() => buildPlaylistLoadOptions('PLj2Ugc-vxcWGDWFMIlD5i-gz3u2s4tMa-', 0), /Episode/);
});

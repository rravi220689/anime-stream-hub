'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  cleanPlaylistTitle,
  extractLanguageLabel,
  extractSeasonNumber,
  isOfficialChannelName,
  scorePlaylistMatch,
  parseEpisodeNumberFromTitle
} = require('../lib/official-youtube-catalog');

test('cleans official channel tags and extracts language labels from playlist titles', () => {
  assert.equal(cleanPlaylistTitle('[Hindi Dub]  DAN DA DAN | Muse IN'), 'DAN DA DAN');
  assert.equal(extractLanguageLabel('[Hindi Dub]  DAN DA DAN | Muse IN'), 'Hindi Dub');

  assert.equal(cleanPlaylistTitle('DAN DA DAN [English Sub] [Muse Asia]'), 'DAN DA DAN');
  assert.equal(extractLanguageLabel('DAN DA DAN [English Sub] [Muse Asia]'), 'English Sub');

  assert.equal(cleanPlaylistTitle('⟪MY HERO ACADEMIA⟫ | Season 4'), 'MY HERO ACADEMIA');
  assert.equal(cleanPlaylistTitle('[English Dub] SPY×FAMILY [Muse Asia]'), 'SPYxFAMILY');
  assert.equal(extractLanguageLabel('[English Dub] SPY×FAMILY [Muse Asia]'), 'English Dub');
});

test('extracts season numbers and rejects mismatched seasons or preview playlists', () => {
  assert.equal(extractSeasonNumber('SPY×FAMILY Season 2'), 2);
  assert.equal(extractSeasonNumber('ASSASSINATION CLASSROOM 2'), 2);
  assert.equal(extractSeasonNumber('One-Punch Man'), null);

  assert.ok(scorePlaylistMatch('DAN DA DAN [English Sub] [Muse Asia]', ['DAN DA DAN', 'Dandadan']) >= 85);
  assert.equal(scorePlaylistMatch('DAN DA DAN Previews [Muse Asia]', ['DAN DA DAN']), 0);
  assert.equal(scorePlaylistMatch('SPY×FAMILY Season 2 [Muse Asia]', ['SPY×FAMILY Season 1']), 0);
});

test('recognizes verified official anime channels only', () => {
  assert.equal(isOfficialChannelName('Muse Asia'), true);
  assert.equal(isOfficialChannelName('Muse India'), true);
  assert.equal(isOfficialChannelName('Ani-One Asia'), true);
  assert.equal(isOfficialChannelName('Ani-One India'), true);
  assert.equal(isOfficialChannelName('TMS Official'), true);
  assert.equal(isOfficialChannelName('Random Reupload Channel'), false);
});

test('extracts episode numbers from official YouTube video titles', () => {
  assert.equal(parseEpisodeNumberFromTitle('GOD MARS - EP01 Who Am I?! | English Sub'), 1);
  assert.equal(parseEpisodeNumberFromTitle('DAN DA DAN - Episode 12 [English Sub]'), 12);
  assert.equal(parseEpisodeNumberFromTitle('My Hero Academia Ep. 4'), 4);
  assert.equal(parseEpisodeNumberFromTitle('Special Preview'), null);
});

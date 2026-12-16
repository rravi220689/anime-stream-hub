'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseDurationSeconds,
  matchesEpisodeCandidate,
  getProviderHealthSnapshot
} = require('../lib/multi-source-resolver');

test('parses YouTube duration strings into seconds', () => {
  assert.equal(parseDurationSeconds('23:45'), 23 * 60 + 45);
  assert.equal(parseDurationSeconds('1:02:03'), 3600 + 2 * 60 + 3);
  assert.equal(parseDurationSeconds('N/A'), 0);
});

test('filters out spam/recap videos and mismatched episode numbers', () => {
  assert.equal(matchesEpisodeCandidate('Naruto Episode 5 Full English Sub', ['Naruto'], 5, false), true);
  assert.equal(matchesEpisodeCandidate('Naruto Episode 12 Full English Sub', ['Naruto'], 5, false), false);
  assert.equal(matchesEpisodeCandidate('Naruto Episode 5 Reaction & Review', ['Naruto'], 5, false), false);
  assert.equal(matchesEpisodeCandidate('Naruto Shippuden Episode 5 Abridged', ['Naruto'], 5, false), false);
  assert.equal(matchesEpisodeCandidate('Spirited Away Full Movie', ['Spirited Away'], 1, true), true);
});

test('returns live provider health snapshot shape', () => {
  const snapshot = getProviderHealthSnapshot();
  assert.equal(snapshot.officialYouTubeChannels, 'active');
  assert.equal(snapshot.youtubeEpisodeSearch, 'active');
  assert.equal(snapshot.dailymotion, 'active');
  assert.equal(snapshot.internetArchive, 'active');
  assert.ok(Array.isArray(snapshot.consumetProviders));
});

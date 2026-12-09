'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getOfficialWatchLink } = require('../lib/official-watch-link');

test('accepts a recognized provider episode link and upgrades it to HTTPS', () => {
  assert.deepEqual(getOfficialWatchLink({
    site: 'Crunchyroll',
    url: 'http://www.crunchyroll.com/watch/ABC123/episode-title'
  }), {
    site: 'Crunchyroll',
    url: 'https://www.crunchyroll.com/watch/ABC123/episode-title'
  });
});

test('rejects unknown providers, lookalike domains, and unsafe URL schemes', () => {
  assert.equal(getOfficialWatchLink({
    site: 'Unknown',
    url: 'https://example.com/watch/1'
  }), null);
  assert.equal(getOfficialWatchLink({
    site: 'Crunchyroll',
    url: 'https://crunchyroll.com.attacker.example/watch/1'
  }), null);
  assert.equal(getOfficialWatchLink({
    site: 'Crunchyroll',
    url: 'javascript:alert(1)'
  }), null);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { BoundedCache } = require('../lib/bounded-cache');

test('bounded cache evicts the oldest entry at capacity', () => {
  let now = 100;
  const cache = new BoundedCache({ maxEntries: 2, maxAgeMs: 1000, now: () => now });

  cache.set('first', 1);
  cache.set('second', 2);
  cache.set('third', 3);

  assert.equal(cache.size, 2);
  assert.equal(cache.get('first'), null);
  assert.equal(cache.get('second'), 2);
  assert.equal(cache.get('third'), 3);
});

test('bounded cache expires stale entries and refreshes an updated key', () => {
  let now = 100;
  const cache = new BoundedCache({ maxEntries: 3, maxAgeMs: 100, now: () => now });

  cache.set('key', 'old');
  now = 150;
  cache.set('key', 'new');

  assert.equal(cache.size, 1);
  assert.equal(cache.get('key'), 'new');

  now = 251;
  assert.equal(cache.get('key'), null);
  assert.equal(cache.size, 0);
});

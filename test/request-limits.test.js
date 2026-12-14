'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isWithinStringLimit, parseBoundedInteger } = require('../lib/request-limits');

test('pagination values use defaults for invalid input and clamp excessive values', () => {
  assert.equal(parseBoundedInteger(undefined, 1, 1000), 1);
  assert.equal(parseBoundedInteger('-1', 1, 1000), 1);
  assert.equal(parseBoundedInteger('12junk', 1, 1000), 1);
  assert.equal(parseBoundedInteger('9000', 1, 1000), 1000);
  assert.equal(parseBoundedInteger('25', 24, 50), 25);
});

test('search string validation accepts optional short strings only', () => {
  assert.equal(isWithinStringLimit(undefined, 200), true);
  assert.equal(isWithinStringLimit('anime', 200), true);
  assert.equal(isWithinStringLimit('x'.repeat(201), 200), false);
  assert.equal(isWithinStringLimit(['anime'], 200), false);
});

'use strict';

function parseBoundedInteger(value, fallback, maximum) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    return fallback;
  }

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return fallback;
  }

  return Math.min(parsed, maximum);
}

function isWithinStringLimit(value, maximumLength) {
  return value === undefined || (
    typeof value === 'string' && value.length <= maximumLength
  );
}

module.exports = { isWithinStringLimit, parseBoundedInteger };

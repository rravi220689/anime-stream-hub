'use strict';

class BoundedCache {
  constructor({ maxEntries = 500, maxAgeMs = 15 * 60 * 1000, now = Date.now } = {}) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new Error('maxEntries must be a positive integer');
    }
    if (!Number.isFinite(maxAgeMs) || maxAgeMs < 1) {
      throw new Error('maxAgeMs must be a positive number');
    }

    this.maxEntries = maxEntries;
    this.maxAgeMs = maxAgeMs;
    this.now = now;
    this.entries = new Map();
  }

  get(key, ttlMs = this.maxAgeMs) {
    const item = this.entries.get(key);
    if (!item) return null;

    if (this.now() - item.timestamp > ttlMs) {
      this.entries.delete(key);
      return null;
    }

    return item.data;
  }

  set(key, data) {
    const timestamp = this.now();
    for (const [entryKey, item] of this.entries) {
      if (timestamp - item.timestamp > this.maxAgeMs) {
        this.entries.delete(entryKey);
      }
    }

    if (this.entries.has(key)) {
      this.entries.delete(key);
    }

    while (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this.entries.delete(oldestKey);
    }

    this.entries.set(key, { data, timestamp });
  }

  get size() {
    return this.entries.size;
  }
}

module.exports = { BoundedCache };

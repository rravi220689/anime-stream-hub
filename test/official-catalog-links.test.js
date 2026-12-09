'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getOfficialCatalogLinks } = require('../lib/official-catalog-links');

test('adds Tencent Video search for a Chinese-language anime title', () => {
  assert.deepEqual(
    getOfficialCatalogLinks({ title: { native: '一念永恒 第四季' } }),
    { tencent: 'https://v.qq.com/x/search/?q=%E4%B8%80%E5%BF%B5%E6%B0%B8%E6%81%92%20%E7%AC%AC%E5%9B%9B%E5%AD%A3' }
  );
});

test('does not add Tencent Video search for Japanese or missing native titles', () => {
  assert.deepEqual(getOfficialCatalogLinks({ title: { native: '進撃の巨人' } }), {});
  assert.deepEqual(getOfficialCatalogLinks({ title: { native: '' } }), {});
  assert.deepEqual(getOfficialCatalogLinks(null), {});
});

'use strict';

function getOfficialCatalogLinks(anime) {
  const nativeTitle = String(anime?.title?.native || '').trim();
  const hasHan = /[\u3400-\u9fff]/.test(nativeTitle);
  const hasJapaneseKana = /[\u3040-\u30ff]/.test(nativeTitle);

  // Tencent Video is a primary rights-holder/platform for many Chinese
  // donghua. Offer its own title search, not an unverified episode mirror.
  if (nativeTitle && hasHan && !hasJapaneseKana) {
    return {
      tencent: `https://v.qq.com/x/search/?q=${encodeURIComponent(nativeTitle)}`
    };
  }
  return {};
}

module.exports = { getOfficialCatalogLinks };

'use strict';

function getOfficialCatalogLinks(anime) {
  const channels = {
    retrocrush: 'https://www.retrocrush.tv/',
    plex: 'https://watch.plex.tv/category/anime',
    museIndia: 'https://www.youtube.com/@MuseIndiaChannel',
    aniOneIndia: 'https://www.youtube.com/@AniOneIN',
    museAsia: 'https://www.youtube.com/@MuseAsia',
    aniOneAsia: 'https://www.youtube.com/AniOneAsia'
  };
  const nativeTitle = String(anime?.title?.native || '').trim();
  const hasHan = /[\u3400-\u9fff]/.test(nativeTitle);
  const hasJapaneseKana = /[\u3040-\u30ff]/.test(nativeTitle);

  // Link to official channel catalogs, not unverified episode mirrors. Titles
  // and episodes remain subject to each channel's regional rights.
  if (nativeTitle && hasHan && !hasJapaneseKana) {
    return {
      ...channels,
      tencent: `https://v.qq.com/x/search/?q=${encodeURIComponent(nativeTitle)}`
    };
  }
  return channels;
}

module.exports = { getOfficialCatalogLinks };

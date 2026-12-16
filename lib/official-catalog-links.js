'use strict';

function getOfficialCatalogLinks(anime) {
  const rawTitle = anime?.title?.english || anime?.title?.romaji ||
    (typeof anime?.title === 'string' ? anime.title : '');
  const mainTitle = String(rawTitle || '').trim();
  const q = mainTitle ? encodeURIComponent(mainTitle) : '';

  const channels = {
    mxPlayer: 'https://www.mxplayer.in/show-list/anime',
    crunchyroll: q ? `https://www.crunchyroll.com/search?q=${q}` : 'https://www.crunchyroll.com/',
    jioHotstar: q ? `https://www.hotstar.com/in/explore?search_query=${q}` : 'https://www.hotstar.com/in',
    retrocrush: 'https://www.retrocrush.tv/',
    plex: q ? `https://watch.plex.tv/search?q=${q}` : 'https://watch.plex.tv/category/anime',
    archiveOrg: q
      ? `https://archive.org/search?query=${q}&and[]=mediatype%3A%22movies%22`
      : 'https://archive.org/details/animationandcartoons',
    museIndia: q
      ? `https://www.youtube.com/@MuseIndiaChannel/search?query=${q}`
      : 'https://www.youtube.com/@MuseIndiaChannel',
    aniOneIndia: q
      ? `https://www.youtube.com/@AniOneIN/search?query=${q}`
      : 'https://www.youtube.com/@AniOneIN',
    museAsia: q
      ? `https://www.youtube.com/@MuseAsia/search?query=${q}`
      : 'https://www.youtube.com/@MuseAsia',
    aniOneAsia: q
      ? `https://www.youtube.com/@AniOneAsia/search?query=${q}`
      : 'https://www.youtube.com/AniOneAsia'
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

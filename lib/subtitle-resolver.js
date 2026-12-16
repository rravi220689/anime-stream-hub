'use strict';

const axios = require('axios');
const { BoundedCache } = require('./bounded-cache');
const { extractSeasonNumber } = require('./official-youtube-catalog');

const subtitleCache = new BoundedCache({ maxEntries: 300, maxAgeMs: 30 * 60 * 1000 });
const SUBTITLE_TTL_MS = 30 * 60 * 1000;

function normalizeSubTitle(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/×/g, 'x')
    .replace(/\b(?:season|part|cour|s)\s*\d+\b/gi, ' ')
    .replace(/\b\d+(?:st|nd|rd|th)\s+season\b/gi, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function buildSubtitleUrls(rawUrl, title = 'anime_episode') {
  if (!rawUrl) return null;
  const encodedRaw = encodeURIComponent(rawUrl);
  const encodedTitle = encodeURIComponent(title);
  return {
    rawUrl,
    proxyVttUrl: `/api/proxy/subtitle?url=${encodedRaw}`,
    downloadSrtUrl: `/api/download/subtitle?subUrl=${encodedRaw}&title=${encodedTitle}&format=srt`,
    downloadVttUrl: `/api/download/subtitle?subUrl=${encodedRaw}&title=${encodedTitle}&format=vtt`
  };
}

async function lookupImdbId(titles, isMovie = false) {
  const cleanTitles = (titles || []).filter(Boolean);
  if (!cleanTitles.length) return null;

  const mediaType = isMovie ? 'movie' : 'series';
  const primary = cleanTitles[0];
  const cacheKey = `imdb_${mediaType}_${primary.toLowerCase()}`;
  const cached = subtitleCache.get(cacheKey, SUBTITLE_TTL_MS);
  if (cached !== undefined) return cached;

  try {
    const cleanQuery = normalizeSubTitle(primary) || primary;
    const url = `https://v3-cinemeta.strem.io/catalog/${mediaType}/top/search=${encodeURIComponent(cleanQuery)}.json`;
    const response = await axios.get(url, { timeout: 5000 });
    const metas = Array.isArray(response.data?.metas) ? response.data.metas : [];
    const targetNorms = cleanTitles.map(normalizeSubTitle).filter(Boolean);

    let bestMeta = null;
    let bestScore = 0;
    for (const meta of metas) {
      if (!meta?.id || !/^tt\d+$/.test(meta.id)) continue;
      const metaNorm = normalizeSubTitle(meta.name);
      if (!metaNorm) continue;
      for (const targetNorm of targetNorms) {
        if (metaNorm === targetNorm) {
          bestScore = 100;
          bestMeta = meta;
          break;
        }
        if (metaNorm.startsWith(targetNorm) || targetNorm.startsWith(metaNorm)) {
          if (bestScore < 85) {
            bestScore = 85;
            bestMeta = meta;
          }
        }
      }
      if (bestScore === 100) break;
    }

    const imdbId = bestMeta?.id || null;
    subtitleCache.set(cacheKey, imdbId);
    return imdbId;
  } catch (err) {
    console.warn('Cinemeta IMDb lookup warning:', err.message);
    return null;
  }
}

async function resolveEpisodeSubtitles({ titles, episodeNumber = 1, isMovie = false }) {
  const cleanTitles = (titles || []).filter(Boolean);
  if (!cleanTitles.length) return null;

  const primary = cleanTitles[0];
  const season = extractSeasonNumber(primary) || 1;
  const epNum = Math.max(1, Number(episodeNumber) || 1);
  const cacheKey = `sub_${primary.toLowerCase()}_${season}_${epNum}_${isMovie ? 1 : 0}`;
  const cached = subtitleCache.get(cacheKey, SUBTITLE_TTL_MS);
  if (cached !== undefined) return cached;

  try {
    const imdbId = await lookupImdbId(cleanTitles, isMovie);
    if (!imdbId) {
      subtitleCache.set(cacheKey, null);
      return null;
    }

    const subEndpoint = isMovie
      ? `https://opensubtitles-v3.strem.io/subtitles/movie/${imdbId}.json`
      : `https://opensubtitles-v3.strem.io/subtitles/series/${imdbId}:${season}:${epNum}.json`;

    const response = await axios.get(subEndpoint, { timeout: 6000 });
    const list = Array.isArray(response.data?.subtitles) ? response.data.subtitles : [];
    const englishList = list.filter(item =>
      /^eng?(?:lish)?$/i.test(String(item.lang || '').trim()) &&
      typeof item.url === 'string' &&
      /^https?:\/\//i.test(item.url)
    );

    // If Season > 1 matched a separate AniList entry whose OpenSubtitles series maps episodes to season 1:
    let picked = englishList.find(s => /utf-?8/i.test(String(s.SubEncoding || ''))) || englishList[0] || null;
    if (!picked && !isMovie && season > 1) {
      const fallbackUrl = `https://opensubtitles-v3.strem.io/subtitles/series/${imdbId}:1:${epNum}.json`;
      const fallbackResp = await axios.get(fallbackUrl, { timeout: 5000 }).catch(() => null);
      const fallbackList = Array.isArray(fallbackResp?.data?.subtitles) ? fallbackResp.data.subtitles : [];
      const fallbackEng = fallbackList.filter(item =>
        /^eng?(?:lish)?$/i.test(String(item.lang || '').trim()) && /^https?:\/\//i.test(item.url || '')
      );
      picked = fallbackEng.find(s => /utf-?8/i.test(String(s.SubEncoding || ''))) || fallbackEng[0] || null;
    }

    if (!picked) {
      subtitleCache.set(cacheKey, null);
      return null;
    }

    const epTitle = isMovie ? primary : `${primary} Ep ${epNum}`;
    const urls = buildSubtitleUrls(picked.url, epTitle);
    const result = {
      ...urls,
      language: 'English',
      fileName: picked.subtitleFileName || `${epTitle}.srt`
    };
    subtitleCache.set(cacheKey, result);
    return result;
  } catch (err) {
    console.warn('Subtitle resolution warning:', err.message);
    return null;
  }
}

module.exports = {
  normalizeSubTitle,
  buildSubtitleUrls,
  lookupImdbId,
  resolveEpisodeSubtitles
};

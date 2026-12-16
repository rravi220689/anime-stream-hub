'use strict';

const axios = require('axios');
const { ANIME } = require('@consumet/extensions');
const { BoundedCache } = require('./bounded-cache');
const {
  YOUTUBE_HEADERS,
  extractYtInitialData,
  parseEpisodeNumberFromTitle,
  scorePlaylistMatch
} = require('./official-youtube-catalog');
const { resolveEpisodeSubtitles } = require('./subtitle-resolver');

const SPAM_VIDEO_RE = /\b(reaction|reacting|first time|watching|review|recap|explained|summary|analysis|theories|theory|amv|gmv|edit|editz|tiktok|shorts|abridged|parody|trailer|teaser|preview|opening|ending|ost|soundtrack|cover|fandub|gameplay|walkthrough|what if|tier list|ranking|türkçe|turkce|dublado|vostfr|partie|présentation|presentation|mod|among us|live action)\b/i;

const episodeSourceCache = new BoundedCache({ maxEntries: 300, maxAgeMs: 15 * 60 * 1000 });
const providerHealthCache = new BoundedCache({ maxEntries: 50, maxAgeMs: 5 * 60 * 1000 });

const CACHE_TTL_MS = 15 * 60 * 1000;
const HEALTH_TTL_MS = 5 * 60 * 1000;

function parseDurationSeconds(text) {
  const s = String(text || '').trim();
  if (!s) return 0;
  const parts = s.split(':').map(n => parseInt(n, 10));
  if (parts.some(Number.isNaN)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 0;
}

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/×/g, 'x')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function titleMatchesAny(candidateTitle, targetTitles) {
  const candNorm = normalizeText(candidateTitle);
  if (!candNorm) return false;
  for (const target of targetTitles) {
    const tNorm = normalizeText(target);
    if (!tNorm || tNorm.length < 3) continue;
    if (candNorm.includes(tNorm)) return true;
    const words = tNorm.split(' ').filter(w => w.length >= 3);
    if (words.length >= 2) {
      const matched = words.filter(w => candNorm.includes(w)).length;
      if (matched >= Math.ceil(words.length * 0.75)) return true;
    }
  }
  return false;
}

function matchesEpisodeCandidate(candidateTitle, targetTitles, episodeNumber, isMovie = false) {
  if (!candidateTitle || SPAM_VIDEO_RE.test(candidateTitle)) return false;
  if (!titleMatchesAny(candidateTitle, targetTitles)) return false;

  if (!isMovie) {
    const foundEp = parseEpisodeNumberFromTitle(candidateTitle);
    if (foundEp !== episodeNumber) {
      return false;
    }
  }
  return true;
}

async function searchYouTubeEpisodeVideos(titles, episodeNumber, isMovie = false) {
  const primary = titles.find(Boolean);
  if (!primary) return [];

  const query = isMovie
    ? `${primary} full movie anime`
    : `${primary} episode ${episodeNumber} full`;

  try {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const response = await axios.get(url, { headers: YOUTUBE_HEADERS, timeout: 6000 });
    const data = extractYtInitialData(response.data);
    if (!data) return [];

    const sections = data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    const results = [];
    const minDurationSec = isMovie ? 2400 : 600; // >= 10 min for episodes, >= 40 min for movies

    for (const section of sections) {
      for (const item of section.itemSectionRenderer?.contents || []) {
        const v = item.videoRenderer;
        if (!v?.videoId) continue;
        const title = v.title?.runs?.map(r => r.text).join('') || '';
        const durationText = v.lengthText?.simpleText || '';
        const durationSec = parseDurationSeconds(durationText);
        const channel = v.ownerText?.runs?.[0]?.text || 'YouTube';

        if (durationSec > 0 && durationSec < minDurationSec) continue;
        if (SPAM_VIDEO_RE.test(channel)) continue;
        if (!matchesEpisodeCandidate(title, titles, episodeNumber, isMovie)) continue;

        results.push({
          name: `YouTube Episode (${channel})`,
          type: 'youtube',
          url: `https://www.youtube.com/embed/${v.videoId}?autoplay=1&enablejsapi=1&cc_load_policy=1&cc_lang_pref=en`,
          youtubeId: v.videoId,
          watchUrl: `https://www.youtube.com/watch?v=${v.videoId}`,
          title,
          duration: durationText
        });
        if (results.length >= 2) break;
      }
      if (results.length >= 2) break;
    }

    return results;
  } catch (err) {
    console.warn('YouTube episode search warning:', err.message);
    return [];
  }
}

async function searchDailymotionEpisodes(titles, episodeNumber, isMovie = false) {
  const primary = titles.find(Boolean);
  if (!primary) return [];

  const query = isMovie
    ? `${primary} full movie`
    : `${primary} episode ${episodeNumber}`;

  try {
    const url = `https://api.dailymotion.com/videos?search=${encodeURIComponent(query)}&longer_than=12&limit=8&fields=id,title,duration,allow_embed,thumbnail_480_url,owner.screenname`;
    const response = await axios.get(url, { timeout: 6000 });
    const list = Array.isArray(response.data?.list) ? response.data.list : [];
    const results = [];
    const minDurationSec = isMovie ? 2400 : 600;

    for (const v of list) {
      if (!v?.id || !v?.title) continue;
      if (v.allow_embed === false) continue;
      if (typeof v.duration === 'number' && v.duration < minDurationSec) continue;
      if (!matchesEpisodeCandidate(v.title, titles, episodeNumber, isMovie)) continue;

      const owner = v['owner.screenname'] || 'Dailymotion';
      results.push({
        name: `Dailymotion HD (${owner})`,
        type: 'embed',
        url: `https://www.dailymotion.com/embed/video/${encodeURIComponent(v.id)}?autoplay=1&subtitles-default=en`,
        watchUrl: `https://www.dailymotion.com/video/${encodeURIComponent(v.id)}`,
        title: v.title
      });
      if (results.length >= 2) break;
    }

    return results;
  } catch (err) {
    console.warn('Dailymotion episode search warning:', err.message);
    return [];
  }
}

async function searchArchiveOrgStreams(titles, episodeNumber, isMovie = false) {
  const primary = titles.find(Boolean);
  if (!primary) return [];

  try {
    const cleanQ = primary.replace(/[^\w\s]/g, ' ').trim();
    if (cleanQ.length < 3) return [];
    const searchQuery = `title:(${cleanQ}) AND mediatype:(movies)`;
    const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(searchQuery)}&fl[]=identifier,title,downloads&sort[]=downloads+desc&rows=8&output=json`;
    const response = await axios.get(url, { timeout: 6000 });
    const docs = response.data?.response?.docs || [];
    const epRegex = new RegExp(`(?:^|[^\\d])0*${episodeNumber}(?:[^\\d]|$)`);

    for (const doc of docs) {
      if (!doc?.identifier || !doc?.title) continue;
      if (SPAM_VIDEO_RE.test(doc.title)) continue;

      const score = scorePlaylistMatch(doc.title, titles);
      const strictTitleMatch = score >= 75 || titleMatchesAny(doc.title, titles);
      if (!strictTitleMatch) continue;
      if (!isMovie) {
        const docEp = parseEpisodeNumberFromTitle(doc.title);
        if (docEp !== null && docEp !== episodeNumber) continue;
      }

      const metaResp = await axios.get(`https://archive.org/metadata/${encodeURIComponent(doc.identifier)}/files`, { timeout: 6000 });
      const files = Array.isArray(metaResp.data?.result) ? metaResp.data.result : [];
      const videoFiles = files.filter(f => /\.(mp4|webm)$/i.test(f.name || '') && !/^\./.test(f.name || ''));
      if (!videoFiles.length) continue;

      let picked = null;
      if (isMovie || videoFiles.length === 1) {
        picked = videoFiles.find(f => f.source === 'derivative') || videoFiles[0];
      } else {
        picked = videoFiles.find(f => parseEpisodeNumberFromTitle(f.name) === episodeNumber) ||
          videoFiles.find(f => {
            const cleanedName = String(f.name || '')
              .replace(/\.[^.]+$/, '')
              .replace(/\b(?:season|s)\s*\d+\b/gi, ' ')
              .replace(/\b\d{3,4}p\b/gi, ' ');
            return epRegex.test(cleanedName);
          });
      }
      if (!picked?.name) continue;

      const encodedPath = picked.name.split('/').map(encodeURIComponent).join('/');
      const baseName = picked.name.replace(/\.[^.]+$/, '').toLowerCase();
      const subFile = files.find(f => /\.(vtt|srt)$/i.test(f.name || '') && f.name.toLowerCase().startsWith(baseName)) ||
        files.find(f => /\.(vtt|srt)$/i.test(f.name || '') && /eng|\ben\b/i.test(f.name || '')) ||
        files.find(f => /\.(vtt|srt)$/i.test(f.name || ''));
      const encodedSubPath = subFile?.name ? subFile.name.split('/').map(encodeURIComponent).join('/') : '';
      const rawSubUrl = encodedSubPath
        ? `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${encodedSubPath}`
        : '';
      return [{
        name: 'Internet Archive (Direct MP4)',
        type: 'direct',
        url: `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${encodedPath}`,
        subtitleUrl: rawSubUrl ? `/api/proxy/subtitle?url=${encodeURIComponent(rawSubUrl)}` : null,
        rawSubtitleUrl: rawSubUrl || null,
        title: `${doc.title} (${picked.name})`
      }];
    }
    return [];
  } catch (err) {
    console.warn('Archive.org search warning:', err.message);
    return [];
  }
}

async function searchPeerTubeEpisodes(titles, episodeNumber, isMovie = false) {
  const primary = titles.find(Boolean);
  if (!primary) return [];

  const query = isMovie ? primary : `${primary} episode ${episodeNumber}`;
  try {
    const url = `https://sepiasearch.org/api/v1/search/videos?search=${encodeURIComponent(query)}&count=6`;
    const response = await axios.get(url, { timeout: 6000 });
    const items = Array.isArray(response.data?.data) ? response.data.data : [];
    const minDurationSec = isMovie ? 2400 : 600;
    const results = [];

    for (const v of items) {
      if (!v?.embedUrl || !v?.name) continue;
      if (typeof v.duration === 'number' && v.duration > 0 && v.duration < minDurationSec) continue;
      if (!matchesEpisodeCandidate(v.name, titles, episodeNumber, isMovie)) continue;

      const embedSep = v.embedUrl.includes('?') ? '&' : '?';
      results.push({
        name: `PeerTube (${v.account?.host || 'Fediverse'})`,
        type: 'embed',
        url: `${v.embedUrl}${embedSep}autoplay=1&subtitle=en`,
        watchUrl: v.url || v.embedUrl,
        title: v.name
      });
      if (results.length >= 2) break;
    }
    return results;
  } catch (err) {
    console.warn('PeerTube search warning:', err.message);
    return [];
  }
}

async function searchOdyseeEpisodes(titles, episodeNumber, isMovie = false) {
  const primary = titles.find(Boolean);
  if (!primary) return [];

  const query = isMovie ? `${primary} full` : `${primary} episode ${episodeNumber}`;
  try {
    const url = `https://lighthouse.odysee.tv/search?s=${encodeURIComponent(query)}&size=6&mediaType=video`;
    const response = await axios.get(url, { timeout: 6000 });
    const items = Array.isArray(response.data) ? response.data : [];
    const results = [];

    for (const v of items) {
      if (!v?.claimId || !v?.name) continue;
      const readableTitle = String(v.title || v.name).replace(/[-_]+/g, ' ');
      if (!matchesEpisodeCandidate(readableTitle, titles, episodeNumber, isMovie)) continue;

      results.push({
        name: results.length === 0 ? 'Odysee Stream' : `Odysee Mirror ${results.length + 1}`,
        type: 'embed',
        url: `https://odysee.com/$/embed/${encodeURIComponent(v.name)}/${encodeURIComponent(v.claimId)}?autoplay=true`,
        watchUrl: `https://odysee.com/${encodeURIComponent(v.name)}:${encodeURIComponent(v.claimId)}`,
        title: readableTitle
      });
      if (results.length >= 2) break;
    }
    return results;
  } catch (err) {
    console.warn('Odysee search warning:', err.message);
    return [];
  }
}

async function resolveHealthyConsumetServer(titles, episodeNumber) {
  const providers = [ANIME.Hianime, ANIME.AnimePahe, ANIME.AnimeKai, ANIME.KickAssAnime];
  const queryTitle = titles.find(Boolean);
  if (!queryTitle) return null;

  for (const Provider of providers) {
    if (!Provider) continue;
    const providerKey = `consumet_${Provider.name}`;
    if (providerHealthCache.get(providerKey, HEALTH_TTL_MS) === false) {
      continue;
    }

    try {
      const provider = new Provider();
      if (provider.client?.defaults) provider.client.defaults.timeout = 4000;

      const search = await provider.search(queryTitle);
      const results = search?.results || [];
      if (!results.length) continue;

      const best = results
        .map(r => ({
          r,
          score: scorePlaylistMatch(typeof r.title === 'string' ? r.title : (r.title?.english || r.title?.romaji), titles)
        }))
        .filter(x => x.score >= 70)
        .sort((a, b) => b.score - a.score)[0];
      if (!best) continue;

      const info = await provider.fetchAnimeInfo(best.r.id);
      const ep = (info?.episodes || []).find(e => Number(e.number) === episodeNumber);
      if (!ep) continue;

      const src = await provider.fetchEpisodeSources(ep.id);
      const list = Array.isArray(src?.sources) ? src.sources : [];
      const picked = list.find(s => s.isM3U8 || /\.m3u8(?:$|[?#])/i.test(s.url || '')) || list[0];
      if (!picked?.url) continue;

      providerHealthCache.set(providerKey, true);
      const referer = src.headers?.Referer || src.embedURL || info.url || '';
      const isHls = picked.isM3U8 || /\.m3u8(?:$|[?#])/i.test(picked.url);
      const streamUrl = isHls
        ? `/api/proxy/hls/master.m3u8?url=${encodeURIComponent(picked.url)}${referer ? `&referer=${encodeURIComponent(referer)}` : ''}`
        : picked.url;

      return {
        name: `${provider.name} Stream (${isHls ? 'HLS' : 'MP4'})`,
        type: isHls ? 'hls' : 'direct',
        url: streamUrl
      };
    } catch {
      // Negative-cache unreachable/blocked providers briefly so requests don't stall.
      providerHealthCache.set(providerKey, false);
    }
  }
  return null;
}

async function resolveInternetEpisodeSources({ animeId, titles, episodeNumber = 1, isMovie = false }) {
  const cleanTitles = (titles || []).filter(Boolean);
  if (!cleanTitles.length) return [];

  const cacheKey = `ep_sources_${animeId || cleanTitles[0]}_${episodeNumber}_${isMovie ? 1 : 0}`;
  const cached = episodeSourceCache.get(cacheKey, CACHE_TTL_MS);
  if (cached) return cached;

  const [ytRes, dmRes, iaRes, ptRes, odRes, consumetRes, subRes] = await Promise.allSettled([
    searchYouTubeEpisodeVideos(cleanTitles, episodeNumber, isMovie),
    searchDailymotionEpisodes(cleanTitles, episodeNumber, isMovie),
    searchArchiveOrgStreams(cleanTitles, episodeNumber, isMovie),
    searchPeerTubeEpisodes(cleanTitles, episodeNumber, isMovie),
    searchOdyseeEpisodes(cleanTitles, episodeNumber, isMovie),
    resolveHealthyConsumetServer(cleanTitles, episodeNumber),
    resolveEpisodeSubtitles({ titles: cleanTitles, episodeNumber, isMovie })
  ]);

  const resolvedSub = subRes.status === 'fulfilled' ? subRes.value : null;

  const servers = [];
  if (consumetRes.status === 'fulfilled' && consumetRes.value) {
    servers.push(consumetRes.value);
  }
  if (iaRes.status === 'fulfilled') {
    servers.push(...iaRes.value);
  }
  if (odRes.status === 'fulfilled') {
    servers.push(...odRes.value);
  }
  if (ptRes.status === 'fulfilled') {
    servers.push(...ptRes.value);
  }
  if (ytRes.status === 'fulfilled') {
    servers.push(...ytRes.value);
  }
  if (dmRes.status === 'fulfilled') {
    servers.push(...dmRes.value);
  }

  if (resolvedSub) {
    for (const srv of servers) {
      if (!srv.subtitleUrl) srv.subtitleUrl = resolvedSub.proxyVttUrl;
      if (!srv.rawSubtitleUrl) srv.rawSubtitleUrl = resolvedSub.rawUrl;
      if (!srv.subtitleDownloadSrtUrl) srv.subtitleDownloadSrtUrl = resolvedSub.downloadSrtUrl;
      if (!srv.subtitleDownloadVttUrl) srv.subtitleDownloadVttUrl = resolvedSub.downloadVttUrl;
    }
  }

  episodeSourceCache.set(cacheKey, servers);
  return servers;
}

function getProviderHealthSnapshot() {
  const providers = [ANIME.Hianime, ANIME.AnimePahe, ANIME.AnimeKai, ANIME.KickAssAnime]
    .filter(Boolean)
    .map(Provider => ({
      name: Provider.name,
      status: providerHealthCache.get(`consumet_${Provider.name}`, HEALTH_TTL_MS) === false
        ? 'unreachable'
        : (providerHealthCache.get(`consumet_${Provider.name}`, HEALTH_TTL_MS) === true ? 'healthy' : 'untested')
    }));

  return {
    officialYouTubeChannels: 'active',
    youtubeEpisodeSearch: 'active',
    dailymotion: 'active',
    peertube: 'active',
    odysee: 'active',
    internetArchive: 'active',
    consumetProviders: providers
  };
}

module.exports = {
  parseDurationSeconds,
  matchesEpisodeCandidate,
  resolveInternetEpisodeSources,
  getProviderHealthSnapshot
};

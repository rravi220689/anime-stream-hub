'use strict';

const axios = require('axios');
const { BoundedCache } = require('./bounded-cache');
const {
  TMS_CHANNEL_URL,
  OFFICIAL_YOUTUBE_PLAYLISTS,
  findOfficialPlaylist
} = require('./official-youtube');

const YOUTUBE_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9'
};

// Verified official anime distributors that publish free full episodes on YouTube.
const OFFICIAL_ANIME_CHANNELS = [
  { handle: '@MuseAsia', name: 'Muse Asia' },
  { handle: '@MuseIndiaChannel', name: 'Muse India' },
  { handle: '@AniOneAsia', name: 'Ani-One Asia' },
  { handle: '@AniOneIN', name: 'Ani-One India' },
  { handle: '@AnimeonTMSOfficialChannel', name: 'TMS Official' },
  { handle: '@GundamInfo', name: 'GundamInfo' },
  { handle: '@ItsAnimeJP', name: "It's Anime" }
];

const OFFICIAL_CHANNEL_NAMES = new Set([
  'muse asia',
  'muse india',
  'ani-one asia',
  'ani-one india',
  'anime! on tms official channel',
  'tms official',
  'gundaminfo',
  "it's anime",
  'crunchyroll',
  'crunchyroll dubs',
  'viz media',
  'toei animation',
  'pokémon asia eng',
  'pokemon asia eng'
]);

const catalogCache = new BoundedCache({ maxEntries: 300, maxAgeMs: 30 * 60 * 1000 });
const CATALOG_CACHE_TTL_MS = 30 * 60 * 1000;

function extractLanguageLabel(rawTitle) {
  const s = String(rawTitle || '');
  if (/hindi\s*dub/i.test(s)) return 'Hindi Dub';
  if (/tamil\s*dub/i.test(s)) return 'Tamil Dub';
  if (/telugu\s*dub/i.test(s)) return 'Telugu Dub';
  if (/malayalam\s*dub/i.test(s)) return 'Malayalam Dub';
  if (/bengali\s*dub/i.test(s)) return 'Bengali Dub';
  if (/english\s*dub|\ben\s*dub\b/i.test(s)) return 'English Dub';
  if (/english\s*sub|\ben\s*sub\b|subtitles/i.test(s)) return 'English Sub';
  return 'Official Free';
}

function cleanPlaylistTitle(rawTitle) {
  let s = String(rawTitle || '')
    .replace(/×/g, 'x')
    .replace(/【[^】]*】/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/⟪\s*(?:hindi|tamil|telugu|malayalam|bengali|english|en)\s*(?:dub|sub)\s*⟫/gi, ' ')
    .replace(/[⟪⟫《》「」『』]/g, ' ');

  // Keep only segments that carry meaningful Latin title text (skip "| Muse IN", "| 搖曳露營", etc.)
  const segments = s
    .split('|')
    .map(part => part.trim())
    .filter(part => {
      if (!part) return false;
      if (/^(muse\s*(in|india|asia)|ani-one(\s*(asia|india))?|tms(\s*official)?|ultra)$/i.test(part)) return false;
      return /[a-zA-Z0-9]{2,}/.test(part);
    });

  s = (segments.length > 0 ? segments[0] : s)
    .replace(/\b(english\s*sub|english\s*dub|hindi\s*dub|tamil\s*dub|telugu\s*dub|en\s*sub|en\s*dub|full\s*episodes?|subtitles)\b/gi, ' ')
    .replace(/\b(spring|summer|fall|winter)\s+\d{4}\s+anime\b/gi, ' ')
    .replace(/[^\x00-\x7F]/g, ' ')
    .replace(/[^a-zA-Z0-9\s:.'!-]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[-:|\s]+|[-:|\s]+$/g, '')
    .trim();

  return s || String(rawTitle || '').trim();
}

function extractSeasonNumber(value) {
  const s = String(value || '').toLowerCase();
  const explicit = s.match(/\b(?:season|s)\s*(\d+)\b/i) ||
    s.match(/\b(\d+)(?:st|nd|rd|th)\s+season\b/i) ||
    s.match(/\bpart\s*(\d+)\b/i);
  if (explicit) return parseInt(explicit[1], 10);
  const trailing = s.match(/\s(\d)$/);
  return trailing ? parseInt(trailing[1], 10) : null;
}

function normalizeMatchText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/×/g, 'x')
    .replace(/\b(?:season|part|cour|s)\s*\d+\b/gi, ' ')
    .replace(/\b\d+(?:st|nd|rd|th)\s+season\b/gi, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function isOfficialChannelName(channelName) {
  const normalized = String(channelName || '').trim().toLowerCase();
  if (!normalized) return false;
  if (OFFICIAL_CHANNEL_NAMES.has(normalized)) return true;
  return /^(muse|ani-one)\b/i.test(normalized);
}

function scorePlaylistMatch(candidateRawTitle, candidateTitles) {
  const cleanedCandidate = cleanPlaylistTitle(candidateRawTitle);
  const candidateNorm = normalizeMatchText(cleanedCandidate);
  if (!candidateNorm || candidateNorm.length < 3) return 0;

  // Exclude compilation / preview / marathon / shorts playlists
  if (/\b(previews?|trailers?|teasers?|pv|openings?|endings?|ost|marathons?|moments|clips|cut content)\b/i.test(candidateRawTitle)) {
    return 0;
  }

  const candidateSeason = extractSeasonNumber(candidateRawTitle);
  let best = 0;

  for (const targetTitle of candidateTitles) {
    const targetNorm = normalizeMatchText(targetTitle);
    if (!targetNorm || targetNorm.length < 3) continue;

    const targetSeason = extractSeasonNumber(targetTitle);
    if (candidateSeason !== null && targetSeason !== null && candidateSeason !== targetSeason) {
      continue;
    }

    if (candidateNorm === targetNorm) {
      best = Math.max(best, 100);
    } else {
      const candidateWords = candidateNorm.split(' ');
      const targetWords = targetNorm.split(' ');
      if (candidateWords.length >= 2 && targetWords.length >= 2) {
        if (candidateNorm.startsWith(targetNorm) || targetNorm.startsWith(candidateNorm)) {
          best = Math.max(best, 85);
        } else if (
          (candidateNorm.includes(targetNorm) && targetNorm.length >= 8) ||
          (targetNorm.includes(candidateNorm) && candidateNorm.length >= 8)
        ) {
          best = Math.max(best, 75);
        }
      }
    }
  }

  return best;
}

function extractYtInitialData(html) {
  if (typeof html !== 'string') return null;
  const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/s) ||
    html.match(/ytInitialData\s*=\s*(\{.*?\});<\/script>/s);
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

function parseLockupPlaylist(lockup, fallbackChannel = '') {
  if (!lockup || lockup.contentType !== 'LOCKUP_CONTENT_TYPE_PLAYLIST') return null;
  const playlistId = lockup.contentId;
  const rawTitle = lockup.metadata?.lockupMetadataViewModel?.title?.content;
  if (!playlistId || !rawTitle || !/^[\w-]{10,}$/.test(playlistId)) return null;

  const sources = lockup.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel?.image?.sources || [];
  const thumbnail = sources.length > 0 ? sources[sources.length - 1].url : '';

  const overlays = lockup.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel?.overlays || [];
  let episodeCount = 12;
  for (const ov of overlays) {
    const badgeText = ov.thumbnailOverlayBadgeViewModel?.thumbnailBadges?.[0]?.thumbnailBadgeViewModel?.text || '';
    const countMatch = badgeText.match(/(\d+)\s+video/i);
    if (countMatch) {
      episodeCount = Math.max(1, parseInt(countMatch[1], 10));
      break;
    }
  }

  const rows = lockup.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows || [];
  const rowChannel = rows[0]?.metadataParts?.[0]?.text?.content || '';
  const channel = rowChannel && rowChannel.toLowerCase() !== 'playlist' ? rowChannel : fallbackChannel;

  const firstVideoId = lockup.itemPlayback?.inlinePlayerData?.onSelect?.innertubeCommand?.watchEndpoint?.videoId ||
    lockup.rendererContext?.commandContext?.onTap?.innertubeCommand?.watchEndpoint?.videoId || '';

  return {
    playlistId,
    rawTitle,
    title: cleanPlaylistTitle(rawTitle),
    language: extractLanguageLabel(rawTitle),
    channel: channel || 'Official YouTube',
    thumbnail: thumbnail || (firstVideoId ? `https://i.ytimg.com/vi/${firstVideoId}/hqdefault.jpg` : ''),
    episodes: episodeCount,
    firstVideoId,
    officialUrl: `https://www.youtube.com/playlist?list=${playlistId}`
  };
}

function parseEpisodeNumberFromTitle(title) {
  const s = String(title || '');
  const match = s.match(/\b(?:episode|ep\.?)\s*0*(\d{1,4})\b/i) ||
    s.match(/\bs\d+\s*e0*(\d{1,3})\b/i) ||
    s.match(/#\s*0*(\d{1,4})\b/) ||
    s.match(/\bE0*(\d{1,3})\b/);
  if (match) {
    const num = parseInt(match[1], 10);
    if (num >= 1 && num <= 2000) return num;
  }
  return null;
}

async function fetchChannelPlaylists(channelDef) {
  const response = await axios.get(`https://www.youtube.com/${channelDef.handle}/playlists`, {
    headers: YOUTUBE_HEADERS,
    timeout: 8000
  });
  const data = extractYtInitialData(response.data);
  if (!data) return [];

  const tabs = data.contents?.twoColumnBrowseResultsRenderer?.tabs || [];
  const entries = [];
  for (const tab of tabs) {
    const items = tab.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.itemSectionRenderer?.contents?.[0]?.gridRenderer?.items || [];
    for (const item of items) {
      const parsed = parseLockupPlaylist(item.lockupViewModel, channelDef.name);
      if (parsed && !/\b(preview|trailer|moments|clips|talks)\b/i.test(parsed.rawTitle)) {
        entries.push(parsed);
      }
    }
  }
  return entries;
}

async function getOfficialFreeCatalog() {
  const cacheKey = 'official_free_catalog_v1';
  const cached = catalogCache.get(cacheKey, CATALOG_CACHE_TTL_MS);
  if (cached) return cached;

  const results = await Promise.allSettled(OFFICIAL_ANIME_CHANNELS.map(fetchChannelPlaylists));
  const byPlaylistId = new Map();

  for (const result of results) {
    if (result.status !== 'fulfilled') continue;
    for (const entry of result.value) {
      if (!byPlaylistId.has(entry.playlistId)) {
        byPlaylistId.set(entry.playlistId, entry);
      }
    }
  }

  for (const tms of OFFICIAL_YOUTUBE_PLAYLISTS) {
    if (!byPlaylistId.has(tms.playlistId)) {
      byPlaylistId.set(tms.playlistId, {
        playlistId: tms.playlistId,
        rawTitle: tms.title,
        title: tms.title,
        language: 'English Sub',
        channel: 'TMS Official',
        thumbnail: '',
        episodes: 12,
        firstVideoId: '',
        officialUrl: `https://www.youtube.com/playlist?list=${tms.playlistId}`,
        tmsUrl: TMS_CHANNEL_URL
      });
    }
  }

  const catalog = Array.from(byPlaylistId.values());
  catalogCache.set(cacheKey, catalog);
  return catalog;
}

async function searchOfficialYouTubePlaylists(title) {
  const cleanQueryTitle = cleanPlaylistTitle(title);
  if (!cleanQueryTitle) return [];

  const cacheKey = `yt_pl_search_${cleanQueryTitle.toLowerCase()}`;
  const cached = catalogCache.get(cacheKey, CATALOG_CACHE_TTL_MS);
  if (cached) return cached;

  try {
    const query = `${cleanQueryTitle} Muse Asia OR Ani-One OR TMS`;
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=EgIQAw%253D%253D`;
    const response = await axios.get(url, { headers: YOUTUBE_HEADERS, timeout: 8000 });
    const data = extractYtInitialData(response.data);
    if (!data) return [];

    const contents = data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    const results = [];
    for (const section of contents) {
      for (const item of section.itemSectionRenderer?.contents || []) {
        const parsed = parseLockupPlaylist(item.lockupViewModel);
        if (parsed && isOfficialChannelName(parsed.channel)) {
          results.push(parsed);
        }
      }
    }

    catalogCache.set(cacheKey, results);
    return results;
  } catch (err) {
    console.warn('Official YouTube playlist search failed:', err.message);
    return [];
  }
}

async function fetchPlaylistEpisodes(playlistId, knownFirstVideoId = '') {
  if (!/^[\w-]{10,}$/.test(String(playlistId || ''))) {
    throw new TypeError('A valid YouTube playlist id is required');
  }

  const cacheKey = `yt_pl_eps_${playlistId}`;
  const cached = catalogCache.get(cacheKey, CATALOG_CACHE_TTL_MS);
  if (cached) return cached;

  let firstVideoId = knownFirstVideoId;
  if (!firstVideoId) {
    const plResp = await axios.get(`https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`, {
      headers: YOUTUBE_HEADERS,
      timeout: 8000
    });
    const plData = extractYtInitialData(plResp.data);
    const raw = plData ? JSON.stringify(plData) : '';
    const firstMatch = raw.match(/"videoId":"([\w-]{11})"/);
    if (firstMatch) firstVideoId = firstMatch[1];
  }

  if (!firstVideoId) {
    return [];
  }

  const watchResp = await axios.get(
    `https://www.youtube.com/watch?v=${encodeURIComponent(firstVideoId)}&list=${encodeURIComponent(playlistId)}`,
    { headers: YOUTUBE_HEADERS, timeout: 9000 }
  );
  const watchData = extractYtInitialData(watchResp.data);
  const panelItems = watchData?.contents?.twoColumnWatchNextResults?.playlist?.playlist?.contents || [];

  const episodes = [];
  let fallbackIndex = 1;
  for (const item of panelItems) {
    const renderer = item.playlistPanelVideoRenderer;
    if (!renderer || !renderer.videoId) continue;
    const epTitle = renderer.title?.simpleText || renderer.title?.runs?.map(r => r.text).join('') || `Episode ${fallbackIndex}`;
    if (/\b(trailer|teaser|preview|pv)\b/i.test(epTitle) && !/\b(episode|ep\.?)\s*\d+/i.test(epTitle)) {
      continue;
    }
    const parsedNum = parseEpisodeNumberFromTitle(epTitle);
    const episodeNumber = parsedNum || fallbackIndex;
    const thumbnail = renderer.thumbnail?.thumbnails?.slice(-1)[0]?.url ||
      `https://i.ytimg.com/vi/${renderer.videoId}/hqdefault.jpg`;

    episodes.push({
      number: episodeNumber,
      videoId: renderer.videoId,
      title: epTitle,
      thumbnail,
      duration: renderer.lengthText?.simpleText || '',
      embedUrl: `https://www.youtube.com/embed/${renderer.videoId}?autoplay=1&enablejsapi=1&cc_load_policy=1&cc_lang_pref=en`,
      watchUrl: `https://www.youtube.com/watch?v=${renderer.videoId}&list=${playlistId}`
    });
    fallbackIndex += 1;
  }

  catalogCache.set(cacheKey, episodes);
  return episodes;
}

async function findMatchingOfficialPlaylists(anime) {
  const candidateTitles = [
    anime?.title?.english,
    anime?.title?.romaji,
    anime?.title?.native,
    ...(Array.isArray(anime?.synonyms) ? anime.synonyms : [])
  ].filter(Boolean);

  if (!candidateTitles.length) return [];

  const matchesById = new Map();

  // 1. Check curated TMS official playlists first
  const curated = findOfficialPlaylist(anime);
  if (curated) {
    matchesById.set(curated.playlistId, {
      playlistId: curated.playlistId,
      rawTitle: curated.title,
      title: curated.title,
      language: 'English Sub',
      channel: 'TMS Official',
      thumbnail: anime?.coverImage?.large || '',
      episodes: anime?.episodes || 12,
      firstVideoId: '',
      officialUrl: `https://www.youtube.com/playlist?list=${curated.playlistId}`,
      score: 100
    });
  }

  // 2. Check live-indexed official channels (Muse Asia, Muse India, Ani-One, TMS, GundamInfo, It's Anime)
  const catalog = await getOfficialFreeCatalog();
  for (const entry of catalog) {
    const score = scorePlaylistMatch(entry.rawTitle, candidateTitles);
    if (score >= 75 && !matchesById.has(entry.playlistId)) {
      matchesById.set(entry.playlistId, { ...entry, score });
    }
  }

  // 3. Search YouTube playlists on official channels if no channel-page match was found
  if (matchesById.size === 0) {
    const primaryTitle = anime?.title?.english || anime?.title?.romaji;
    if (primaryTitle) {
      const searched = await searchOfficialYouTubePlaylists(primaryTitle);
      for (const entry of searched) {
        const score = scorePlaylistMatch(entry.rawTitle, candidateTitles);
        if (score >= 75 && !matchesById.has(entry.playlistId)) {
          matchesById.set(entry.playlistId, { ...entry, score });
        }
      }
    }
  }

  // Prefer English Sub/Dub first, then Hindi/regional dubs, sorted by score
  const langPriority = lang => {
    if (/english sub/i.test(lang)) return 0;
    if (/english dub/i.test(lang)) return 1;
    if (/official/i.test(lang)) return 2;
    return 3;
  };

  return Array.from(matchesById.values()).sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return langPriority(a.language) - langPriority(b.language);
  });
}

module.exports = {
  YOUTUBE_HEADERS,
  OFFICIAL_ANIME_CHANNELS,
  extractYtInitialData,
  cleanPlaylistTitle,
  extractLanguageLabel,
  extractSeasonNumber,
  isOfficialChannelName,
  scorePlaylistMatch,
  parseEpisodeNumberFromTitle,
  getOfficialFreeCatalog,
  searchOfficialYouTubePlaylists,
  fetchPlaylistEpisodes,
  findMatchingOfficialPlaylists
};

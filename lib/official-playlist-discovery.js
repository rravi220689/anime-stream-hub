'use strict';

const { safeGet } = require('./safe-fetch');
const { findOfficialPlaylist } = require('./official-youtube');

const OFFICIAL_PLAYLIST_CHANNELS = Object.freeze([
  {
    name: 'Muse Asia',
    url: 'https://www.youtube.com/@MuseAsia/playlists'
  },
  {
    name: 'Ani-One Asia',
    url: 'https://www.youtube.com/@AniOneAsia/playlists'
  },
  {
    name: 'Muse India',
    url: 'https://www.youtube.com/@MuseIndiaChannel/playlists'
  },
  {
    name: 'Ani-One India',
    url: 'https://www.youtube.com/@AniOneIN/playlists'
  },
  {
    name: "It's Anime powered by REMOW",
    url: 'https://www.youtube.com/@ItsAnimeJP/playlists'
  }
]);

const REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;
const VALIDATION_TTL_MS = 6 * 60 * 60 * 1000;
const FAILED_VALIDATION_TTL_MS = 15 * 60 * 1000;
const MAX_PLAYLISTS_PER_CHANNEL = 100;
const MAX_VALIDATION_ENTRIES = 500;
const MIN_VERIFIED_EPISODES = 2;
const MIN_EPISODE_SECONDS = 3 * 60;
const MAX_EPISODE_SECONDS = 90 * 60;
const PROMOTION_TERMS = /\b(?:trailer|teaser|promo(?:tion)?|character\s+pv|main\s+pv|music\s+video|theme\s+(?:song|pv)|opening|ending|preview|behind\s+the\s+scenes|now\s+on\s+ott|clip)\b/i;
const MEMBERSHIP_TERMS = /\b(?:members?\s*only|members?-only|join\s+to\s+watch|premium\s+only)\b/i;

function normalizeTitle(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function stripSeasonSuffix(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/\b(?:season|part|cour)\s*[-:]?\s*\d+\b/gi, ' ')
    .replace(/\b\d+(?:st|nd|rd|th)\s+season\b/gi, ' ')
    .replace(/\bs\s*[-:]?\s*\d+\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getSeasonNumber(value) {
  const text = String(value || '').normalize('NFKD');
  const patterns = [
    /\bS\s*0*(\d{1,2})\s*[- ]*E[P]?\s*[-:]?\s*0*\d+\b/i,
    /\b(?:season|part|cour)\s*[-:]?\s*(\d+)\b/i,
    /\b(\d+)(?:st|nd|rd|th)\s+season\b/i,
    /\bs\s*[-:]?\s*(\d+)\b/i
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return Number(match[1] || match[2]);
  }
  return null;
}

function parseInitialData(html) {
  const match = String(html || '').match(
    /(?:var\s+)?ytInitialData\s*=\s*(\{[\s\S]*?\})\s*;\s*<\/script>/i
  );
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

function collectLockups(data, { dedupe = true } = {}) {
  const lockups = [];
  const seen = new Set();

  function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }

    const lockup = value.lockupViewModel;
    if (lockup && typeof lockup === 'object') {
      const key = `${lockup.contentType || ''}:${lockup.contentId || ''}`;
      if (!dedupe || !seen.has(key)) {
        seen.add(key);
        lockups.push(lockup);
      }
    }

    Object.values(value).forEach(visit);
  }

  visit(data);
  return lockups;
}

function getLockupTitle(lockup) {
  return lockup?.metadata?.lockupMetadataViewModel?.title?.content || '';
}

function collectTextValues(value, output = []) {
  if (!value || typeof value !== 'object') return output;
  if (Array.isArray(value)) {
    value.forEach(item => collectTextValues(item, output));
    return output;
  }
  if (typeof value.content === 'string') output.push(value.content);
  if (typeof value.text === 'string') output.push(value.text);
  Object.values(value).forEach(item => collectTextValues(item, output));
  return output;
}

function parseDurationSeconds(value) {
  const parts = String(value || '').trim().split(':');
  if (parts.length < 2 || parts.length > 3 || parts.some(part => !/^\d+$/.test(part))) {
    return null;
  }
  return parts.reduce((seconds, part) => seconds * 60 + Number(part), 0);
}

function getDurationSeconds(lockup) {
  const labels = collectTextValues(lockup?.contentImage);
  for (const label of labels) {
    const seconds = parseDurationSeconds(label);
    if (seconds !== null) return seconds;
  }
  return null;
}

function getUploader(lockup) {
  const rows = lockup?.metadata?.lockupMetadataViewModel
    ?.metadata?.contentMetadataViewModel?.metadataRows;
  if (!Array.isArray(rows)) return '';
  return rows
    .flatMap(row => row?.metadataParts || [])
    .map(part => part?.text?.content || '')
    .find(Boolean) || '';
}

function isMembershipOnly(value) {
  const text = String(value || '');
  return MEMBERSHIP_TERMS.test(text) || /\bAni-One Asia\s+ULTRA\b/i.test(text);
}

function extractEpisodeNumber(title) {
  const text = String(title || '');
  const seasonEpisode = text.match(/\bS\s*\d{1,2}\s*[- ]*E[P]?\s*[-:]?\s*0*(\d{1,3})\b/i);
  if (seasonEpisode) {
    const number = Number(seasonEpisode[1]);
    if (Number.isInteger(number) && number > 0 && number <= 1500) return number;
  }
  const patterns = [
    /\b(?:episode|ep)\s*[-:#]?\s*0*(\d{1,3})\b/i,
    /#\s*0*(\d{1,3})\b/,
    /第\s*0*(\d{1,3})\s*[話集]/
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      const number = Number(match[1]);
      if (Number.isInteger(number) && number > 0 && number <= 1500) return number;
    }
  }
  return null;
}

function extractPlaylistCandidates(html, channel) {
  const data = parseInitialData(html);
  if (!data) return [];

  const candidates = [];
  const seen = new Set();
  for (const lockup of collectLockups(data.contents)) {
    if (!['LOCKUP_CONTENT_TYPE_PLAYLIST', 'LOCKUP_CONTENT_TYPE_SHOW'].includes(lockup.contentType)) continue;
    const playlistId = String(lockup.contentId || '');
    const title = getLockupTitle(lockup).trim();
    if (!/^[\w-]{10,}$/.test(playlistId) ||
        !title ||
        PROMOTION_TERMS.test(title) ||
        isMembershipOnly(title)) {
      continue;
    }
    if (seen.has(playlistId)) continue;
    seen.add(playlistId);
    candidates.push({
      title,
      playlistId,
      channel: channel.name,
      channelUrl: channel.url
    });
    if (candidates.length >= MAX_PLAYLISTS_PER_CHANNEL) break;
  }
  return candidates;
}

function extractPlaylistVideos(html) {
  const data = parseInitialData(html);
  if (!data) return [];

  return collectLockups(data.contents, { dedupe: false })
    .filter(lockup => lockup.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO')
    .map((lockup, index) => ({
      index,
      videoId: String(lockup.contentId || ''),
      title: getLockupTitle(lockup).trim(),
      uploader: getUploader(lockup).trim(),
      durationSeconds: getDurationSeconds(lockup),
      memberOnly: isMembershipOnly(collectTextValues(lockup).join(' '))
    }))
    .filter(video => video.videoId && video.title);
}

function isVerifiedEpisodeVideo(video, expectedChannel) {
  if (PROMOTION_TERMS.test(video.title)) return false;
  if (video.memberOnly || isMembershipOnly(video.title)) return false;
  if (normalizeTitle(video.uploader) !== normalizeTitle(expectedChannel)) return false;
  if (!Number.isFinite(video.durationSeconds) ||
      video.durationSeconds < MIN_EPISODE_SECONDS ||
      video.durationSeconds > MAX_EPISODE_SECONDS) {
    return false;
  }
  return extractEpisodeNumber(video.title) !== null;
}

function titleParts(title) {
  return String(title || '')
    .replace(/\[[^\]]*(?:\b20\d{2}\b|\b(?:hindi|tamil|telugu|malayalam|kannada|english|eng|japanese|jp)\s+(?:sub|dub)\b)[^\]]*\]/gi, ' ')
    .replace(/【[^】]*(?:ani-one|muse|english\s+(?:sub|dub)|eng\s+(?:sub|dub)|jp\s+dub)[^】]*】/gi, ' ')
    .replace(/[⟪⟫]/g, ' ')
    .replace(/\b(?:hindi|tamil|telugu|malayalam|kannada|english|eng|japanese|jp)\s+(?:sub|dub)\b/gi, ' ')
    .replace(/\b(?:multi[- ]?subs?|subtitles?)\b/gi, ' ')
    .replace(/\ball\s+seasons?\b/gi, ' ')
    .replace(/\b\d+\s+episodes?\b/gi, ' ')
    .replace(/\b(?:Ani-One\s+(?:Asia|India)|Muse\s+(?:Asia|India|IN))\b/gi, ' ')
    .replace(/\b(?:It's|Its)\s+Anime(?:\s+powered\s+by\s+REMOW)?\b/gi, ' ')
    .replace(/[《》「」『』]/g, ' ')
    .replace(/\([^)]*(?:sub|dub|eng|jpn|jp\s*dub)[^)]*\)/gi, ' ')
    .split(/[|｜/]/)
    .map(part => part.trim())
    .filter(Boolean);
}

function matchesAnimeTitle(anime, candidateTitle) {
  const primaryTitle = anime?.title?.english || anime?.title?.romaji || anime?.title?.native || '';
  const primarySeason = getSeasonNumber(primaryTitle);
  const candidateSeason = getSeasonNumber(candidateTitle);
  const names = [
    anime?.title?.english,
    anime?.title?.romaji,
    anime?.title?.native,
    ...(Array.isArray(anime?.synonyms) ? anime.synonyms : [])
  ].map(name => String(name || '').trim())
    .filter(name => name && getSeasonNumber(name) === primarySeason);
  if (!names.length) return false;

  const candidateParts = titleParts(candidateTitle);
  for (const rawName of names) {
    const name = normalizeTitle(rawName);
    if (!name) continue;
    const animeSeason = getSeasonNumber(rawName);
    if (animeSeason !== null && animeSeason !== candidateSeason) continue;
    if (animeSeason === null && candidateSeason !== null && candidateSeason !== 1) continue;
    if (animeSeason !== null && candidateSeason === null) continue;
    for (const rawPart of candidateParts) {
      const part = normalizeTitle(rawPart);
      if (part === name) return true;
      if (normalizeTitle(stripSeasonSuffix(rawName)) === normalizeTitle(stripSeasonSuffix(rawPart))) {
        return true;
      }
    }
  }
  return false;
}

function matchesAnimeBaseTitle(anime, candidateTitle) {
  const names = [
    anime?.title?.english,
    anime?.title?.romaji,
    anime?.title?.native,
    ...(Array.isArray(anime?.synonyms) ? anime.synonyms : [])
  ].map(name => normalizeTitle(stripSeasonSuffix(name)))
    .filter(Boolean);
  const candidateParts = titleParts(candidateTitle)
    .map(part => normalizeTitle(stripSeasonSuffix(part)))
    .filter(Boolean);
  return names.some(name => candidateParts.includes(name));
}

async function fetchPublicHtml(url) {
  const response = await safeGet(url, {
    timeout: 10000,
    responseType: 'text',
    maxContentLength: 4 * 1024 * 1024,
    maxBodyLength: 4 * 1024 * 1024,
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; AnimeStreamHub/1.0)',
      'Accept-Language': 'en-US,en;q=0.9'
    }
  });
  try {
    return typeof response.data === 'string' ? response.data : String(response.data || '');
  } finally {
    response.dispose?.();
  }
}

function createOfficialPlaylistDiscovery({
  fetchText = fetchPublicHtml,
  now = () => Date.now()
} = {}) {
  const playlistsByChannel = new Map();
  const validationCache = new Map();
  let refreshedAt = 0;
  let refreshPromise = null;

  async function refreshOfficialPlaylistIndex() {
    if (refreshPromise) return refreshPromise;
    refreshPromise = Promise.all(OFFICIAL_PLAYLIST_CHANNELS.map(async channel => {
      try {
        const html = await fetchText(channel.url);
        playlistsByChannel.set(channel.name, extractPlaylistCandidates(html, channel));
      } catch (error) {
        console.warn(`Official playlist index refresh failed for ${channel.name}:`, error.message);
        if (!playlistsByChannel.has(channel.name)) playlistsByChannel.set(channel.name, []);
      }
    })).then(() => {
      refreshedAt = now();
      return getStatus();
    }).finally(() => {
      refreshPromise = null;
    });
    return refreshPromise;
  }

  function getStatus() {
    const playlists = [...playlistsByChannel.values()].flat();
    return {
      refreshedAt,
      channels: OFFICIAL_PLAYLIST_CHANNELS.map(channel => ({
        name: channel.name,
        playlistCount: playlistsByChannel.get(channel.name)?.length || 0
      })),
      candidateCount: playlists.length
    };
  }

  async function verifyPlaylist(candidate, anime) {
    const primaryTitle = anime?.title?.english || anime?.title?.romaji || anime?.title?.native || '';
    const animeSeason = getSeasonNumber(primaryTitle) ?? 1;
    const candidateSeason = getSeasonNumber(candidate.title);
    const cacheKey = `${candidate.playlistId}:${animeSeason}`;
    const cached = validationCache.get(cacheKey);
    if (cached && cached.expiresAt > now()) return cached.result;

    let result = null;
    try {
      if (candidateSeason !== null && candidateSeason !== animeSeason) {
        validationCache.set(cacheKey, {
          result: null,
          expiresAt: now() + FAILED_VALIDATION_TTL_MS
        });
        return null;
      }
      const html = await fetchText(
        `https://www.youtube.com/playlist?list=${encodeURIComponent(candidate.playlistId)}`
      );
      const videos = extractPlaylistVideos(html);
      const episodeIndexes = {};
      let hasAmbiguousEpisodeNumbers = false;
      const maxEpisodeNumber = Number.isInteger(anime?.episodes) && anime.episodes > 0
        ? anime.episodes
        : 1500;
      for (const video of videos) {
        if (!isVerifiedEpisodeVideo(video, candidate.channel)) continue;
        const videoSeason = getSeasonNumber(video.title);
        if (videoSeason !== null && videoSeason !== animeSeason) continue;
        if (candidateSeason === null && animeSeason > 1 && videoSeason !== animeSeason) continue;
        const episodeNumber = extractEpisodeNumber(video.title);
        if (episodeNumber > maxEpisodeNumber) continue;
        if (Object.prototype.hasOwnProperty.call(episodeIndexes, episodeNumber)) {
          hasAmbiguousEpisodeNumbers = true;
          break;
        }
        episodeIndexes[episodeNumber] = video.index;
      }

      if (!hasAmbiguousEpisodeNumbers &&
          Object.keys(episodeIndexes).length >= MIN_VERIFIED_EPISODES) {
        result = { ...candidate, episodeIndexes };
      }
    } catch (error) {
      console.warn(`Official playlist verification failed for ${candidate.playlistId}:`, error.message);
    }

    validationCache.set(cacheKey, {
      result,
      expiresAt: now() + (result ? VALIDATION_TTL_MS : FAILED_VALIDATION_TTL_MS)
    });
    while (validationCache.size > MAX_VALIDATION_ENTRIES) {
      validationCache.delete(validationCache.keys().next().value);
    }
    return result;
  }

  async function getOfficialPlaylistsForAnime(anime) {
    if (!refreshedAt) await refreshOfficialPlaylistIndex();
    const matches = [...playlistsByChannel.values()]
      .flat()
      .filter(candidate =>
        matchesAnimeTitle(anime, candidate.title) ||
        matchesAnimeBaseTitle(anime, candidate.title)
      );
    const verified = await Promise.all(matches.map(candidate => verifyPlaylist(candidate, anime)));
    const curated = findOfficialPlaylist(anime);
    return [
      ...(curated ? [{ ...curated, channel: 'TMS Official YouTube' }] : []),
      ...verified.filter(Boolean)
    ];
  }

  return {
    refreshOfficialPlaylistIndex,
    getOfficialPlaylistsForAnime,
    getStatus
  };
}

const defaultDiscovery = createOfficialPlaylistDiscovery();

module.exports = {
  OFFICIAL_PLAYLIST_CHANNELS,
  REFRESH_INTERVAL_MS,
  parseInitialData,
  extractPlaylistCandidates,
  extractPlaylistVideos,
  extractEpisodeNumber,
  isMembershipOnly,
  isVerifiedEpisodeVideo,
  matchesAnimeTitle,
  createOfficialPlaylistDiscovery,
  refreshOfficialPlaylistIndex: defaultDiscovery.refreshOfficialPlaylistIndex,
  getOfficialPlaylistsForAnime: defaultDiscovery.getOfficialPlaylistsForAnime,
  getStatus: defaultDiscovery.getStatus
};

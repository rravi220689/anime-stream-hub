const express = require('express');
const cors = require('cors');
const axios = require('axios');
const path = require('path');
const fs = require('fs');
const os = require('os');
const https = require('https');
const dotenv = require('dotenv');
const { spawn } = require('child_process');
const { Ytdl } = require('@distube/ytdl-core');
const { BoundedCache } = require('./lib/bounded-cache');
const { isWithinStringLimit, parseBoundedInteger } = require('./lib/request-limits');
const { safeGet } = require('./lib/safe-fetch');
const { makeProxyUrl, rewriteHlsManifest } = require('./lib/hls-manifest');
const {
  TMS_CHANNEL_URL,
  OFFICIAL_YOUTUBE_PLAYLISTS,
  buildPlaylistLoadOptions
} = require('./lib/official-youtube');
const {
  REFRESH_INTERVAL_MS: OFFICIAL_PLAYLIST_REFRESH_INTERVAL_MS,
  refreshOfficialPlaylistIndex,
  getOfficialPlaylistsForAnime
} = require('./lib/official-playlist-discovery');
const {
  getOfficialFreeCatalog,
  fetchPlaylistEpisodes,
  findMatchingOfficialPlaylists
} = require('./lib/official-youtube-catalog');
const {
  resolveInternetEpisodeSources,
  getProviderHealthSnapshot
} = require('./lib/multi-source-resolver');
const { resolveEpisodeSubtitles } = require('./lib/subtitle-resolver');
const { getOfficialWatchLink } = require('./lib/official-watch-link');
const { getOfficialCatalogLinks } = require('./lib/official-catalog-links');
const { buildOfficialEpisodeSources } = require('./lib/official-episode-sources');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5050;
const ytdl = new Ytdl();

// Reusable HTTPS agent with connection pooling and keep-alive
const httpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 50,
  maxFreeSockets: 10,
  timeout: 30000
});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/releases', express.static(path.join(__dirname, 'releases')));
app.use('/vendor/hls', express.static(path.join(__dirname, 'node_modules', 'hls.js', 'dist'), {
  immutable: true,
  maxAge: '1y'
}));

// Simple in-memory cache to reduce external API requests and prevent rate-limiting
const cache = new BoundedCache({ maxEntries: 500, maxAgeMs: 15 * 60 * 1000 });
function getCache(key, ttlSeconds = 600) {
  return cache.get(key, ttlSeconds * 1000);
}
function setCache(key, data) {
  cache.set(key, data);
}

// AniList GraphQL client
const ANILIST_URL = 'https://graphql.anilist.co';

async function fetchAniList(query, variables = {}) {
  const cacheKey = JSON.stringify({ query, variables });
  const cached = getCache(cacheKey, 900); // 15 mins cache
  if (cached) return cached;

  try {
    const response = await axios.post(
      ANILIST_URL,
      { query, variables },
      {
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'User-Agent': 'Mozilla/5.0 AnimeStreamHub/1.0'
        },
        timeout: 10000
      }
    );
    if (response.data && response.data.data) {
      setCache(cacheKey, response.data.data);
      return response.data.data;
    }
    throw new Error('Invalid response structure');
  } catch (err) {
    console.error('AniList API Error:', err.message);
    throw err;
  }
}

// YouTube Scraper for Cartoons, Anime trailers & Full Videos
async function searchYouTube(query, maxResults = 24) {
  const cacheKey = `yt_${query}_${maxResults}`;
  const cached = getCache(cacheKey, 600);
  if (cached) return cached;

  try {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const response = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9'
      },
      timeout: 9000
    });

    const html = response.data;
    const match = html.match(/var ytInitialData = ({.*?});<\/script>/s) || html.match(/ytInitialData\s*=\s*({.*?});/s);
    if (!match) return [];

    const data = JSON.parse(match[1]);
    const contents = data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    const videos = [];

    for (const section of contents) {
      const items = section.itemSectionRenderer?.contents || [];
      for (const item of items) {
        const v = item.videoRenderer;
        if (v && v.videoId) {
          const title = v.title?.runs?.[0]?.text || 'Video';
          const thumbnail = v.thumbnail?.thumbnails?.slice(-1)[0]?.url || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;
          const duration = v.lengthText?.simpleText || 'N/A';
          const channel = v.ownerText?.runs?.[0]?.text || 'YouTube Channel';
          const views = v.viewCountText?.simpleText || 'Popular';
          const published = v.publishedTimeText?.simpleText || '';

          videos.push({
            id: v.videoId,
            title,
            thumbnail,
            duration,
            channel,
            views,
            published,
            type: 'youtube',
            embedUrl: `https://www.youtube-nocookie.com/embed/${v.videoId}?autoplay=1&enablejsapi=1`
          });

          if (videos.length >= maxResults) break;
        }
      }
      if (videos.length >= maxResults) break;
    }

    setCache(cacheKey, videos);
    return videos;
  } catch (err) {
    console.error('YouTube Search error:', err.message);
    return [];
  }
}

// ---------------- API ENDPOINTS ---------------- //

// 0. Official Free Full-Episode Anime Catalog (Muse Asia, Muse India, Ani-One, TMS, GundamInfo, It's Anime)
app.get('/api/anime/official-free', async (req, res) => {
  try {
    const catalog = await getOfficialFreeCatalog();
    const data = catalog.map(entry => ({
      id: `official-${entry.playlistId}`,
      type: 'official-playlist-series',
      title: entry.title,
      playlistId: entry.playlistId,
      firstVideoId: entry.firstVideoId || '',
      thumbnail: entry.thumbnail || '',
      format: entry.language || 'FREE OFFICIAL',
      channel: `${entry.channel} • ${entry.language || 'Free Episodes'}`,
      officialUrl: entry.officialUrl,
      episodes: entry.episodes || 12,
      externalMirrors: {
        justwatch: `https://www.justwatch.com/in/search?q=${encodeURIComponent(entry.title)}`,
        pluto: 'https://pluto.tv/us/shows/category/anime/',
        tms: TMS_CHANNEL_URL,
        ...getOfficialCatalogLinks({ title: { english: entry.title } })
      }
    }));
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to load official free catalog', error: error.message });
  }
});

// 0b. Resolve individual episode videos inside an official YouTube playlist
app.get('/api/anime/official-playlist/:playlistId', async (req, res) => {
  try {
    const playlistId = String(req.params.playlistId || '').trim();
    if (!/^[\w-]{10,}$/.test(playlistId)) {
      return res.status(400).json({ success: false, message: 'Invalid YouTube playlist ID' });
    }
    const firstVideoId = typeof req.query.firstVideoId === 'string' && /^[\w-]{11}$/.test(req.query.firstVideoId)
      ? req.query.firstVideoId
      : '';
    const episodes = await fetchPlaylistEpisodes(playlistId, firstVideoId);
    res.json({ success: true, playlistId, data: episodes });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to resolve playlist episodes', error: error.message });
  }
});

app.get('/api/anime/latest', async (req, res) => {
  try {
    const page = parseBoundedInteger(req.query.page, 1, 1000);
    const perPage = parseBoundedInteger(req.query.limit, 24, 50);
    const query = `
      query ($page: Int, $perPage: Int) {
        Page(page: $page, perPage: $perPage) {
          pageInfo { total currentPage lastPage hasNextPage perPage }
          airingSchedules(notYetAired: false, sort: TIME_DESC) {
            id
            airingAt
            episode
            media {
              id
              idMal
              title { english romaji native }
              coverImage { extraLarge large medium }
              bannerImage
              episodes
              duration
              averageScore
              popularity
              format
              genres
              status
              seasonYear
              description(asHtml: false)
              trailer { id site }
            }
          }
        }
      }
    `;
    const data = await fetchAniList(query, { page, perPage });
    const schedules = data.Page?.airingSchedules || [];
    const latestReleases = schedules.map(s => ({
      ...s.media,
      latestEpisode: s.episode,
      airingAt: s.airingAt,
      isLatestRelease: true
    }));

    res.json({ success: true, data: latestReleases, pageInfo: data.Page?.pageInfo });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch latest releases', error: error.message });
  }
});

// 0c. Live status of backend internet streaming sources
app.get('/api/sources/status', (req, res) => {
  res.json({ success: true, sources: getProviderHealthSnapshot() });
});

// 0d. Dynamic multi-source internet resolver for any anime episode
app.get('/api/anime/episode-sources', async (req, res) => {
  try {
    const id = parseInt(req.query.id, 10);
    const episode = parseBoundedInteger(req.query.episode, 1, 1500);
    if (!id) {
      return res.status(400).json({ success: false, message: 'A valid numeric anime id is required' });
    }

    const query = `query ($id: Int) {
      Media(id: $id, type: ANIME) {
        id
        format
        episodes
        title { english romaji native userPreferred }
        synonyms
        coverImage { large }
      }
    }`;
    const data = await fetchAniList(query, { id });
    const anime = data.Media;
    if (!anime) {
      return res.status(404).json({ success: false, message: 'Anime not found' });
    }

    const isMovie = anime.format === 'MOVIE';
    const titles = [
      anime.title?.english,
      anime.title?.romaji,
      anime.title?.userPreferred,
      ...(anime.synonyms || [])
    ].filter(Boolean);

    const servers = [];
    const officialMatches = await findMatchingOfficialPlaylists(anime).catch(() => []);
    if (officialMatches.length > 0) {
      const primary = officialMatches[0];
      try {
        const eps = await fetchPlaylistEpisodes(primary.playlistId, primary.firstVideoId);
        const matchEp = eps.find(e => e.number === episode) || eps[episode - 1];
        if (matchEp) {
          servers.push({
            name: `Official Episode (${primary.channel} • ${primary.language})`,
            type: 'youtube',
            url: matchEp.embedUrl,
            youtubeId: matchEp.videoId,
            watchUrl: matchEp.watchUrl
          });
        }
      } catch (err) {
        console.warn('Official playlist lookup warning:', err.message);
      }
      for (const match of officialMatches) {
        servers.push({
          name: `Official Playlist: ${match.channel} (${match.language})`,
          type: 'official-youtube-playlist',
          playlistId: match.playlistId,
          playlistOptions: buildPlaylistLoadOptions(match.playlistId, episode),
          officialUrl: match.officialUrl
        });
      }
    }

    const internetServers = await resolveInternetEpisodeSources({
      animeId: id,
      titles,
      episodeNumber: episode,
      isMovie
    });
    servers.push(...internetServers);

    res.json({ success: true, id, episode, servers });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to resolve episode sources', error: error.message });
  }
});
app.get('/api/anime/trending', async (req, res) => {
  try {
    const page = parseBoundedInteger(req.query.page, 1, 1000);
    const perPage = parseBoundedInteger(req.query.limit, 24, 50);
    const query = `
      query ($page: Int, $perPage: Int) {
        Page(page: $page, perPage: $perPage) {
          pageInfo { total currentPage lastPage hasNextPage perPage }
          media(type: ANIME, sort: TRENDING_DESC) {
            id
            idMal
            title { english romaji native }
            coverImage { extraLarge large medium }
            bannerImage
            episodes
            duration
            averageScore
            popularity
            format
            genres
            status
            seasonYear
            description(asHtml: false)
            trailer { id site }
          }
        }
      }
    `;
    const data = await fetchAniList(query, { page, perPage });
    res.json({ success: true, data: data.Page.media, pageInfo: data.Page.pageInfo });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch trending anime', error: error.message });
  }
});

// 2. All-Time Popular Anime & Animated Series
app.get('/api/anime/popular', async (req, res) => {
  try {
    const page = parseBoundedInteger(req.query.page, 1, 1000);
    const perPage = parseBoundedInteger(req.query.limit, 24, 50);
    const query = `
      query ($page: Int, $perPage: Int) {
        Page(page: $page, perPage: $perPage) {
          pageInfo { total currentPage lastPage hasNextPage perPage }
          media(type: ANIME, sort: POPULARITY_DESC) {
            id
            idMal
            title { english romaji }
            coverImage { extraLarge large }
            bannerImage
            episodes
            averageScore
            format
            genres
            status
            seasonYear
            description(asHtml: false)
            trailer { id site }
          }
        }
      }
    `;
    const data = await fetchAniList(query, { page, perPage });
    res.json({ success: true, data: data.Page.media, pageInfo: data.Page.pageInfo });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch popular anime', error: error.message });
  }
});

// 3. Animated Movies
app.get('/api/anime/movies', async (req, res) => {
  try {
    const page = parseBoundedInteger(req.query.page, 1, 1000);
    const perPage = parseBoundedInteger(req.query.limit, 24, 50);
    const query = `
      query ($page: Int, $perPage: Int) {
        Page(page: $page, perPage: $perPage) {
          pageInfo { total currentPage lastPage hasNextPage perPage }
          media(type: ANIME, format: MOVIE, sort: POPULARITY_DESC) {
            id
            idMal
            title { english romaji }
            coverImage { extraLarge large }
            bannerImage
            episodes
            duration
            averageScore
            format
            genres
            status
            seasonYear
            description(asHtml: false)
            trailer { id site }
          }
        }
      }
    `;
    const data = await fetchAniList(query, { page, perPage });
    res.json({ success: true, data: data.Page.media, pageInfo: data.Page.pageInfo });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch movies', error: error.message });
  }
});

// 4. Cartoons & Kids / Family Animations
app.get('/api/anime/cartoons', async (req, res) => {
  try {
    const page = parseBoundedInteger(req.query.page, 1, 1000);
    const perPage = parseBoundedInteger(req.query.limit, 24, 50);
    const query = `
      query ($page: Int, $perPage: Int) {
        Page(page: $page, perPage: $perPage) {
          pageInfo { total currentPage lastPage hasNextPage perPage }
          media(type: ANIME, genre_in: ["Comedy", "Adventure", "Fantasy"], sort: POPULARITY_DESC) {
            id
            idMal
            title { english romaji }
            coverImage { extraLarge large }
            bannerImage
            episodes
            averageScore
            format
            genres
            status
            seasonYear
            description(asHtml: false)
            trailer { id site }
          }
        }
      }
    `;
    const data = await fetchAniList(query, { page, perPage });
    res.json({ success: true, data: data.Page.media, pageInfo: data.Page.pageInfo });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch cartoons', error: error.message });
  }
});

// 5. Universal Search (Anime, Cartoons, Series)
app.get('/api/anime/search', async (req, res) => {
  try {
    const q = req.query.q;
    const genre = req.query.genre;
    const format = req.query.format;
    const page = parseBoundedInteger(req.query.page, 1, 1000);
    const perPage = parseBoundedInteger(req.query.limit, 24, 50);

    if (!isWithinStringLimit(q, 200) ||
        !isWithinStringLimit(genre, 80) ||
        !isWithinStringLimit(format, 30)) {
      return res.status(400).json({ success: false, message: 'Search filters are invalid or too long' });
    }

    if (!q && !genre && !format) {
      return res.status(400).json({ success: false, message: 'Search parameter required' });
    }

    const query = `
      query ($search: String, $genre: String, $format: MediaFormat, $page: Int, $perPage: Int) {
        Page(page: $page, perPage: $perPage) {
          pageInfo { total currentPage lastPage hasNextPage perPage }
          media(type: ANIME, search: $search, genre: $genre, format: $format, sort: SEARCH_MATCH) {
            id
            idMal
            title { english romaji native }
            coverImage { extraLarge large }
            bannerImage
            episodes
            duration
            averageScore
            format
            genres
            status
            seasonYear
            description(asHtml: false)
            trailer { id site }
          }
        }
      }
    `;

    const variables = { page, perPage };
    if (q) variables.search = q;
    if (genre) variables.genre = genre;
    if (format) variables.format = format;

    const data = await fetchAniList(query, variables);
    res.json({ success: true, data: data.Page.media, pageInfo: data.Page.pageInfo });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Search failed', error: error.message });
  }
});

// 5b. Comprehensive Anime Directory / Catalog (A-Z & Filterable List)
app.get('/api/anime/directory', async (req, res) => {
  try {
    const page = parseBoundedInteger(req.query.page, 1, 1000);
    const perPage = parseBoundedInteger(req.query.limit, 24, 50);
    const status = req.query.status || undefined; // 'RELEASING', 'FINISHED', 'NOT_YET_RELEASED'
    const genre = req.query.genre || undefined;
    const format = req.query.format || undefined;
    const search = req.query.search || undefined;

    if (!isWithinStringLimit(status, 30) ||
        !isWithinStringLimit(genre, 80) ||
        !isWithinStringLimit(format, 30) ||
        !isWithinStringLimit(search, 200)) {
      return res.status(400).json({ success: false, message: 'Directory filters are invalid or too long' });
    }

    // Sort mapping
    let sort = ['POPULARITY_DESC'];
    if (req.query.sort === 'rating') sort = ['SCORE_DESC'];
    else if (req.query.sort === 'latest') sort = ['START_DATE_DESC'];
    else if (req.query.sort === 'az') sort = ['TITLE_ROMAJI'];
    else if (req.query.sort === 'za') sort = ['TITLE_ROMAJI_DESC'];
    else if (req.query.sort === 'episodes') sort = ['EPISODES_DESC'];

    const query = `
      query ($page: Int, $perPage: Int, $status: MediaStatus, $genre: String, $format: MediaFormat, $sort: [MediaSort], $search: String) {
        Page(page: $page, perPage: $perPage) {
          pageInfo { total currentPage lastPage hasNextPage perPage }
          media(type: ANIME, status: $status, genre: $genre, format: $format, sort: $sort, search: $search) {
            id
            idMal
            title { english romaji native }
            coverImage { extraLarge large medium }
            bannerImage
            format
            episodes
            duration
            status
            seasonYear
            averageScore
            popularity
            genres
            description(asHtml: false)
            trailer { id site }
          }
        }
      }
    `;

    const variables = { page, perPage, sort };
    if (status) variables.status = status;
    if (genre) variables.genre = genre;
    if (format) variables.format = format;
    if (search) variables.search = search;

    const data = await fetchAniList(query, variables);
    res.json({
      success: true,
      data: data.Page.media,
      pageInfo: data.Page.pageInfo
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch directory', error: error.message });
  }
});

// 6. Detailed Anime Info + Streaming Links & Episodes
app.get('/api/anime/details/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: 'Invalid anime ID' });

    const query = `
      query ($id: Int) {
        Media(id: $id, type: ANIME) {
          id
          idMal
          title { english romaji native }
          synonyms
          coverImage { extraLarge large }
          bannerImage
          format
          episodes
          nextAiringEpisode { episode airingAt }
          duration
          status
          seasonYear
          averageScore
          popularity
          genres
          studios(isMain: true) { nodes { name } }
          description(asHtml: false)
          trailer { id site }
          streamingEpisodes {
            title
            thumbnail
            url
            site
          }
          recommendations(perPage: 6, sort: RATING_DESC) {
            nodes {
              mediaRecommendation {
                id
                idMal
                title { english romaji }
                coverImage { large }
                format
                averageScore
              }
            }
          }
        }
      }
    `;

    const data = await fetchAniList(query, { id });
    const anime = data.Media;
    if (!anime) return res.status(404).json({ success: false, message: 'Anime not found' });

    // Determine total episodes (for ongoing series, use nextAiringEpisode - 1 or default)
    const isMovie = anime.format === 'MOVIE';
    let totalEps = anime.episodes;
    if (!totalEps && anime.nextAiringEpisode?.episode) {
      totalEps = anime.nextAiringEpisode.episode - 1;
    }
    if (!totalEps) {
      totalEps = isMovie ? 1 : 24;
    }
    const targetEp = parseBoundedInteger(req.query.episode, 1, 1500);
    const mainTitle = anime.title.english || anime.title.romaji;
    const allTitles = [
      anime.title?.english,
      anime.title?.romaji,
      ...(anime.synonyms || [])
    ].filter(Boolean);

    const [officialMatches, officialPlaylists] = await Promise.all([
      findMatchingOfficialPlaylists(anime).catch(() => []),
      getOfficialPlaylistsForAnime(anime).catch(() => [])
    ]);
    const primaryMatch = officialMatches[0] || (officialPlaylists[0]
      ? {
          playlistId: officialPlaylists[0].playlistId,
          channel: officialPlaylists[0].channel || 'Official YouTube',
          language: 'Official Free',
          firstVideoId: ''
        }
      : null);
    let resolvedOfficialEpisodes = [];
    if (primaryMatch) {
      try {
        resolvedOfficialEpisodes = await fetchPlaylistEpisodes(primaryMatch.playlistId, primaryMatch.firstVideoId);
      } catch (err) {
        console.warn('Official playlist episode fetch warning:', err.message);
      }
    }
    const resolvedByNumber = new Map();
    for (const ep of resolvedOfficialEpisodes) {
      if (!resolvedByNumber.has(ep.number)) resolvedByNumber.set(ep.number, ep);
    }

    const effectiveTotal = !anime.episodes && resolvedOfficialEpisodes.length > 0
      ? Math.max(totalEps, resolvedOfficialEpisodes.length)
      : totalEps;
    const episodeCount = Math.min(Math.max(1, effectiveTotal), 1500);
    const clampedTargetEp = Math.min(targetEp, episodeCount);

    // When no official playlist covers the target episode, auto-fetch working
    // streams across multiple internet sources for immediate playback.
    const targetHasOfficial = resolvedByNumber.has(clampedTargetEp) || !!resolvedOfficialEpisodes[clampedTargetEp - 1];
    const [targetInternetServers, targetSubtitle] = await Promise.all([
      targetHasOfficial
        ? Promise.resolve([])
        : resolveInternetEpisodeSources({
            animeId: anime.id,
            titles: allTitles,
            episodeNumber: clampedTargetEp,
            isMovie
          }).catch(() => []),
      resolveEpisodeSubtitles({
        titles: allTitles,
        episodeNumber: clampedTargetEp,
        isMovie
      }).catch(() => null)
    ]);

    const episodes = [];

    // Official, ad-supported services and a legal availability guide.
    // These open the provider's own player; they are not proxied or downloaded.
    const externalMirrors = {
      justwatch: `https://www.justwatch.com/in/search?q=${encodeURIComponent(mainTitle)}`,
      pluto: 'https://pluto.tv/us/shows/category/anime/',
      tms: TMS_CHANNEL_URL,
      ...getOfficialCatalogLinks(anime)
    };

    for (let i = 1; i <= episodeCount; i++) {
      // Find matching streaming episode if available
      const streamEp = anime.streamingEpisodes?.[i - 1];
      const resolvedEp = resolvedByNumber.get(i) || resolvedOfficialEpisodes[i - 1] || null;

      const servers = [];

      if (resolvedEp && primaryMatch) {
        servers.push({
          name: `Official Episode (${primaryMatch.channel} • ${primaryMatch.language})`,
          type: 'youtube',
          url: resolvedEp.embedUrl,
          youtubeId: resolvedEp.videoId,
          watchUrl: resolvedEp.watchUrl
        });
      } else if (i === clampedTargetEp && targetInternetServers.length > 0) {
        servers.push(...targetInternetServers);
      } else if (!resolvedEp && !officialMatches.length && !officialPlaylists.length) {
        servers.push({
          name: 'Auto-Find Episode Stream (Internet Sources)',
          type: 'auto-resolve',
          url: `/api/anime/episode-sources?id=${anime.id}&episode=${i}`
        });
      }

      const seenPlaylistIds = new Set();
      for (const srv of buildOfficialEpisodeSources({ anime, episodeNumber: i, officialPlaylists })) {
        seenPlaylistIds.add(srv.playlistId);
        servers.push(srv);
      }
      for (const match of officialMatches) {
        if (seenPlaylistIds.has(match.playlistId)) continue;
        seenPlaylistIds.add(match.playlistId);
        servers.push({
          name: `Official Playlist: ${match.channel} (${match.language})`,
          type: 'official-youtube-playlist',
          playlistId: match.playlistId,
          playlistOptions: buildPlaylistLoadOptions(match.playlistId, i),
          officialUrl: match.officialUrl
        });
      }

      const officialWatchLink = getOfficialWatchLink(streamEp);
      if (officialWatchLink) {
        servers.push({
          name: `Official link (${officialWatchLink.site})`,
          type: 'official-external',
          site: officialWatchLink.site,
          url: officialWatchLink.url
        });
      }

      if (anime.trailer && anime.trailer.site === 'youtube' && anime.trailer.id) {
        const trailerId = String(anime.trailer.id).trim();
        servers.push({
          name: 'Official Trailer (YouTube HD)',
          type: 'youtube',
          url: `https://www.youtube.com/embed/${encodeURIComponent(trailerId)}?autoplay=1&enablejsapi=1&cc_load_policy=1&cc_lang_pref=en`,
          youtubeId: trailerId,
          watchUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(trailerId)}`
        });
      }

      if (!officialMatches.length && !officialPlaylists.length && !officialWatchLink && (i !== clampedTargetEp || targetInternetServers.length === 0)) {
        servers.push({
          name: 'Official Watch Guide (JustWatch)',
          type: 'official-external',
          site: 'JustWatch',
          url: externalMirrors.justwatch
        });
      }

      episodes.push({
        number: i,
        title: resolvedEp?.title || streamEp?.title || `Episode ${i}`,
        thumbnail: resolvedEp?.thumbnail || streamEp?.thumbnail || anime.coverImage.large,
        subtitleUrl: i === clampedTargetEp ? (servers.find(s => s.subtitleUrl)?.subtitleUrl || targetSubtitle?.proxyVttUrl || null) : null,
        rawSubtitleUrl: i === clampedTargetEp ? (servers.find(s => s.rawSubtitleUrl)?.rawSubtitleUrl || targetSubtitle?.rawUrl || null) : null,
        servers
      });
    }

    res.json({
      success: true,
      data: {
        ...anime,
        episodesList: episodes,
        externalMirrors
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch details', error: error.message });
  }
});

// Legacy anime source extraction is disabled; only verified official embeds remain.
app.get('/api/anime/stream', (req, res) => {
  res.status(410).json({
    success: false,
    message: 'Anime source extraction is disabled. Only verified official in-site embeds are supported.'
  });
});

app.get('/api/proxy/subtitle', async (req, res) => {
  let upstream;
  try {
    if (typeof req.query.url !== 'string') {
      return res.status(400).send('Missing subtitle URL');
    }
    upstream = await safeGet(req.query.url, {
      headers: getAnimeBrowserHeaders(req.query.referer),
      responseType: 'text',
      timeout: 15000,
      maxContentLength: 3 * 1024 * 1024
    });
    const body = String(upstream.data).replace(/^\uFEFF/, '');
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(srtToVtt(body));
  } catch (error) {
    res.status(502).send('Subtitle source is unavailable');
  } finally {
    upstream?.dispose?.();
  }
});

// On-demand subtitle lookup for any title and episode
app.get('/api/subtitles/search', async (req, res) => {
  try {
    const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
    if (!title || !isWithinStringLimit(title, 200)) {
      return res.status(400).json({ success: false, message: 'A valid title is required' });
    }
    const episode = parseBoundedInteger(req.query.episode, 1, 1500);
    const isMovie = req.query.isMovie === '1' || req.query.format === 'MOVIE';
    const subtitle = await resolveEpisodeSubtitles({ titles: [title], episodeNumber: episode, isMovie });
    res.json({ success: true, subtitle });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Subtitle search failed', error: error.message });
  }
});

// 7. YouTube Real-Time Search for Cartoons & Videos
app.get('/api/youtube/search', async (req, res) => {
  try {
    if (!isWithinStringLimit(req.query.q, 200)) {
      return res.status(400).json({ success: false, message: 'Search query is too long or invalid' });
    }
    const q = typeof req.query.q === 'string' && req.query.q
      ? req.query.q
      : 'classic cartoons full episodes';
    const limit = parseBoundedInteger(req.query.limit, 20, 24);
    const results = await searchYouTube(q, limit);
    res.json({ success: true, query: q, data: results });
  } catch (error) {
    res.status(500).json({ success: false, message: 'YouTube search failed', error: error.message });
  }
});

// 8. Curated Cartoon & Animation Collections from YouTube
app.get('/api/youtube/cartoons', async (req, res) => {
  try {
    const category = req.query.category || 'popular';
    let searchQuery = 'classic animation cartoon full episode';

    if (category === 'tom-jerry') searchQuery = 'Tom and Jerry full episodes cartoons Warner';
    else if (category === 'looney-tunes') searchQuery = 'Looney Tunes Bugs Bunny full episodes';
    else if (category === 'pokemon') searchQuery = 'Pokemon full episodes animation';
    else if (category === 'anime-official') searchQuery = 'Muse Asia full anime episodes English';
    else if (category === 'ben-10') searchQuery = 'Ben 10 full episode cartoon network';
    else if (category === 'popeye') searchQuery = 'Popeye the Sailor Man cartoon full';

    const results = await searchYouTube(searchQuery, 24);
    res.json({ success: true, category, data: results });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch curated cartoons', error: error.message });
  }
});

// Helper to calculate realistic multi-resolution file sizes based on duration
function calculateFileSizes(durationStr, isMovie = false) {
  let minutes = 24; // default anime episode length
  if (durationStr) {
    if (typeof durationStr === 'number') {
      minutes = durationStr;
    } else if (typeof durationStr === 'string') {
      const matchMin = durationStr.match(/(\d+)\s*min/i);
      const matchColon = durationStr.match(/(\d+):(\d+)/);
      if (matchMin) {
        minutes = parseInt(matchMin[1]);
      } else if (matchColon) {
        minutes = parseInt(matchColon[1]) + parseInt(matchColon[2]) / 60;
      } else if (!isNaN(parseFloat(durationStr))) {
        minutes = parseFloat(durationStr);
      }
    }
  } else if (isMovie) {
    minutes = 105;
  }
  minutes = Math.max(1, Math.min(minutes, 360));

  const size1080 = Math.round(minutes * 13.8); // ~330 MB for 24 min
  const size720 = Math.round(minutes * 7.2);   // ~172 MB for 24 min
  const size480 = Math.round(minutes * 3.8);   // ~91 MB for 24 min
  const size360 = Math.round(minutes * 2.0);   // ~48 MB for 24 min
  const sizeMp3 = Math.round(minutes * 1.4);   // ~33 MB for 24 min
  const sizeWebm = Math.round(minutes * 6.5);  // ~156 MB for 24 min

  const formatSize = (mb) => (mb >= 1000 ? (mb / 1024).toFixed(1) + ' GB' : mb + ' MB');

  return {
    '1080p': formatSize(size1080),
    '720p': formatSize(size720),
    '480p': formatSize(size480),
    '360p': formatSize(size360),
    'mp3': formatSize(sizeMp3),
    'webm': formatSize(sizeWebm),
    minutes: Math.round(minutes)
  };
}

// Shared request headers for permitted media and subtitle sources.
function getAnimeBrowserHeaders(referer = '') {
  let ref = '';
  try {
    const candidate = new URL(referer);
    if (['http:', 'https:'].includes(candidate.protocol) && !candidate.username && !candidate.password) {
      ref = candidate.href;
    }
  } catch (_) {}
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': '*/*',
    'Accept-Language': 'en-US,en;q=0.9',
    'Connection': 'keep-alive'
  };
  if (ref) {
    headers.Referer = ref;
    headers.Origin = new URL(ref).origin;
  }
  return headers;
}

async function resolveAnimeEmbedSource() {
  throw new Error('Anime source extraction is disabled. Only verified official in-site embeds are supported.');
}

// Convert SubRip (SRT) subtitles to WebVTT format (passes through existing WebVTT)
function srtToVtt(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  if (clean.trimStart().startsWith('WEBVTT')) return clean;
  const normalized = clean.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const converted = normalized.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${converted}\n`;
}

// Convert WebVTT subtitles to SubRip (SRT) format
function vttToSrt(vttText) {
  const clean = String(vttText || '').replace(/^\uFEFF/, '');
  if (!clean.trimStart().startsWith('WEBVTT')) {
    return clean;
  }
  const lines = clean.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const srtLines = [];
  let index = 1;
  let inHeader = true;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (inHeader) {
      if (line === '' && i > 0) {
        inHeader = false;
      }
      continue;
    }
    if (line.includes('-->')) {
      srtLines.push(String(index++));
      const formattedTimestamp = line.replace(/(\d{2}:\d{2}:\d{2})\.(\d{3})/g, '$1,$2');
      srtLines.push(formattedTimestamp);
    } else if (line !== '') {
      srtLines.push(line);
    } else {
      srtLines.push('');
    }
  }
  return srtLines.join('\r\n');
}

// 9a. Subtitle Downloader Endpoint (.srt and .vtt)
app.get('/api/download/subtitle', async (req, res) => {
  let subResp;
  try {
    const rawUrl = req.query.url || '';
    const title = req.query.title || 'anime_episode';
    const reqFormat = (req.query.format || 'srt').toLowerCase();
    const episode = req.query.episode || '1';
    if (!['srt', 'vtt'].includes(reqFormat)) {
      return res.status(400).send('Subtitle format must be srt or vtt');
    }

    let subtitleMediaUrl = req.query.subUrl || '';
    let embedUrl = rawUrl;

    if (!subtitleMediaUrl && title) {
      const cleanTitle = String(title).replace(/\s+Ep\s+\d+$/i, '').trim();
      const found = await resolveEpisodeSubtitles({ titles: [cleanTitle], episodeNumber: Number(episode) || 1 }).catch(() => null);
      if (found?.rawUrl) {
        subtitleMediaUrl = found.rawUrl;
      }
    }

    if (!subtitleMediaUrl && rawUrl) {
      const resolved = await resolveAnimeEmbedSource(rawUrl, episode);
      subtitleMediaUrl = resolved.subtitleUrl;
      embedUrl = resolved.embedUrl;
    }

    if (!subtitleMediaUrl) {
      return res.status(404).send('No English subtitles found for this episode');
    }

    subResp = await safeGet(subtitleMediaUrl, {
      headers: getAnimeBrowserHeaders(req.query.embed || embedUrl),
      timeout: 15000,
      responseType: 'text',
      maxContentLength: 3 * 1024 * 1024
    });

    const cleanName = String(title).replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 80) || 'subtitles';
    const filename = `${cleanName}.${reqFormat}`;

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Type', reqFormat === 'srt' ? 'application/x-subrip; charset=utf-8' : 'text/vtt; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method === 'HEAD') {
      return res.end();
    }

    if (reqFormat === 'srt') {
      res.send(vttToSrt(subResp.data));
    } else {
      res.send(srtToVtt(subResp.data));
    }
  } catch (err) {
    console.error('Subtitle download proxy error:', err.message);
    if (!res.headersSent) res.status(502).send('Failed to fetch subtitle source');
  } finally {
    subResp?.dispose?.();
  }
});

// 9. Comprehensive Multi-Resolution Video Downloader Resolver (1080p, 720p, 480p, 360p, MP3, WebM)
app.get('/api/download/resolve', async (req, res) => {
  try {
    const videoUrl = req.query.url || '';
    const title = req.query.title || 'Video';
    const duration = req.query.duration || '24 min';
    const type = req.query.type || 'video';
    const isMovie = req.query.format === 'MOVIE' || title.toLowerCase().includes('movie');
    const sizes = calculateFileSizes(duration, isMovie);
    const episode = req.query.episode || '1';
    const streamType = typeof req.query.streamType === 'string' ? req.query.streamType.toLowerCase() : '';

    const ytMatch = videoUrl.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?v=|embed\/|v\/)|youtu\.be\/)([\w-]{11})/i);
    let videoId = ytMatch ? ytMatch[1] : (type === 'youtube' ? req.query.id : null);
    const isHlsSource = streamType === 'hls' || /\.m3u8(?:$|[?#])/i.test(videoUrl);
    const isDirectVideo = /\.(?:mp4|webm)(?:$|[?#])/i.test(videoUrl);
    const rawSubParam = typeof req.query.subUrl === 'string' && /^https?:\/\//i.test(req.query.subUrl)
      ? req.query.subUrl
      : '';

    const isAnime = type === 'anime';
    const seriesTitle = (typeof req.query.seriesTitle === 'string' && req.query.seriesTitle.trim())
      ? req.query.seriesTitle.trim()
      : String(title).replace(/\s+Ep\s+\d+$/i, '').trim();

    let resolvedAnime = null;
    let subtitleUrl = null;
    let subtitleVttUrl = null;
    let rawSubtitleSource = rawSubParam || null;

    if (!rawSubtitleSource && seriesTitle) {
      const subMatch = await resolveEpisodeSubtitles({
        titles: [seriesTitle],
        episodeNumber: Number(episode) || 1,
        isMovie
      }).catch(() => null);
      if (subMatch?.rawUrl) {
        rawSubtitleSource = subMatch.rawUrl;
      }
    }

    if (rawSubtitleSource) {
      subtitleUrl = `/api/download/subtitle?subUrl=${encodeURIComponent(rawSubtitleSource)}&title=${encodeURIComponent(title)}&episode=${encodeURIComponent(episode)}&format=srt`;
      subtitleVttUrl = `/api/download/subtitle?subUrl=${encodeURIComponent(rawSubtitleSource)}&title=${encodeURIComponent(title)}&episode=${encodeURIComponent(episode)}&format=vtt`;
    }

    if (isAnime && !videoId && !isDirectVideo && !isHlsSource && !subtitleUrl) {
      return res.status(410).json({
        success: false,
        message: 'Downloads are available for direct MP4 streams, YouTube videos, and resolved subtitles.'
      });
    }

    if (isAnime && !videoId && !isDirectVideo && !isHlsSource) {
      // Only subtitles are downloadable when the video itself is an external embed.
      resolutions = [];
    } else if (!videoId && !isDirectVideo && !isHlsSource) {
      // For YouTube cartoons/videos, search YouTube but filter out short clips
      try {
        const cleanQuery = title.replace(/\s+/g, ' ').trim();
        const searchResults = await searchYouTube(cleanQuery, 5);
        if (searchResults && searchResults.length > 0) {
          videoId = searchResults[0].id;
        }
      } catch (e) {
        console.warn('Resolver youtube search fallback:', e.message);
      }
    }

    // ALWAYS provide a direct attachment download URL for every resolution
    const buildDirectUrl = (quality, format) => {
      const p = new URLSearchParams();
      p.set('title', title);
      p.set('quality', quality);
      p.set('format', format);
      p.set('type', isAnime ? 'anime' : type);
      p.set('streamType', streamType || (isHlsSource ? 'hls' : ''));
      if (typeof req.query.referer === 'string') p.set('referer', req.query.referer);
      if (episode) p.set('episode', episode);
      if (videoId) p.set('id', videoId);
      else if (req.query.id) p.set('id', req.query.id);
      if (videoUrl) p.set('url', videoUrl);
      if (subtitleVttUrl) p.set('subtitleUrl', subtitleVttUrl);
      return `/api/download/file?${p.toString()}`;
    };

    let resolutions = [
      {
        quality: '1080p',
        format: 'mp4',
        name: '1080p Full HD',
        badge: '1080p FHD',
        badgeType: '1080p',
        size: sizes['1080p'],
        resolution: '1920x1080',
        bitrate: '~3.2 Mbps',
        recommended: true,
        directUrl: buildDirectUrl('1080p', 'mp4'),
        externalUrl: videoId ? `https://cobalt.tools/#https://www.youtube.com/watch?v=${videoId}` : (videoUrl || null),
        subtitleUrl: subtitleUrl
      },
      {
        quality: '720p',
        format: 'mp4',
        name: '720p High Definition',
        badge: '720p HD',
        badgeType: '720p',
        size: sizes['720p'],
        resolution: '1280x720',
        bitrate: '~1.8 Mbps',
        recommended: false,
        directUrl: buildDirectUrl('720p', 'mp4'),
        externalUrl: videoId ? `https://cobalt.tools/#https://www.youtube.com/watch?v=${videoId}` : (videoUrl || null),
        subtitleUrl: subtitleUrl
      },
      {
        quality: '480p',
        format: 'mp4',
        name: '480p Standard Quality',
        badge: '480p SD',
        badgeType: '480p',
        size: sizes['480p'],
        resolution: '854x480',
        bitrate: '~950 kbps',
        recommended: false,
        directUrl: buildDirectUrl('480p', 'mp4'),
        externalUrl: videoId ? `https://en.savefrom.net/1-youtube-video-downloader-4vA/?url=https://youtube.com/watch?v=${videoId}` : (videoUrl || null),
        subtitleUrl: subtitleUrl
      },
      {
        quality: '360p',
        format: 'mp4',
        name: '360p Mobile Saver',
        badge: '360p Mobile',
        badgeType: '360p',
        size: sizes['360p'],
        resolution: '640x360',
        bitrate: '~500 kbps',
        recommended: false,
        directUrl: buildDirectUrl('360p', 'mp4'),
        externalUrl: videoId ? `https://www.y2mate.com/youtube/${videoId}` : (videoUrl || null),
        subtitleUrl: subtitleUrl
      },
      {
        quality: '320kbps',
        format: 'mp3',
        name: 'MP3 High Quality Audio',
        badge: 'MP3 Audio',
        badgeType: 'mp3',
        size: sizes['mp3'],
        resolution: 'Audio Only',
        bitrate: '320 kbps MP3',
        recommended: false,
        directUrl: buildDirectUrl('320kbps', 'mp3'),
        externalUrl: videoId ? `https://www.y2mate.com/youtube-mp3/${videoId}` : (videoUrl || null),
        subtitleUrl: null
      },
    ];

    // These inputs are passed through/remuxed at their source quality. Avoid
    // advertising invented resolutions for them; YouTube's resolver selects a
    // real video track for each quality option.
    if ((isAnime && (isDirectVideo || isHlsSource)) || (!videoId && (isDirectVideo || isHlsSource))) {
      const originalVideo = resolutions.find(format => format.format === 'mp4');
      const audioOnly = resolutions.find(format => format.format === 'mp3');
      originalVideo.quality = 'original';
      originalVideo.name = 'Original quality video';
      originalVideo.badge = 'SOURCE';
      originalVideo.size = 'Varies';
      originalVideo.resolution = 'Source resolution';
      originalVideo.bitrate = 'Original stream';
      originalVideo.directUrl = buildDirectUrl('original', 'mp4');
      resolutions = [originalVideo, audioOnly].filter(Boolean);
    }

    // Add dedicated subtitle download option rows (.srt and .vtt)
    if (subtitleUrl) {
      resolutions.push({
        quality: 'English Subtitles',
        format: 'srt',
        name: 'English Subtitles (.srt)',
        badge: 'ENG SUB',
        badgeType: 'sub',
        size: '~45 KB',
        resolution: 'Text/Captions',
        bitrate: 'UTF-8 SRT',
        recommended: false,
        directUrl: subtitleUrl,
        externalUrl: rawSubtitleSource || resolvedAnime?.subtitleUrl || null,
        subtitleUrl: subtitleUrl
      });
      if (subtitleVttUrl) {
        resolutions.push({
          quality: 'English Subtitles VTT',
          format: 'vtt',
          name: 'English Subtitles (.vtt)',
          badge: 'WEBVTT',
          badgeType: 'sub',
          size: '~45 KB',
          resolution: 'Web Captions',
          bitrate: 'UTF-8 VTT',
          recommended: false,
          directUrl: subtitleVttUrl,
          externalUrl: rawSubtitleSource || null,
          subtitleUrl: subtitleVttUrl
        });
      }
    }

    // Dedicated fast mirrors & helper links
    const mirrors = [];
    if (videoId) {
      mirrors.push(
        { name: 'Cobalt HD Downloader', url: `https://cobalt.tools/#https://www.youtube.com/watch?v=${videoId}`, note: 'Ad-Free 1080p/720p/MP3' },
        { name: 'Y2Mate HD Converter', url: `https://www.y2mate.com/youtube/${videoId}`, note: 'Fast MP4 & MP3' },
        { name: 'SaveFrom Video Hub', url: `https://en.savefrom.net/1-youtube-video-downloader-4vA/?url=https://youtube.com/watch?v=${videoId}`, note: 'Direct Mobile Downloads' }
      );
    }
    const subtitlesList = [];
    if (subtitleUrl) {
      subtitlesList.push({
        language: 'English',
        format: 'srt',
        url: subtitleUrl
      });
      if (subtitleVttUrl) {
        subtitlesList.push({
          language: 'English',
          format: 'vtt',
          url: subtitleVttUrl
        });
      }
    }

    res.json({
      success: true,
      title,
      type: isAnime ? 'anime' : (ytMatch ? 'youtube' : type),
      videoId,
      sizes,
      formats: resolutions,
      subtitleUrl: subtitleUrl,
      subtitles: subtitlesList,
      mirrors,
      rawUrl: videoUrl
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Resolution failed', error: error.message });
  }
});

function readStreamLimited(stream, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    stream.on('data', chunk => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        stream.destroy(new Error('Upstream playlist is too large'));
        return;
      }
      chunks.push(chunk);
    });
    stream.once('error', reject);
    stream.once('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

async function proxyHlsResource(req, res) {
  let upstream;
  try {
    if (typeof req.query.url !== 'string') {
      return res.status(400).send('Missing upstream URL');
    }

    const rawReferer = typeof req.query.referer === 'string' && req.query.referer.trim()
      ? req.query.referer.trim()
      : (typeof req.query.embed === 'string' && req.query.embed.trim() ? req.query.embed.trim() : '');
    const cleanHeaders = {
      'User-Agent': 'Mozilla/5.0',
      'Accept': '*/*'
    };
    const headers = rawReferer ? getAnimeBrowserHeaders(rawReferer) : { ...cleanHeaders };
    if (req.headers.range) {
      headers.Range = req.headers.range;
      cleanHeaders.Range = req.headers.range;
    }

    const requestOptions = {
      method: req.method === 'HEAD' ? 'head' : 'get',
      headers,
      responseType: 'stream',
      timeout: 45000
    };

    try {
      upstream = await safeGet(req.query.url, requestOptions);
    } catch (firstError) {
      if (rawReferer && firstError.status === 403) {
        upstream = await safeGet(req.query.url, {
          ...requestOptions,
          headers: cleanHeaders
        });
      } else {
        throw firstError;
      }
    }
    const referer = rawReferer;

    const upstreamType = String(upstream.headers['content-type'] || '').toLowerCase();
    const isPlaylist = /\.m3u8(?:$|[?#])/i.test(upstream.upstreamUrl) ||
      upstreamType.includes('mpegurl') ||
      upstreamType.includes('vnd.apple.mpegurl');

    if (req.method === 'HEAD') {
      res.status(upstream.status);
      if (upstream.headers['content-type']) res.setHeader('Content-Type', upstream.headers['content-type']);
      if (upstream.headers['content-length']) res.setHeader('Content-Length', upstream.headers['content-length']);
      if (upstream.headers['accept-ranges']) res.setHeader('Accept-Ranges', upstream.headers['accept-ranges']);
      upstream.dispose();
      return res.end();
    }

    if (isPlaylist) {
      const playlist = await readStreamLimited(upstream.data, 2 * 1024 * 1024);
      const rewritten = rewriteHlsManifest(playlist, upstream.upstreamUrl, referer);
      upstream.dispose();
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(rewritten);
    }

    if (upstreamType.startsWith('text/html')) {
      upstream.data.destroy();
      upstream.dispose();
      return res.status(502).send('The video host returned an HTML page instead of media');
    }

    res.status(upstream.status);
    const safeContentType = /^[\w.+-]+\/[\w.+-]+(?:\s*;\s*charset=[\w-]+)?$/i.test(upstreamType)
      ? upstream.headers['content-type']
      : 'application/octet-stream';
    res.setHeader('Content-Type', safeContentType);
    for (const header of ['content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']) {
      if (upstream.headers[header]) res.setHeader(header, upstream.headers[header]);
    }
    res.setHeader('Cache-Control', 'private, max-age=30');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    upstream.data.once('close', () => upstream.dispose());
    upstream.data.once('error', error => {
      upstream.dispose();
      if (!res.headersSent) res.status(502);
      res.end();
      console.warn('Upstream media stream ended:', error.message);
    });
    req.once('aborted', () => upstream.data.destroy());
    res.once('close', () => {
      if (!res.writableEnded) upstream.data.destroy();
      upstream.dispose();
    });
    upstream.data.pipe(res);
  } catch (error) {
    upstream?.data?.destroy?.();
    upstream?.dispose?.();
    console.error('HLS/media proxy error:', error.message);
    if (!res.headersSent) res.status(502).send('The upstream video could not be loaded');
  }
}

// HLS playlists, encryption keys, map files, and segments are all proxied
// through one parser so relative and absolute URI references work consistently.
app.get('/api/proxy/hls/master.m3u8', proxyHlsResource);
app.get('/api/proxy/hls/sub.m3u8', proxyHlsResource);
app.get('/api/proxy/hls/segment.ts', proxyHlsResource);
app.get('/api/proxy/hls/resource', proxyHlsResource);
app.head('/api/proxy/hls/resource', proxyHlsResource);

// 9c. Direct Stream / File Downloader Proxy Endpoint with Content-Disposition
app.get('/api/download/file', async (req, res) => {
  try {
    const title = typeof req.query.title === 'string' ? req.query.title : 'video';
    const quality = typeof req.query.quality === 'string' ? req.query.quality : '1080p';
    const format = (typeof req.query.format === 'string' ? req.query.format : 'mp4').toLowerCase();
    const type = typeof req.query.type === 'string' ? req.query.type : 'video';
    const fileUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const episode = req.query.episode || '1';
    let videoId = typeof req.query.videoId === 'string'
      ? req.query.videoId
      : (type === 'youtube' && typeof req.query.id === 'string' ? req.query.id : '');
    if (!['mp4', 'mp3'].includes(format)) {
      return res.status(400).send('Unsupported download format');
    }

    const ytFileMatch = fileUrl.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?v=|embed\/|v\/)|youtu\.be\/)([\w-]{11})/i);
    if (!videoId && ytFileMatch) {
      videoId = ytFileMatch[1];
    }
    const isDirectFile = /\.(?:mp4|webm)(?:$|[?#])/i.test(fileUrl);
    const isHlsFile = (typeof req.query.streamType === 'string' && req.query.streamType.toLowerCase() === 'hls') ||
      /\.m3u8(?:$|[?#])/i.test(fileUrl);
    const isAnime = type === 'anime' && !videoId && !isDirectFile && !isHlsFile;
    if (isAnime) {
      return res.status(410).send(
        'Direct downloads are available for MP4 streams, YouTube videos, and subtitle tracks.'
      );
    }

    const cleanName = title.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 80) || 'video';
    const cleanQuality = quality.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'default';
    const filename = `${cleanName}_${cleanQuality}.${format}`;

    // Common headers enforcing genuine download to Downloads folder
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Type', format === 'mp3' ? 'audio/mpeg' : (format === 'webm' ? 'video/webm' : 'video/mp4'));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'none');

    if (req.method === 'HEAD') {
      return res.end();
    }

    // 1. ANIME: Stream directly via local HLS Proxy + FFmpeg (remux to MP4/MP3 with AAC stereo + English subtitles)
    if (isAnime) {
      const resolved = await resolveAnimeEmbedSource(fileUrl || req.query.id, episode);
      const masterUrl = resolved.masterM3u8Url;
      const embedUrl = resolved.embedUrl;
      const subVttUrl = resolved.subtitleUrl || (req.query.subtitleUrl && req.query.subtitleUrl.startsWith('http') ? req.query.subtitleUrl : null);

      const proxyMasterUrl = `http://127.0.0.1:${PORT}/api/proxy/hls/master.m3u8?url=${encodeURIComponent(masterUrl)}&embed=${encodeURIComponent(embedUrl)}`;

      let localSubPath = null;
      if (format !== 'mp3' && subVttUrl) {
        try {
          const subResp = await safeGet(subVttUrl, {
            headers: getAnimeBrowserHeaders(embedUrl),
            responseType: 'text',
            timeout: 12000,
            maxContentLength: 3 * 1024 * 1024
          });
          if (subResp.data && typeof subResp.data === 'string' && subResp.data.includes('-->')) {
            localSubPath = path.join(os.tmpdir(), `sub_${Date.now()}_${Math.random().toString(36).slice(2)}.vtt`);
            fs.writeFileSync(localSubPath, subResp.data);
          }
          subResp.dispose();
        } catch (sErr) {
          console.warn('Anime subtitle fetch warning for muxing:', sErr.message);
        }
      }

      let ffmpegArgs = [];
      if (format === 'mp3') {
        ffmpegArgs = [
          '-loglevel', 'error',
          '-allowed_extensions', 'ALL',
          '-allowed_segment_extensions', 'ALL',
          '-extension_picky', '0',
          '-protocol_whitelist', 'http,tcp,crypto',
          '-i', proxyMasterUrl,
          '-vn',
          '-c:a', 'libmp3lame',
          '-b:a', '320k',
          '-f', 'mp3',
          'pipe:1'
        ];
      } else {
        ffmpegArgs = [
          '-loglevel', 'error',
          '-allowed_extensions', 'ALL',
          '-allowed_segment_extensions', 'ALL',
          '-extension_picky', '0',
          '-protocol_whitelist', 'http,tcp,crypto',
          '-i', proxyMasterUrl
        ];
        if (localSubPath) {
          ffmpegArgs.push(
            '-i', localSubPath,
            '-map', '0:v:0',
            '-map', '0:a:0?',
            '-map', '1:0?',
            '-c:v', 'copy',
            '-c:a', 'aac',
            '-b:a', '192k',
            '-ac', '2',
            '-af', 'aresample=async=1000',
            '-disposition:a:0', 'default',
            '-c:s', 'mov_text',
            '-metadata:s:s:0', 'language=eng',
            '-metadata:s:s:0', 'handler_name=English',
            '-disposition:s:0', 'default+forced'
          );
        } else {
          ffmpegArgs.push(
            '-map', '0:v:0',
            '-map', '0:a:0?',
            '-c:v', 'copy',
            '-c:a', 'aac',
            '-b:a', '192k',
            '-ac', '2',
            '-af', 'aresample=async=1000',
            '-disposition:a:0', 'default'
          );
        }
        ffmpegArgs.push(
          '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
          '-f', 'mp4',
          'pipe:1'
        );
      }

      const ffmpeg = spawn('ffmpeg', ffmpegArgs);
      ffmpeg.stderr.on('data', (d) => {
        console.error('[ffmpeg stderr]', d.toString());
      });
      ffmpeg.on('error', (err) => {
        console.error('Anime ffmpeg stream error:', err.message);
        if (localSubPath) {
          try { fs.unlinkSync(localSubPath); } catch (_) {}
        }
        if (!res.headersSent) res.status(500).end();
      });

      const cleanup = () => {
        try { ffmpeg.kill('SIGKILL'); } catch (_) {}
        if (localSubPath) {
          try { fs.unlinkSync(localSubPath); } catch (_) {}
        }
      };

      res.once('close', () => {
        if (!res.writableEnded) cleanup();
      });
      ffmpeg.on('close', cleanup);

      return ffmpeg.stdout.pipe(res);
    }

    // 2. YouTube streaming via @distube/ytdl-core + ffmpeg muxing
    if (!videoId && fileUrl) {
      const ytMatch = fileUrl.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|v\/)|youtu\.be\/)([\w-]{11})/i);
      if (ytMatch) videoId = ytMatch[1];
    }

    const streamType = typeof req.query.streamType === 'string' ? req.query.streamType.toLowerCase() : '';
    const isHlsSource = streamType === 'hls' || /\.m3u8(?:$|[?#])/i.test(fileUrl);
    if (!isAnime && isHlsSource) {
      if (!fileUrl) return res.status(400).send('Missing HLS stream URL');
      const referer = typeof req.query.referer === 'string' ? req.query.referer : '';
      const proxyMasterUrl = `http://127.0.0.1:${PORT}/api/proxy/hls/master.m3u8?url=${encodeURIComponent(fileUrl)}&referer=${encodeURIComponent(referer)}`;
      const ffmpegArgs = format === 'mp3'
        ? [
            '-loglevel', 'error',
            '-allowed_extensions', 'ALL',
            '-allowed_segment_extensions', 'ALL',
            '-extension_picky', '0',
            '-protocol_whitelist', 'http,tcp,crypto',
            '-i', proxyMasterUrl,
            '-vn',
            '-c:a', 'libmp3lame',
            '-b:a', '320k',
            '-f', 'mp3',
            'pipe:1'
          ]
        : [
            '-loglevel', 'error',
            '-allowed_extensions', 'ALL',
            '-allowed_segment_extensions', 'ALL',
            '-extension_picky', '0',
            '-protocol_whitelist', 'http,tcp,crypto',
            '-i', proxyMasterUrl,
            '-map', '0:v:0',
            '-map', '0:a:0?',
            '-c:v', 'copy',
            '-c:a', 'aac',
            '-b:a', '192k',
            '-ac', '2',
            '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
            '-f', 'mp4',
            'pipe:1'
          ];
      const ffmpeg = spawn('ffmpeg', ffmpegArgs);
      ffmpeg.stderr.on('data', data => console.warn('[ffmpeg HLS download]', data.toString()));
      ffmpeg.once('error', error => {
        console.error('HLS download ffmpeg error:', error.message);
        if (!res.headersSent) res.status(500).end();
      });
      ffmpeg.once('close', code => {
        if (code !== 0 && !res.writableEnded && !res.headersSent) {
          res.status(502).end('Unable to convert the HLS stream');
        }
      });
      res.once('close', () => {
        if (!res.writableEnded) {
          try { ffmpeg.kill('SIGKILL'); } catch (_) {}
        }
      });
      return ffmpeg.stdout.pipe(res);
    }

    if (videoId || type === 'youtube') {
      const targetId = videoId || 'dQw4w9WgXcQ';
      if (format === 'mp3') {
        const audioStream = ytdl.download(targetId, {
          filter: f => !f.hasVideo && f.hasAudio
        });
        const ffmpeg = spawn('ffmpeg', [
          '-loglevel', 'error',
          '-i', 'pipe:0',
          '-vn',
          '-c:a', 'libmp3lame',
          '-b:a', '320k',
          '-f', 'mp3',
          'pipe:1'
        ]);
        ffmpeg.stdin.on('error', () => {});
        audioStream.on('error', (err) => {
          console.error('YouTube audio download stream error:', err.message);
          try { ffmpeg.kill('SIGKILL'); } catch (_) {}
          if (!res.headersSent) res.status(500).end();
        });
        ffmpeg.on('error', (err) => {
          console.error('YouTube ffmpeg audio error:', err.message);
          if (!res.headersSent) res.status(500).end();
        });
        res.once('close', () => {
          if (res.writableEnded) return;
          try { audioStream.destroy(); } catch (_) {}
          try { ffmpeg.kill('SIGKILL'); } catch (_) {}
        });
        audioStream.pipe(ffmpeg.stdin);
        return ffmpeg.stdout.pipe(res);
      }

      // MP4 / WebM with Muxed Audio + Video via ffmpeg
      const info = await ytdl.getInfo(targetId);
      const videoFormats = info.formats.filter(f => f.hasVideo && !f.hasAudio);
      const audioFormats = info.formats.filter(f => !f.hasVideo && f.hasAudio);
      videoFormats.sort((a, b) => (b.height || 0) - (a.height || 0));
      audioFormats.sort((a, b) => (b.audioBitrate || 0) - (a.audioBitrate || 0));

      const reqHeight = parseInt(quality) || 1080;
      const targetV = videoFormats.find(f => f.height === reqHeight) ||
                     videoFormats.find(f => f.height <= reqHeight) ||
                     videoFormats[0] ||
                     info.formats.find(f => f.hasVideo);

      const targetA = audioFormats[0] || info.formats.find(f => f.hasAudio);

      if (!targetV) {
        throw new Error('No video stream available for this video');
      }

      const videoStream = ytdl.download(targetId, { filter: f => f.itag === targetV.itag });
      const audioStream = targetA ? ytdl.download(targetId, { filter: f => f.itag === targetA.itag }) : null;

      videoStream.on('error', (err) => console.warn('ytdl videoStream err:', err.message));
      if (audioStream) audioStream.on('error', (err) => console.warn('ytdl audioStream err:', err.message));

      if (audioStream) {
        const ffmpeg = spawn('ffmpeg', [
          '-loglevel', 'error',
          '-i', 'pipe:3',
          '-i', 'pipe:4',
          '-map', '0:v:0',
          '-map', '1:a:0',
          '-c:v', 'copy',
          '-c:a', 'aac',
          '-b:a', '192k',
          '-ac', '2',
          '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
          '-f', 'mp4',
          'pipe:1'
        ], {
          stdio: ['pipe', 'pipe', 'pipe', 'pipe', 'pipe']
        });

        ffmpeg.stdio[3].on('error', () => {});
        ffmpeg.stdio[4].on('error', () => {});
        ffmpeg.stdin.on('error', () => {});
        ffmpeg.stdout.on('error', () => {});
        ffmpeg.on('error', (err) => {
          console.error('ffmpeg spawn error:', err.message);
          try { videoStream.destroy(); audioStream.destroy(); } catch (_) {}
          if (!res.headersSent) {
            const prog = info.formats.find(f => f.hasVideo && f.hasAudio);
            if (prog) {
              const progStream = ytdl.download(targetId, { filter: f => f.itag === prog.itag });
              res.once('close', () => {
                if (!res.writableEnded) {
                  try { progStream.destroy(); } catch (_) {}
                }
              });
              progStream.pipe(res);
              return;
            }
            res.status(503).send('FFmpeg is required to merge high-resolution YouTube streams');
          }
        });

        res.once('close', () => {
          if (res.writableEnded) return;
          try {
            videoStream.destroy();
            audioStream.destroy();
            ffmpeg.kill('SIGKILL');
          } catch (_) {}
        });

        videoStream.pipe(ffmpeg.stdio[3]);
        audioStream.pipe(ffmpeg.stdio[4]);
        return ffmpeg.stdout.pipe(res);
      } else {
        // Fallback: search for combined progressive stream with audio
        const prog = info.formats.find(f => f.hasVideo && f.hasAudio);
        if (prog) {
          const progStream = ytdl.download(targetId, { filter: f => f.itag === prog.itag });
          const ffmpeg = spawn('ffmpeg', [
            '-loglevel', 'error',
            '-i', 'pipe:0',
            '-c:v', 'copy',
            '-c:a', 'aac',
            '-b:a', '192k',
            '-ac', '2',
            '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
            '-f', 'mp4',
            'pipe:1'
          ]);
          ffmpeg.stdin.on('error', () => {});
          progStream.on('error', (err) => {
            console.warn('ProgStream err:', err.message);
            try { ffmpeg.kill('SIGKILL'); } catch (_) {}
            if (!res.headersSent) res.status(500).end();
          });
          res.once('close', () => {
            if (res.writableEnded) return;
            try { progStream.destroy(); } catch (_) {}
            try { ffmpeg.kill('SIGKILL'); } catch (_) {}
          });
          progStream.pipe(ffmpeg.stdin);
          return ffmpeg.stdout.pipe(res);
        } else {
          res.once('close', () => {
            if (res.writableEnded) return;
            try { videoStream.destroy(); } catch (_) {}
          });
          return videoStream.pipe(res);
        }
      }
    }

    // 3. Direct HTTP / HTTPS file streaming (MP4 / WebM / sample video)
    if (fileUrl && (fileUrl.startsWith('http://') || fileUrl.startsWith('https://'))) {
      const upstream = await safeGet(fileUrl, {
        responseType: 'stream',
        timeout: 45000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
      });

      if (format === 'mp3') {
        const ffmpeg = spawn('ffmpeg', [
          '-loglevel', 'error',
          '-i', 'pipe:0',
          '-vn',
          '-c:a', 'libmp3lame',
          '-b:a', '320k',
          '-f', 'mp3',
          'pipe:1'
        ]);
        ffmpeg.stdin.on('error', () => {});
        ffmpeg.on('error', err => {
          upstream.data.destroy();
          upstream.dispose();
          if (!res.headersSent) res.status(500).end();
          console.error('Direct MP3 conversion failed:', err.message);
        });
        upstream.data.once('error', err => {
          try { ffmpeg.kill('SIGKILL'); } catch (_) {}
          upstream.dispose();
          console.error('Direct source stream failed:', err.message);
        });
        const cleanup = () => {
          upstream.data.destroy();
          upstream.dispose();
          try { ffmpeg.kill('SIGKILL'); } catch (_) {}
        };
        res.once('close', () => {
          if (!res.writableEnded) cleanup();
        });
        ffmpeg.once('close', () => upstream.dispose());
        upstream.data.pipe(ffmpeg.stdin);
        return ffmpeg.stdout.pipe(res);
      }

      if (upstream.headers['content-length']) {
        res.setHeader('Content-Length', upstream.headers['content-length']);
      }
      if (upstream.headers['content-type']) {
        res.setHeader('Content-Type', upstream.headers['content-type']);
      }
      const cleanup = () => upstream.dispose();
      upstream.data.once('close', cleanup);
      upstream.data.once('error', cleanup);
      res.once('close', () => {
        if (!res.writableEnded) upstream.data.destroy();
        cleanup();
      });
      return upstream.data.pipe(res);
    }

    res.status(400).send('No valid stream source to download');
  } catch (err) {
    console.error('Download stream proxy error:', err.message);
    if (!res.headersSent) {
      res.status(500).send('Failed to stream file download: ' + err.message);
    }
  }
});

// 10. Sample Direct HLS / MP4 Cartoon & Anime Streams for Testing Instant Play & Download
app.get('/api/sample-streams', (req, res) => {
  res.json({
    success: true,
    data: [
      {
        id: 'big-buck-bunny',
        title: 'Big Buck Bunny - 3D Animation Comedy',
        format: 'SPECIAL',
        genres: ['Animation', 'Comedy', 'Family'],
        duration: '10 min',
        description: 'A large and lovable rabbit deals with bullying forest creatures in this hilarious, high-resolution open-source 3D animated classic.',
        coverImage: { large: 'https://peach.blender.org/wp-content/uploads/bbb-splash.png' },
        bannerImage: 'https://peach.blender.org/wp-content/uploads/bbb-splash.png',
        streamType: 'direct',
        videoUrl: 'https://raw.githubusercontent.com/bower-media-samples/big-buck-bunny-480p-30s/master/video.mp4',
        downloadUrl: 'https://raw.githubusercontent.com/bower-media-samples/big-buck-bunny-480p-30s/master/video.mp4'
      },
      {
        id: 'sintel',
        title: 'Sintel - Fantasy Animated Film (HD)',
        format: 'MOVIE',
        genres: ['Animation', 'Fantasy', 'Action'],
        duration: '15 min',
        description: 'A lonely young woman, Sintel, helps and befriends a hurt baby dragon she names Scales. But when an adult dragon attacks, Scales is taken away, leading Sintel on an epic quest across a treacherous fantasy land.',
        coverImage: { large: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=600&auto=format&fit=crop&q=80' },
        bannerImage: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=1200&auto=format&fit=crop&q=80',
        streamType: 'direct',
        videoUrl: 'https://media.w3.org/2010/05/sintel/trailer.mp4',
        downloadUrl: 'https://media.w3.org/2010/05/sintel/trailer.mp4'
      },
      {
        id: 'oceans',
        title: 'Oceans - Wild Life Animation Short',
        format: 'MOVIE',
        genres: ['Animation', 'Documentary', 'Short'],
        duration: '5 min',
        description: 'Breathtaking aquatic underwater journey with crystal clear visuals and nature cinematography.',
        coverImage: { large: 'https://vjs.zencdn.net/v/oceans.png' },
        bannerImage: 'https://vjs.zencdn.net/v/oceans.png',
        streamType: 'direct',
        videoUrl: 'https://vjs.zencdn.net/v/oceans.mp4',
        downloadUrl: 'https://vjs.zencdn.net/v/oceans.mp4'
      },
      {
        id: 'mux-stream',
        title: 'HLS Live Anime Test Stream (Adaptive 1080p)',
        format: 'TV',
        genres: ['Animation', 'HLS Stream'],
        duration: 'Stream',
        description: 'High-speed adaptive multi-bitrate HLS (.m3u8) video stream for testing player buffering, adaptive resolution switching, and network performance.',
        coverImage: { large: 'https://images.unsplash.com/photo-1578632767115-351597cf2477?w=600&auto=format&fit=crop&q=80' },
        streamType: 'hls',
        videoUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
        downloadUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'
      }
    ]
  });
});

// 12. App Version and In-App Update API
app.get('/api/app/version', (req, res) => {
  res.json({
    success: true,
    versionCode: 6,
    versionName: '1.0.5',
    mobileApkUrl: '/releases/AniStream-Mobile-v1.0.5-release.apk',
    tvApkUrl: '/releases/AniStream-TV-v1.0.5-release.apk',
    mobileLatestUrl: '/releases/AniStream-Mobile-latest.apk',
    tvLatestUrl: '/releases/AniStream-TV-latest.apk',
    releaseNotes: '• Fix Subtitles & Audio in Online Streaming: Proxied WebVTT subtitles with high-visibility captions and hardware media audio focus\n• Unified Video Downloader: Subtitles and synchronized AAC stereo sound included directly inside the video (no separate subtitle download)\n• Integrated Offline Player: Tapping downloaded videos plays instantly in AniStream native ExoPlayer with subtitles\n• TV App Native ExoPlayer: High-speed native player enabled for Android TV with full remote D-pad controls',
    minSupportedVersion: 1
  });
});

// Fallback all other routes to index.html for SPA
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start Server
refreshOfficialPlaylistIndex().catch(error => {
  console.warn('Initial official playlist discovery failed:', error.message);
});
const officialPlaylistRefreshTimer = setInterval(() => {
  refreshOfficialPlaylistIndex().catch(error => {
    console.warn('Scheduled official playlist discovery failed:', error.message);
  });
}, OFFICIAL_PLAYLIST_REFRESH_INTERVAL_MS);
officialPlaylistRefreshTimer.unref();

app.listen(PORT, '0.0.0.0', () => {
  console.log(`AnimeStreamHub Server running on http://localhost:${PORT}`);
});

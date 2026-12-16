'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  OFFICIAL_PLAYLIST_CHANNELS,
  extractPlaylistCandidates,
  extractPlaylistVideos,
  extractEpisodeNumber,
  matchesAnimeTitle,
  createOfficialPlaylistDiscovery
} = require('../lib/official-playlist-discovery');
const { buildOfficialEpisodeSources } = require('../lib/official-episode-sources');

function ytInitialData(data) {
  return `<script>var ytInitialData = ${JSON.stringify(data)};</script>`;
}

function playlistLockup(id, title, contentType = 'LOCKUP_CONTENT_TYPE_PLAYLIST') {
  return {
    lockupViewModel: {
      contentType,
      contentId: id,
      metadata: {
        lockupMetadataViewModel: {
          title: { content: title }
        }
      }
    }
  };
}

function videoLockup(id, title, uploader, duration) {
  return {
    lockupViewModel: {
      contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
      contentId: id,
      contentImage: {
        thumbnailViewModel: {
          overlays: [{
            thumbnailBottomOverlayViewModel: {
              badges: [{ thumbnailBadgeViewModel: { text: duration } }]
            }
          }]
        }
      },
      metadata: {
        lockupMetadataViewModel: {
          title: { content: title },
          metadata: {
            contentMetadataViewModel: {
              metadataRows: [{
                metadataParts: [{ text: { content: uploader } }]
              }]
            }
          }
        }
      }
    }
  };
}

test('discovers playlists from only the configured official channel pages', () => {
  const channel = OFFICIAL_PLAYLIST_CHANNELS[0];
  const html = ytInitialData({
    contents: [
      playlistLockup('PLofficial12345', '[2026 Oct] Example Series [English Sub]'),
      playlistLockup('PLpromo12345', 'Example Series Main Trailer'),
      playlistLockup('PLshow12345', 'Another Example Series', 'LOCKUP_CONTENT_TYPE_SHOW'),
      playlistLockup('PLmember12345', 'Example Series ULTRA Members Only'),
      playlistLockup('short', 'A playlist with an invalid id')
    ]
  });

  assert.deepEqual(extractPlaylistCandidates(html, channel), [
    {
      title: '[2026 Oct] Example Series [English Sub]',
      playlistId: 'PLofficial12345',
      channel: 'Muse Asia',
      channelUrl: 'https://www.youtube.com/@MuseAsia/playlists'
    },
    {
      title: 'Another Example Series',
      playlistId: 'PLshow12345',
      channel: 'Muse Asia',
      channelUrl: 'https://www.youtube.com/@MuseAsia/playlists'
    }
  ]);
  assert.deepEqual(
    OFFICIAL_PLAYLIST_CHANNELS.map(({ name, url }) => ({ name, url })),
    [
      { name: 'Muse Asia', url: 'https://www.youtube.com/@MuseAsia/playlists' },
      { name: 'Ani-One Asia', url: 'https://www.youtube.com/@AniOneAsia/playlists' },
      { name: 'Muse India', url: 'https://www.youtube.com/@MuseIndiaChannel/playlists' },
      { name: 'Ani-One India', url: 'https://www.youtube.com/@AniOneIN/playlists' },
      { name: "It's Anime powered by REMOW", url: 'https://www.youtube.com/@ItsAnimeJP/playlists' }
    ]
  );
});

test('extracts full episode numbers, durations, and uploader from playlist entries', () => {
  const html = ytInitialData({
    contents: [
      videoLockup('promo', 'Example Series Trailer', 'Muse Asia', '2:10'),
      videoLockup('ep1', 'Example Series EP01 | Full Episode', 'Muse Asia', '23:45'),
      videoLockup('ep2', 'Example Series #2 | Full Episode', 'Muse Asia', '24:01'),
      videoLockup('ep3', 'Example Series Episode 3', 'Unknown Upload', '23:50')
    ]
  });
  const videos = extractPlaylistVideos(html);
  assert.equal(videos.length, 4);
  assert.equal(videos[1].durationSeconds, 1425);
  assert.equal(videos[1].uploader, 'Muse Asia');
});

test('matches exact anime titles and does not cross between seasons', () => {
  const seasonTwo = { title: { english: 'Example Series Season 2' } };
  assert.equal(matchesAnimeTitle(seasonTwo, '[2026 Oct] Example Series Season 2 [English Sub]'), true);
  assert.equal(matchesAnimeTitle(seasonTwo, 'Example Series Season 1'), false);
  assert.equal(matchesAnimeTitle(seasonTwo, 'Example Series'), false);
  const seasonFourWithBaseSynonyms = {
    title: { romaji: 'Yuru Camp△ SEASON４' },
    synonyms: ['Yuru Camp', 'Laid-back Camp']
  };
  assert.equal(matchesAnimeTitle(seasonFourWithBaseSynonyms, 'Laid-back Camp | Yuru Camp'), false);
  assert.equal(matchesAnimeTitle(seasonFourWithBaseSynonyms, 'Yuru Camp Season 4'), true);
  assert.equal(matchesAnimeTitle(
    { title: { english: 'Laid-back Camp' }, synonyms: ['Yuru Camp'] },
    'Laid-back Camp | Yuru Camp | Official'
  ), true);
  assert.equal(
    matchesAnimeTitle({ title: { english: 'My Hero Academia 4th Season' } }, '⟪MY HERO ACADEMIA⟫ | Season 4'),
    true
  );
  assert.equal(
    matchesAnimeTitle({ title: { english: 'My Hero Academia 4th Season' } }, '⟪MY HERO ACADEMIA⟫ | Season 3'),
    false
  );
  assert.equal(
    matchesAnimeTitle({ title: { english: 'Assassination Classroom 2nd Season' } }, '[Hindi Dub] Assassination Classroom'),
    false
  );
  assert.equal(
    matchesAnimeTitle({ title: { english: 'Zom 100: Bucket List of the Dead' } }, '[Hindi Dub] Zom 100: Bucket List of the Dead | Muse IN'),
    true
  );
  assert.equal(
    matchesAnimeTitle({ title: { english: 'Tougen Anki 2nd Season' } }, 'TOUGEN ANKI | 2026 • Season 2 (Nikko Kegon Falls Arc) • 12 Episodes'),
    true
  );
});

test('parses India-channel episode-number formats without treating seasons as episodes', () => {
  assert.equal(extractEpisodeNumber('⟪MY HERO ACADEMIA⟫ Episode-64 (EN Sub / JP Dub)'), 64);
  assert.equal(extractEpisodeNumber('SPY×FAMILY Episode 38 (S3E01) | Muse IN'), 1);
  assert.equal(extractEpisodeNumber('TOUGEN ANKI: Nikko Kegon Falls Arc (S2) EP 11'), 11);
});

test('background discovery adds only numbered long episodes from the official uploader', async () => {
  const [channel] = OFFICIAL_PLAYLIST_CHANNELS;
  const channelHtml = ytInitialData({
    contents: [playlistLockup('PLverified12345', 'Example Series Season 2')]
  });
  const playlistHtml = ytInitialData({
    contents: [
      videoLockup('trailer', 'Example Series Season 2 Trailer', 'Muse Asia', '2:00'),
      videoLockup('ep1', 'Example Series Season 2 EP01 | Full Episode', 'Muse Asia', '23:45'),
      videoLockup('ep2', 'Example Series Season 2 EP02 | Full Episode', 'Muse Asia', '24:01'),
      videoLockup('fake', 'Example Series Season 2 EP03 | Full Episode', 'Unknown Upload', '23:50')
    ]
  });
  let now = 1000;
  const discovery = createOfficialPlaylistDiscovery({
    now: () => now,
    fetchText: async url => {
      if (url === channel.url) return channelHtml;
      if (OFFICIAL_PLAYLIST_CHANNELS.some(configured => configured.url === url)) {
        return ytInitialData({ contents: [] });
      }
      if (url === 'https://www.youtube.com/playlist?list=PLverified12345') return playlistHtml;
      throw new Error(`Unexpected URL: ${url}`);
    }
  });

  const status = await discovery.refreshOfficialPlaylistIndex();
  assert.equal(status.candidateCount, 1);
  const playlists = await discovery.getOfficialPlaylistsForAnime({
    title: { english: 'Example Series Season 2' },
    synonyms: []
  });
  assert.equal(playlists.length, 1);

  const episodeTwo = buildOfficialEpisodeSources({
    anime: { title: { english: 'Example Series Season 2' } },
    episodeNumber: 2,
    officialPlaylists: playlists
  });
  assert.deepEqual(episodeTwo.map(source => source.playlistOptions.index), [2]);

  const episodeThree = buildOfficialEpisodeSources({
    anime: { title: { english: 'Example Series Season 2' } },
    episodeNumber: 3,
    officialPlaylists: playlists
  });
  assert.deepEqual(episodeThree, []);

  now += 1000;
  assert.equal((await discovery.getStatus()).refreshedAt, 1000);
});

test('maps a combined-season playlist only to videos for the selected season', async () => {
  const [channel] = OFFICIAL_PLAYLIST_CHANNELS;
  const channelHtml = ytInitialData({
    contents: [playlistLockup('PLcombined12345', 'Example Series')]
  });
  const playlistHtml = ytInitialData({
    contents: [
      videoLockup('s1e1', 'Example Series Season 1 Episode 01', 'Muse Asia', '23:45'),
      videoLockup('s1e2', 'Example Series Season 1 Episode 02', 'Muse Asia', '23:45'),
      videoLockup('s2e1', 'Example Series Season 2 Episode 01', 'Muse Asia', '23:45'),
      videoLockup('s2e2', 'Example Series Season 2 Episode 02', 'Muse Asia', '23:45')
    ]
  });
  const discovery = createOfficialPlaylistDiscovery({
    fetchText: async url => {
      if (OFFICIAL_PLAYLIST_CHANNELS.some(configured => configured.url === url)) {
        return url === channel.url ? channelHtml : ytInitialData({ contents: [] });
      }
      if (url === 'https://www.youtube.com/playlist?list=PLcombined12345') return playlistHtml;
      throw new Error(`Unexpected URL: ${url}`);
    }
  });

  await discovery.refreshOfficialPlaylistIndex();
  const seasonOne = await discovery.getOfficialPlaylistsForAnime({
    title: { english: 'Example Series' },
    synonyms: []
  });
  assert.deepEqual(seasonOne[0].episodeIndexes, { 1: 0, 2: 1 });

  const seasonTwo = await discovery.getOfficialPlaylistsForAnime({
    title: { english: 'Example Series Season 2' },
    synonyms: []
  });
  assert.deepEqual(seasonTwo[0].episodeIndexes, { 1: 2, 2: 3 });
});

test('rejects duplicate episode numbers within the same season', async () => {
  const [channel] = OFFICIAL_PLAYLIST_CHANNELS;
  const channelHtml = ytInitialData({
    contents: [playlistLockup('PLduplicate12345', 'Example Series')]
  });
  const playlistHtml = ytInitialData({
    contents: [
      videoLockup('ep1a', 'Example Series Season 1 Episode 01', 'Muse Asia', '23:45'),
      videoLockup('ep1b', 'Example Series Season 1 Episode 01 (Hindi Dub)', 'Muse Asia', '23:45'),
      videoLockup('ep2', 'Example Series Season 1 Episode 02', 'Muse Asia', '23:45')
    ]
  });
  const discovery = createOfficialPlaylistDiscovery({
    fetchText: async url => {
      if (OFFICIAL_PLAYLIST_CHANNELS.some(configured => configured.url === url)) {
        return url === channel.url ? channelHtml : ytInitialData({ contents: [] });
      }
      if (url === 'https://www.youtube.com/playlist?list=PLduplicate12345') return playlistHtml;
      throw new Error(`Unexpected URL: ${url}`);
    }
  });

  await discovery.refreshOfficialPlaylistIndex();
  assert.deepEqual(await discovery.getOfficialPlaylistsForAnime({
    title: { english: 'Example Series' },
    synonyms: []
  }), []);
});

test('does not expose global episode numbers outside a season episode count', async () => {
  const [channel] = OFFICIAL_PLAYLIST_CHANNELS;
  const channelHtml = ytInitialData({
    contents: [playlistLockup('PLglobal12345', 'Example Series Season 4')]
  });
  const playlistHtml = ytInitialData({
    contents: [
      videoLockup('ep64', 'Example Series Episode-64', 'Muse Asia', '23:45'),
      videoLockup('ep65', 'Example Series Episode-65', 'Muse Asia', '23:45')
    ]
  });
  const discovery = createOfficialPlaylistDiscovery({
    fetchText: async url => {
      if (OFFICIAL_PLAYLIST_CHANNELS.some(configured => configured.url === url)) {
        return url === channel.url ? channelHtml : ytInitialData({ contents: [] });
      }
      if (url === 'https://www.youtube.com/playlist?list=PLglobal12345') return playlistHtml;
      throw new Error(`Unexpected URL: ${url}`);
    }
  });

  await discovery.refreshOfficialPlaylistIndex();
  assert.deepEqual(await discovery.getOfficialPlaylistsForAnime({
    title: { english: 'Example Series 4th Season' },
    episodes: 25,
    synonyms: []
  }), []);
});

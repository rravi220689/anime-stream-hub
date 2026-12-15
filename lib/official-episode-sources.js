'use strict';

const {
  findOfficialPlaylist,
  buildPlaylistLoadOptions
} = require('./official-youtube');
const { getOfficialWatchLink } = require('./official-watch-link');

function buildOfficialEpisodeSources({ anime, streamEp, episodeNumber, availabilityUrl }) {
  const sources = [];
  const officialPlaylist = findOfficialPlaylist(anime);

  if (officialPlaylist) {
    sources.push({
      name: `Official YouTube: ${officialPlaylist.title}`,
      type: 'official-youtube-playlist',
      playlistId: officialPlaylist.playlistId,
      playlistOptions: buildPlaylistLoadOptions(officialPlaylist.playlistId, episodeNumber),
      officialUrl: `https://www.youtube.com/playlist?list=${officialPlaylist.playlistId}`
    });
    sources.push({
      name: 'Open official YouTube playlist',
      type: 'official-external',
      site: 'YouTube',
      url: `https://www.youtube.com/playlist?list=${officialPlaylist.playlistId}`
    });
  }

  const officialWatchLink = getOfficialWatchLink(streamEp);
  if (officialWatchLink) {
    sources.push({
      name: `Official link (${officialWatchLink.site})`,
      type: 'official-external',
      site: officialWatchLink.site,
      url: officialWatchLink.url
    });
  }

  if (!officialPlaylist && !officialWatchLink) {
    sources.push({
      name: 'Find full episode (JustWatch)',
      type: 'official-external',
      site: 'JustWatch',
      url: availabilityUrl
    });
  }

  // Trailers are intentionally excluded here: episode source buttons must not
  // make a promotional preview look like a full episode.
  return sources;
}

module.exports = { buildOfficialEpisodeSources };

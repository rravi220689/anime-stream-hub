'use strict';

const {
  findOfficialPlaylist,
  buildPlaylistLoadOptions
} = require('./official-youtube');

function buildOfficialEpisodeSources({ anime, episodeNumber, officialPlaylists }) {
  const playlists = Array.isArray(officialPlaylists)
    ? officialPlaylists
    : [findOfficialPlaylist(anime)].filter(Boolean);

  return playlists.flatMap(playlist => {
    let playlistOptions;
    if (playlist.episodeIndexes) {
      const index = playlist.episodeIndexes[episodeNumber];
      if (!Number.isInteger(index) || index < 0) return [];
      playlistOptions = {
        listType: 'playlist',
        list: playlist.playlistId,
        index
      };
    } else {
      playlistOptions = buildPlaylistLoadOptions(playlist.playlistId, episodeNumber);
    }

    const channelSuffix = playlist.channel && playlist.channel !== 'TMS Official YouTube'
      ? ` (${playlist.channel})`
      : '';
    return [{
      name: `Official YouTube: ${playlist.title}${channelSuffix}`,
      type: 'official-youtube-playlist',
      playlistId: playlist.playlistId,
      playlistOptions
    }];
  });
}

module.exports = { buildOfficialEpisodeSources };

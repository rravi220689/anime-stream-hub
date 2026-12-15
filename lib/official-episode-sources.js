'use strict';

const {
  findOfficialPlaylist,
  buildPlaylistLoadOptions
} = require('./official-youtube');

function buildOfficialEpisodeSources({ anime, episodeNumber }) {
  const officialPlaylist = findOfficialPlaylist(anime);

  if (!officialPlaylist) return [];

  return [{
    name: `Official YouTube: ${officialPlaylist.title}`,
    type: 'official-youtube-playlist',
    playlistId: officialPlaylist.playlistId,
    playlistOptions: buildPlaylistLoadOptions(officialPlaylist.playlistId, episodeNumber)
  }];
}

module.exports = { buildOfficialEpisodeSources };

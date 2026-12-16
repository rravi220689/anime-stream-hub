'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const appSource = fs.readFileSync(require.resolve('../public/js/app.js'), 'utf8')
  .replace(/\n\/\/ Instantiate application on DOM ready[\s\S]*$/, '\nglobalThis.AnimeStreamApp = AnimeStreamApp;');
const appContext = { URL, console: { error() {}, warn() {} } };
vm.runInNewContext(appSource, appContext);

function createPlayerApp(server) {
  const app = Object.create(appContext.AnimeStreamApp.prototype);
  let externalVisible = false;
  app.currentEpisode = 1;
  app.currentServerIndex = 0;
  app.streamRequestId = 7;
  app.currentItem = {
    episodesList: [{ servers: [server] }]
  };
  app.failedPlaybackServers = new Set();
  app.officialExternalTitle = { textContent: '' };
  app.officialExternalLink = { textContent: '', href: '' };
  app.officialExternalWatch = {
    classList: {
      remove(className) {
        if (className === 'hidden') externalVisible = true;
      }
    }
  };
  app.showPlayerLoading = () => {};
  app.showToast = () => {};
  app.isExternalFallbackVisible = () => externalVisible;
  return app;
}

test('failed official YouTube embed opens the matching episode playlist link', () => {
  const app = createPlayerApp({
    type: 'official-youtube-playlist',
    playlistId: 'PLBtNPN3i_Uug',
    playlistOptions: { list: 'PLBtNPN3i_Uug', index: 2 }
  });

  app.handleStreamFailure(new Error('Official YouTube player error (150)'), 7);

  assert.equal(app.isExternalFallbackVisible(), true);
  assert.equal(app.officialExternalTitle.textContent, 'Watch on YouTube');
  assert.equal(app.officialExternalLink.textContent, 'Open YouTube episode');
  const url = new URL(app.officialExternalLink.href);
  assert.equal(url.origin, 'https://www.youtube.com');
  assert.equal(url.pathname, '/playlist');
  assert.equal(url.searchParams.get('list'), 'PLBtNPN3i_Uug');
  assert.equal(url.searchParams.get('index'), '3');
});

test('rejects malformed official playlist identifiers or indexes', () => {
  const app = createPlayerApp({
    type: 'official-youtube-playlist',
    playlistId: 'not a playlist',
    playlistOptions: { list: 'not a playlist', index: -1 }
  });

  assert.equal(app.showOfficialPlaylistFallback(app.currentItem.episodesList[0].servers[0]), false);
  assert.equal(app.isExternalFallbackVisible(), false);
});

test('ignores playback failures from a superseded episode request', () => {
  const app = createPlayerApp({
    type: 'official-youtube-playlist',
    playlistId: 'PLBtNPN3i_Uug',
    playlistOptions: { list: 'PLBtNPN3i_Uug', index: 0 }
  });

  app.handleStreamFailure(new Error('stale player error'), 6);

  assert.equal(app.isExternalFallbackVisible(), false);
  assert.equal(app.failedPlaybackServers.size, 0);
});

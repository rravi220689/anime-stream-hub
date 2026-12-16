/**
 * AnimeStreamHub - Interactive Single Page Application Controller
 * Handles mobile & desktop responsive views, multi-server anime/cartoon streaming,
 * YouTube video integration, custom URL playing, and download management.
 */

class AnimeStreamApp {
  constructor() {
    this.currentTab = 'home';
    this.currentCategory = 'latest';
    this.searchScope = 'all';
    this.currentItem = null;
    this.currentEpisode = 1;
    this.currentServerIndex = 0;
    this.activeStreamType = 'embed'; // 'embed', 'native', 'youtube'
    this.searchTimeout = null;
    this.loadTimeout = null;
    this.hls = null;
    this.streamRequestId = 0;
    this.streamResolveController = null;
    this.failedPlaybackServers = new Set();
    this.isCinemaMode = false;
    this.youtubeApiPromise = null;
    this.youtubePlaylistPromise = null;
    this.youtubePlaylistPlayer = null;
    this.youtubePlaylistRequestId = null;

    // Pagination State
    this.currentPage = 1;
    this.totalPages = 1;
    this.hasNextPage = false;
    this.totalItems = 0;
    this.currentSearchQuery = '';

    // Directory State
    this.directoryView = 'grid'; // 'grid' or 'list'
    this.dirFilter = {
      sort: 'popularity',
      status: '',
      format: '',
      genre: '',
      search: ''
    };
    this.dirSearchTimeout = null;
    this.dirItems = [];

    // Load persistent state from localStorage
    this.watchlist = this.loadStorage('animestream_watchlist', []);
    this.history = this.loadStorage('animestream_history', {});

    // Elements cache
    this.initElements();
    this.bindEvents();
    this.updateWatchlistCounter();

    // Initial Load - Show Latest Releases on First Page!
    this.loadFeaturedHero();
    this.switchCategory('latest');
  }

  // Safe localStorage helper
  loadStorage(key, fallback) {
    try {
      const data = localStorage.getItem(key);
      return data ? JSON.parse(data) : fallback;
    } catch (e) {
      console.warn('Storage read error:', e);
      return fallback;
    }
  }

  saveStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      console.warn('Storage write error:', e);
    }
  }

  initElements() {
    this.mediaGrid = document.getElementById('mediaGrid');
    this.sectionTitle = document.getElementById('sectionTitle');
    this.sectionCount = document.getElementById('sectionCount');
    this.heroSlider = document.getElementById('heroSlider');
    this.playerSection = document.getElementById('playerSection');
    this.videoContainer = document.getElementById('videoContainer');
    this.embedIframe = document.getElementById('embedIframe');
    this.officialPlaylistPlayer = document.getElementById('officialPlaylistPlayer');
    this.officialExternalWatch = document.getElementById('officialExternalWatch');
    this.officialExternalTitle = document.getElementById('officialExternalTitle');
    this.officialExternalLink = document.getElementById('officialExternalLink');
    this.nativeVideo = document.getElementById('nativeVideo');
    this.playerLoading = document.getElementById('playerLoading');
    this.playerTitle = document.getElementById('playerTitle');
    this.playerSubtitle = document.getElementById('playerSubtitle');
    this.serverList = document.getElementById('serverList');
    this.externalMirrorsRow = document.getElementById('externalMirrorsRow');
    this.externalMirrorsList = document.getElementById('externalMirrorsList');
    this.episodeSection = document.getElementById('episodeSection');
    this.episodeGrid = document.getElementById('episodeGrid');
    this.totalEpCount = document.getElementById('totalEpCount');
    this.prevEpBtn = document.getElementById('prevEpBtn');
    this.nextEpBtn = document.getElementById('nextEpBtn');
    this.playerBookmarkBtn = document.getElementById('playerBookmarkBtn');
    this.searchDrawer = document.getElementById('searchDrawer');
    this.globalSearchInput = document.getElementById('globalSearchInput');
    this.clearSearchBtn = document.getElementById('clearSearchBtn');
    this.emptyState = document.getElementById('emptyState');
    this.youtubeHubSection = document.getElementById('youtubeHubSection');
    this.youtubeGrid = document.getElementById('youtubeGrid');
    this.miniPlayer = document.getElementById('miniPlayer');
    this.miniTitle = document.getElementById('miniTitle');
    this.miniSub = document.getElementById('miniSub');
    this.cinemaOverlay = document.getElementById('cinemaOverlay');
    this.pasteModal = document.getElementById('pasteModal');
    this.downloadModal = document.getElementById('downloadModal');
    this.toast = document.getElementById('toast');
    this.toastMsg = document.getElementById('toastMsg');

    // Pagination Elements
    this.paginationBar = document.getElementById('paginationBar');
    this.currentPageNum = document.getElementById('currentPageNum');
    this.totalPagesNum = document.getElementById('totalPagesNum');
    this.prevPageBtn = document.getElementById('prevPageBtn');
    this.nextPageBtn = document.getElementById('nextPageBtn');
    this.pageNumberButtons = document.getElementById('pageNumberButtons');
    this.jumpPageInput = document.getElementById('jumpPageInput');

    // Directory Elements
    this.directorySection = document.getElementById('directorySection');
    this.directoryContent = document.getElementById('directoryContent');
    this.dirSearchInput = document.getElementById('dirSearchInput');
    this.dirSort = document.getElementById('dirSort');
    this.dirStatus = document.getElementById('dirStatus');
    this.dirFormat = document.getElementById('dirFormat');
    this.dirGenre = document.getElementById('dirGenre');
    this.viewModeGrid = document.getElementById('viewModeGrid');
    this.viewModeList = document.getElementById('viewModeList');
  }

  bindEvents() {
    // Window scroll to handle sticky mini-player on mobile
    window.addEventListener('scroll', () => {
      if (!this.currentItem || this.playerSection.classList.contains('hidden')) {
        this.miniPlayer.classList.add('hidden');
        return;
      }
      const rect = this.videoContainer.getBoundingClientRect();
      // If player scrolled off top of screen, show mini-player
      if (rect.bottom < 60) {
        this.miniPlayer.classList.remove('hidden');
      } else {
        this.miniPlayer.classList.add('hidden');
      }
    }, { passive: true });

    // Handle ESC key to exit modals or cinema mode
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (this.isCinemaMode) this.toggleCinemaMode();
        this.closePasteModal();
        this.closeDownloadModal();
      }
    });
  }

  // Re-run Lucide icons
  renderIcons() {
    if (window.lucide) {
      window.lucide.createIcons();
    }
  }

  // Toast Notification
  showToast(message, icon = 'check-circle') {
    this.toastMsg.textContent = message;
    this.toast.classList.remove('hidden');
    const toastIconEl = document.getElementById('toastIcon');
    if (toastIconEl) toastIconEl.setAttribute('data-lucide', icon);
    this.renderIcons();

    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toast.classList.add('hidden');
    }, 3200);
  }

  // -------------------------------------------------------------
  // Navigation & Category Handling
  // -------------------------------------------------------------
  navigate(tab) {
    this.currentTab = tab;

    // Update active nav buttons on desktop & mobile
    document.querySelectorAll('.nav-btn, .mobile-nav-item').forEach(el => {
      el.classList.toggle('active', el.getAttribute('data-tab') === tab);
    });

    if (tab === 'youtube') {
      this.directorySection.classList.add('hidden');
      this.paginationBar.classList.add('hidden');
      document.querySelector('.category-bar').classList.add('hidden');
      document.querySelector('.section-heading-row').classList.add('hidden');
      this.showYouTubeHub();
      return;
    }

    if (tab === 'directory') {
      this.youtubeHubSection.classList.add('hidden');
      this.mediaGrid.classList.add('hidden');
      document.querySelector('.category-bar').classList.add('hidden');
      document.querySelector('.section-heading-row').classList.add('hidden');
      this.showDirectory(1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Default media views
    this.youtubeHubSection.classList.add('hidden');
    this.directorySection.classList.add('hidden');
    document.querySelector('.category-bar').classList.remove('hidden');
    document.querySelector('.section-heading-row').classList.remove('hidden');
    this.mediaGrid.classList.remove('hidden');

    if (tab === 'watchlist') {
      this.showWatchlist();
      return;
    }

    if (tab === 'movies') {
      this.switchCategory('movies', null, 1);
    } else if (tab === 'cartoons') {
      this.switchCategory('cartoons', null, 1);
    } else {
      this.switchCategory('latest', null, 1);
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async switchCategory(category, targetButton = null, page = 1) {
    this.currentCategory = category;
    this.currentPage = page;

    // Update category pill styles
    document.querySelectorAll('.cat-pill').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-category') === category);
    });

    this.emptyState.classList.add('hidden');
    this.mediaGrid.classList.remove('hidden');
    this.youtubeHubSection.classList.add('hidden');
    this.directorySection.classList.add('hidden');

    // Show skeletons
    this.renderSkeletons();

    let endpoint = `/api/anime/latest?page=${page}&limit=24`;
    let title = '⚡ Latest Episode Releases (Aired Today & This Week)';

    if (category === 'latest' || category === 'all') {
      endpoint = `/api/anime/latest?page=${page}&limit=24`;
      title = '⚡ Latest Episode Releases (Aired Today & This Week)';
    } else if (category === 'trending') {
      endpoint = `/api/anime/trending?page=${page}&limit=24`;
      title = 'Trending Anime Series (Japan & Global)';
    } else if (category === 'popular') {
      endpoint = `/api/anime/popular?page=${page}&limit=24`;
      title = 'All-Time Most Popular Series';
    } else if (category === 'movies') {
      endpoint = `/api/anime/movies?page=${page}&limit=24`;
      title = 'Animated Feature Films & Movies';
    } else if (category === 'cartoons') {
      endpoint = `/api/anime/cartoons?page=${page}&limit=24`;
      title = 'Cartoons & Family Animations';
    } else if (category === 'youtube-tom') {
      endpoint = '/api/youtube/cartoons?category=tom-jerry';
      title = 'Tom and Jerry - Full Cartoon Episodes (YouTube)';
    } else if (category === 'youtube-pokemon') {
      endpoint = '/api/youtube/cartoons?category=pokemon';
      title = 'Pokémon Animated Episodes & Specials';
    } else if (category === 'official-free') {
      endpoint = '/api/anime/official-free';
      title = 'Free Official Full-Episode Anime (Plays In-Site)';
    } else if (category === 'sample-streams') {
      endpoint = '/api/sample-streams';
      title = 'Open Source 4K Animations & HLS Streams';
    }

    this.sectionTitle.textContent = title;
    this.sectionCount.textContent = 'Loading...';

    try {
      const res = await fetch(endpoint);
      const json = await res.json();
      if (json.success && json.data && json.data.length > 0) {
        this.renderMediaGrid(json.data);
        this.sectionCount.textContent = `${json.data.length} Available`;

        // Update pagination if available
        if (json.pageInfo) {
          this.updatePagination(json.pageInfo);
        } else {
          this.paginationBar.classList.add('hidden');
        }
      } else {
        this.mediaGrid.innerHTML = '';
        this.emptyState.classList.remove('hidden');
        this.sectionCount.textContent = '0 Available';
        this.paginationBar.classList.add('hidden');
      }
    } catch (err) {
      console.error('Fetch error:', err);
      this.mediaGrid.innerHTML = '';
      this.emptyState.classList.remove('hidden');
      this.sectionCount.textContent = 'Error loading';
      this.paginationBar.classList.add('hidden');
    }
  }

  // Render Skeletons during loading
  renderSkeletons() {
    let skeletons = '';
    for (let i = 0; i < 12; i++) {
      skeletons += '<div class="card-skeleton skeleton"></div>';
    }
    this.mediaGrid.innerHTML = skeletons;
  }

  // -------------------------------------------------------------
  // Featured Hero Banner
  // -------------------------------------------------------------
  async loadFeaturedHero() {
    try {
      // First try fetching latest release for hero
      let res = await fetch('/api/anime/latest?limit=4');
      let json = await res.json();
      if (!json.success || !json.data || json.data.length === 0) {
        res = await fetch('/api/anime/trending?limit=4');
        json = await res.json();
      }
      if (!json.success || !json.data || json.data.length === 0) return;

      const items = json.data;
      const featured = items[0];
      const title = featured.title.english || featured.title.romaji;
      const desc = featured.description ? featured.description.replace(/<[^>]*>?/gm, '') : 'Watch the latest trending animated series and movies online.';
      const banner = featured.bannerImage || featured.coverImage.extraLarge || featured.coverImage.large;
      const targetEp = featured.latestEpisode || 1;

      this.heroSlider.innerHTML = `
        <div class="hero-slide" style="background-image: url('${banner}')">
          <div class="hero-overlay"></div>
          <div class="hero-content">
            <div class="hero-badge-group">
              <span class="hero-tag" style="background: linear-gradient(135deg, #10b981, #06b6d4);">⚡ LATEST RELEASE</span>
              ${featured.latestEpisode ? `<span class="hero-tag" style="background: rgba(99, 102, 241, 0.9);">EPISODE ${featured.latestEpisode}</span>` : ''}
              <span class="hero-tag" style="background: rgba(168, 85, 247, 0.85);">${featured.genres?.[0] || 'Animation'}</span>
              ${featured.averageScore ? `<span class="hero-score"><i data-lucide="star"></i> ${featured.averageScore}%</span>` : ''}
            </div>
            <h1 class="hero-title">${title}</h1>
            <p class="hero-desc">${desc}</p>
            <div class="hero-actions">
              <button class="btn-primary" onclick="app.playAnime(${featured.id}, ${targetEp})">
                <i data-lucide="play"></i> Watch Episode ${targetEp} Now
              </button>
              <button class="btn-secondary" onclick="app.toggleWatchlistFromHero(${featured.id}, '${encodeURIComponent(JSON.stringify(featured))}')">
                <i data-lucide="bookmark-plus"></i> Save to Watchlist
              </button>
            </div>
          </div>
        </div>
      `;
      this.renderIcons();
    } catch (e) {
      console.warn('Hero load failed:', e);
    }
  }

  // -------------------------------------------------------------
  // Media Grid Renderer (Responsive Cards)
  // -------------------------------------------------------------
  renderMediaGrid(items) {
    this.mediaGrid.innerHTML = '';
    if (!items || items.length === 0) {
      this.emptyState.classList.remove('hidden');
      return;
    }
    this.emptyState.classList.add('hidden');

    items.forEach(item => {
      const card = document.createElement('div');
      const isVideo = item.type === 'youtube' || item.streamType === 'direct' || item.streamType === 'hls';
      card.className = `media-card ${isVideo ? 'is-video' : ''}`;

      const title = item.title?.english || item.title?.romaji || item.title || 'Untitled';
      const poster = item.coverImage?.large || item.coverImage?.extraLarge || item.thumbnail || 'https://images.unsplash.com/photo-1578632767115-351597cf2477?w=600';
      const format = item.format || (item.type === 'youtube' ? 'YOUTUBE' : 'HD');
      const score = item.averageScore ? `${item.averageScore}%` : null;
      const subInfo = item.channel || item.genres?.slice(0, 2).join(' • ') || (item.seasonYear ? `${item.seasonYear}` : '');
      const targetEp = item.latestEpisode || 1;

      // Special latest release badge
      const epBadge = item.latestEpisode
        ? `<span class="badge-ep" style="background: linear-gradient(135deg, #10b981, #06b6d4); font-weight: 800;">Ep ${item.latestEpisode} • NEW</span>`
        : (item.episodes ? `<span class="badge-ep">Ep ${item.episodes}</span>` : '');

      card.innerHTML = `
        <div class="card-poster-wrapper">
          <img class="card-poster" src="${poster}" alt="${title}" loading="lazy" onerror="this.src='https://images.unsplash.com/photo-1578632767115-351597cf2477?w=600'">
          
          <div class="card-badges">
            <span class="badge-format">${format}</span>
            ${score ? `<span class="badge-score"><i data-lucide="star"></i> ${score}</span>` : ''}
          </div>

          ${epBadge}
          ${item.duration ? `<span class="badge-duration">${item.duration}</span>` : ''}

          <div class="play-hover-btn">
            <div class="play-circle">
              <i data-lucide="play"></i>
            </div>
          </div>
        </div>

        <div class="card-info">
          <h3 class="card-title" title="${title}">${title}</h3>
          <p class="card-sub">${subInfo}</p>
        </div>
      `;

      card.addEventListener('click', () => {
        if (item.type === 'official-playlist-series') {
          this.playOfficialPlaylistSeries(item);
        } else if (item.type === 'youtube') {
          this.playYouTubeVideo(item);
        } else if (item.streamType === 'direct' || item.streamType === 'hls') {
          this.playDirectVideo(item);
        } else {
          this.playAnime(item.id, targetEp);
        }
      });

      this.mediaGrid.appendChild(card);
    });

    this.renderIcons();
  }

  // -------------------------------------------------------------
  // Video Player System
  // -------------------------------------------------------------

  cancelStreamResolution() {
    const controller = this.streamResolveController;
    this.streamResolveController = null;
    if (controller) controller.abort();
  }

  // 1. Play Anime Series or Movie
  async playAnime(id, episodeNumber = 1) {
    this.cancelStreamResolution();
    const requestId = ++this.streamRequestId;
    this.stopOfficialPlaylistPlayer();
    this.hideOfficialExternalWatch();
    this.showPlayerLoading(true);
    this.playerSection.classList.remove('hidden');
    this.scrollToPlayer();
    this.embedIframe.onload = null;
    this.embedIframe.src = '';
    this.nativeVideo.pause();
    this.nativeVideo.removeAttribute('src');
    this.nativeVideo.load();
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }

    try {
      const res = await fetch(`/api/anime/details/${id}?episode=${encodeURIComponent(episodeNumber)}`);
      const json = await res.json();
      if (requestId !== this.streamRequestId) return;
      if (!json.success || !json.data) throw new Error('Details not available');

      const anime = json.data;
      const totalEpisodes = anime.episodes || anime.episodesList?.length || 1;
      this.currentItem = {
        type: 'anime',
        id: anime.id,
        idMal: anime.idMal,
        title: anime.title.english || anime.title.romaji,
        poster: anime.coverImage.large,
        episodesList: (anime.episodesList || []).map(episode => ({
          ...episode,
          servers: this.filterPlayableServers(episode.servers)
        })),
        totalEpisodes: totalEpisodes,
        genres: anime.genres || [],
        externalMirrors: anime.externalMirrors || null
      };
      this.failedPlaybackServers.clear();

      this.currentEpisode = Math.max(1, Math.min(episodeNumber, totalEpisodes));
      this.currentServerIndex = 0;
      this.renderPlayerMeta();
      this.renderEpisodeGrid();
      this.renderExternalMirrors();
      this.loadStreamForCurrentEpisode();
      this.saveHistory();
    } catch (err) {
      if (requestId !== this.streamRequestId) return;
      console.error('Play anime failed:', err);
      this.showToast('Could not load anime details. Only verified in-site episode sources are offered.', 'alert-triangle');
      this.showPlayerLoading(false);
    }
  }

  // 1b. Play Official Free YouTube Full-Episode Series In-Site
  async playOfficialPlaylistSeries(item) {
    this.cancelStreamResolution();
    const requestId = ++this.streamRequestId;
    this.stopOfficialPlaylistPlayer();
    this.hideOfficialExternalWatch();
    this.showPlayerLoading(true);
    this.playerSection.classList.remove('hidden');
    this.scrollToPlayer();

    let resolvedEpisodes = [];
    try {
      const qs = item.firstVideoId ? `?firstVideoId=${encodeURIComponent(item.firstVideoId)}` : '';
      const res = await fetch(`/api/anime/official-playlist/${encodeURIComponent(item.playlistId)}${qs}`);
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          resolvedEpisodes = json.data;
        }
      }
    } catch (err) {
      console.warn('Could not pre-load playlist episodes:', err);
    }
    if (requestId !== this.streamRequestId) return;

    const resolvedByNumber = new Map();
    for (const ep of resolvedEpisodes) {
      if (!resolvedByNumber.has(ep.number)) resolvedByNumber.set(ep.number, ep);
    }

    const totalEpisodes = Math.max(item.episodes || 0, resolvedEpisodes.length, 1);
    const episodesList = Array.from({ length: totalEpisodes }, (_, idx) => {
      const epNum = idx + 1;
      const resolvedEp = resolvedByNumber.get(epNum) || resolvedEpisodes[idx] || null;
      const servers = [];

      if (resolvedEp) {
        servers.push({
          name: `Official Episode (${item.channel || 'YouTube'})`,
          type: 'youtube',
          url: resolvedEp.embedUrl,
          youtubeId: resolvedEp.videoId,
          watchUrl: resolvedEp.watchUrl
        });
      }

      servers.push(
        {
          name: `Official Playlist: ${item.title}`,
          type: 'official-youtube-playlist',
          playlistId: item.playlistId,
          playlistOptions: {
            listType: 'playlist',
            list: item.playlistId,
            index: idx
          },
          officialUrl: item.officialUrl
        },
        {
          name: 'Open Playlist on YouTube',
          type: 'official-external',
          site: 'YouTube',
          url: item.officialUrl
        }
      );

      return {
        number: epNum,
        title: resolvedEp?.title || `Episode ${epNum}`,
        thumbnail: resolvedEp?.thumbnail || item.thumbnail || '',
        servers
      };
    });

    this.currentItem = {
      type: 'anime',
      id: item.id,
      title: item.title,
      poster: item.thumbnail || resolvedEpisodes[0]?.thumbnail || 'https://images.unsplash.com/photo-1578632767115-351597cf2477?w=600',
      episodesList,
      totalEpisodes,
      genres: ['Free Official'],
      externalMirrors: item.externalMirrors || null
    };
    this.failedPlaybackServers.clear();
    this.currentEpisode = 1;
    this.currentServerIndex = 0;

    this.renderPlayerMeta();
    this.renderEpisodeGrid();
    this.renderExternalMirrors();
    this.loadStreamForCurrentEpisode();
    this.saveHistory();
  }

  // 2. Play Direct MP4 / M3U8 Stream
  playDirectVideo(item) {
    this.cancelStreamResolution();
    const requestId = ++this.streamRequestId;
    this.stopOfficialPlaylistPlayer();
    this.hideOfficialExternalWatch();
    this.currentItem = {
      type: 'direct',
      id: item.id || 'custom-stream',
      title: item.title,
      poster: item.coverImage?.large || item.thumbnail || '',
      videoUrl: item.videoUrl,
      downloadUrl: item.downloadUrl || item.videoUrl,
      streamType: item.streamType || (/\.m3u8(?:$|[?#])/i.test(item.videoUrl || '') ? 'hls' : 'direct')
    };

    this.currentEpisode = 1;
    this.episodeSection.classList.add('hidden');
    if (this.externalMirrorsRow) this.externalMirrorsRow.classList.add('hidden');
    this.playerSection.classList.remove('hidden');
    this.scrollToPlayer();

    this.renderPlayerMeta();
    this.serverList.innerHTML = `
      <button class="server-btn active">Direct High-Speed Stream</button>
    `;

    this.embedIframe.classList.add('hidden');
    this.embedIframe.src = '';
    this.nativeVideo.classList.remove('hidden');

    this.showPlayerLoading(true);

    if (this.currentItem.streamType === 'hls') {
      this.playHlsStream(this.currentItem.videoUrl, null, requestId);
    } else {
      this.playNativeVideo(this.currentItem.videoUrl, requestId);
    }
  }

  // 3. Play YouTube Video directly on site
  playYouTubeVideo(item) {
    this.cancelStreamResolution();
    ++this.streamRequestId;
    this.stopOfficialPlaylistPlayer();
    this.hideOfficialExternalWatch();
    const videoId = item.id;
    this.currentItem = {
      type: 'youtube',
      id: videoId,
      title: item.title,
      poster: item.thumbnail,
      embedUrl: `https://www.youtube.com/embed/${videoId}?autoplay=1&enablejsapi=1`,
      downloadUrl: `https://cobalt.tools/#https://www.youtube.com/watch?v=${videoId}`,
      channel: item.channel
    };

    this.episodeSection.classList.add('hidden');
    if (this.externalMirrorsRow) this.externalMirrorsRow.classList.add('hidden');
    this.playerSection.classList.remove('hidden');
    this.scrollToPlayer();

    this.renderPlayerMeta();

    // YouTube server options
    this.serverList.innerHTML = `
      <button class="server-btn active" onclick="app.switchYouTubeServer('embed')">YouTube Embedded HD</button>
      <button class="server-btn" onclick="app.switchYouTubeServer('nocookie')">Privacy No-Cookie Player</button>
    `;

    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
    this.nativeVideo.classList.add('hidden');
    this.nativeVideo.pause();
    this.nativeVideo.src = '';

    if (this.loadTimeout) clearTimeout(this.loadTimeout);
    this.embedIframe.classList.remove('hidden');
    this.showPlayerLoading(true);
    this.embedIframe.src = this.currentItem.embedUrl;
    this.embedIframe.onload = () => this.showPlayerLoading(false);
    this.loadTimeout = setTimeout(() => this.showPlayerLoading(false), 1500);
  }

  renderExternalMirrors() {
    if (!this.externalMirrorsRow || !this.externalMirrorsList) return;
    const mirrors = this.currentItem?.externalMirrors;
    if (!mirrors || !Object.values(mirrors).some(Boolean)) {
      this.externalMirrorsRow.classList.add('hidden');
      return;
    }

    this.externalMirrorsRow.classList.remove('hidden');
    this.externalMirrorsList.innerHTML = `
      ${mirrors.mxPlayer ? `<a href="${mirrors.mxPlayer}" target="_blank" rel="noopener noreferrer" class="mirror-link-btn"><i data-lucide="play-circle"></i> Amazon MX Player (Free India)</a>` : ''}
      ${mirrors.crunchyroll ? `<a href="${mirrors.crunchyroll}" target="_blank" rel="noopener noreferrer" class="mirror-link-btn"><i data-lucide="tv"></i> Crunchyroll (India)</a>` : ''}
      ${mirrors.jioHotstar ? `<a href="${mirrors.jioHotstar}" target="_blank" rel="noopener noreferrer" class="mirror-link-btn"><i data-lucide="tv"></i> JioHotstar (India)</a>` : ''}
      ${mirrors.museIndia ? `<a href="${mirrors.museIndia}" target="_blank" rel="noopener noreferrer" class="mirror-link-btn"><i data-lucide="youtube"></i> Muse India</a>` : ''}
      ${mirrors.aniOneIndia ? `<a href="${mirrors.aniOneIndia}" target="_blank" rel="noopener noreferrer" class="mirror-link-btn"><i data-lucide="youtube"></i> Ani-One India</a>` : ''}
      ${mirrors.museAsia ? `<a href="${mirrors.museAsia}" target="_blank" rel="noopener noreferrer" class="mirror-link-btn"><i data-lucide="youtube"></i> Muse Asia</a>` : ''}
      ${mirrors.aniOneAsia ? `<a href="${mirrors.aniOneAsia}" target="_blank" rel="noopener noreferrer" class="mirror-link-btn"><i data-lucide="youtube"></i> Ani-One Asia</a>` : ''}
      ${mirrors.tms ? `<a href="${mirrors.tms}" target="_blank" rel="noopener noreferrer" class="mirror-link-btn"><i data-lucide="youtube"></i> TMS Official</a>` : ''}
      ${mirrors.plex ? `<a href="${mirrors.plex}" target="_blank" rel="noopener noreferrer" class="mirror-link-btn"><i data-lucide="play-circle"></i> Plex Free Anime</a>` : ''}
      ${mirrors.retrocrush ? `<a href="${mirrors.retrocrush}" target="_blank" rel="noopener noreferrer" class="mirror-link-btn"><i data-lucide="film"></i> RetroCrush Free</a>` : ''}
      ${mirrors.archiveOrg ? `<a href="${mirrors.archiveOrg}" target="_blank" rel="noopener noreferrer" class="mirror-link-btn"><i data-lucide="archive"></i> Internet Archive</a>` : ''}
      ${mirrors.pluto ? `<a href="${mirrors.pluto}" target="_blank" rel="noopener noreferrer" class="mirror-link-btn"><i data-lucide="tv"></i> Pluto TV Anime</a>` : ''}
      ${mirrors.tencent ? `<a href="${mirrors.tencent}" target="_blank" rel="noopener noreferrer" class="mirror-link-btn">Search Tencent Video</a>` : ''}
      ${mirrors.justwatch ? `<a href="${mirrors.justwatch}" target="_blank" rel="noopener noreferrer" class="mirror-link-btn"><i data-lucide="search"></i> JustWatch India</a>` : ''}
    `;
    this.renderIcons();
  }

  switchYouTubeServer(mode) {
    if (!this.currentItem || this.currentItem.type !== 'youtube') return;
    this.stopOfficialPlaylistPlayer();
    this.showPlayerLoading(true);
    const videoId = this.currentItem.id;
    if (mode === 'nocookie') {
      this.embedIframe.src = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1`;
    } else {
      this.embedIframe.src = `https://www.youtube.com/embed/${videoId}?autoplay=1`;
    }
    if (this.loadTimeout) clearTimeout(this.loadTimeout);
    this.embedIframe.onload = () => this.showPlayerLoading(false);
    this.loadTimeout = setTimeout(() => this.showPlayerLoading(false), 1500);
  }

  loadYouTubeIframeApi() {
    if (window.YT?.Player) return Promise.resolve(window.YT);
    if (this.youtubeApiPromise) return this.youtubeApiPromise;

    this.youtubeApiPromise = new Promise((resolve, reject) => {
      let settled = false;
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('YouTube player API did not load'));
      }, 15000);
      const finish = (error = null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (error) reject(error);
        else resolve(window.YT);
      };

      const previousReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        try {
          if (typeof previousReady === 'function') previousReady();
        } catch (error) {
          console.warn('Existing YouTube API callback failed:', error);
        }
        finish(window.YT?.Player ? null : new Error('YouTube player API is unavailable'));
      };

      let script = document.querySelector('script[data-youtube-iframe-api]');
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        script.dataset.youtubeIframeApi = 'true';
        script.onerror = () => finish(new Error('Could not load the YouTube player API'));
        document.head.appendChild(script);
      }
    }).catch(error => {
      this.youtubeApiPromise = null;
      throw error;
    });

    return this.youtubeApiPromise;
  }

  getOfficialPlaylistElement() {
    const el = document.getElementById('officialPlaylistPlayer');
    if (el) this.officialPlaylistPlayer = el;
    return this.officialPlaylistPlayer;
  }

  ensureOfficialPlaylistPlayer() {
    if (this.youtubePlaylistPromise) return this.youtubePlaylistPromise;
    if (this.youtubePlaylistPlayer) return Promise.resolve(this.youtubePlaylistPlayer);

    this.youtubePlaylistPromise = this.loadYouTubeIframeApi().then(YT => new Promise((resolve, reject) => {
      try {
        const container = this.getOfficialPlaylistElement();
        this.youtubePlaylistPlayer = new YT.Player(container.id, {
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            controls: 1,
            playsinline: 1,
            rel: 0,
            cc_load_policy: 1,
            cc_lang_pref: 'en',
            origin: window.location.origin
          },
          events: {
            onReady: event => {
              this.youtubePlaylistPlayer = event.target;
              const iframe = event.target.getIframe?.() || document.getElementById('officialPlaylistPlayer');
              if (iframe) this.officialPlaylistPlayer = iframe;
              resolve(event.target);
            },
            onStateChange: event => {
              if (this.youtubePlaylistRequestId !== this.streamRequestId) return;
              if (event.data === window.YT.PlayerState.PLAYING) {
                this.hideOfficialExternalWatch();
                this.showPlayerLoading(false);
              }
            },
            onError: event => {
              const requestId = this.youtubePlaylistRequestId;
              if (requestId === null || requestId !== this.streamRequestId) return;
              this.handleStreamFailure(new Error(`Official YouTube player error (${event.data})`), requestId);
            }
          }
        });
      } catch (error) {
        reject(error);
      }
    })).catch(error => {
      this.youtubePlaylistPromise = null;
      this.youtubePlaylistPlayer = null;
      throw error;
    });

    return this.youtubePlaylistPromise;
  }

  stopOfficialPlaylistPlayer() {
    this.youtubePlaylistRequestId = null;
    if (this.youtubePlaylistPlayer) {
      try {
        this.youtubePlaylistPlayer.stopVideo();
        this.youtubePlaylistPlayer.getIframe?.()?.classList.add('hidden');
      } catch (error) {
        console.warn('Could not stop official YouTube playlist:', error);
      }
    }
    this.getOfficialPlaylistElement()?.classList.add('hidden');
  }

  hideOfficialExternalWatch() {
    this.officialExternalWatch?.classList.add('hidden');
    if (this.officialExternalLink) this.officialExternalLink.href = '#';
  }

  showOfficialExternalWatch(server) {
    let url;
    try {
      url = new URL(server.url);
    } catch (_) {
      this.showToast('The official watch link is invalid.', 'alert-circle');
      return false;
    }
    if (url.protocol !== 'https:') {
      this.showToast('The official watch link is not secure.', 'alert-circle');
      return false;
    }

    const provider = String(server.site || 'official provider');
    const isAvailabilityGuide = provider.toLowerCase() === 'justwatch';
    this.officialExternalTitle.textContent = isAvailabilityGuide
      ? 'Find legal full-episode availability'
      : `Watch on ${provider}`;
    this.officialExternalLink.textContent = isAvailabilityGuide
      ? 'Search JustWatch'
      : `Open ${provider} episode`;
    this.officialExternalLink.href = url.href;
    this.officialExternalWatch.classList.remove('hidden');
    return true;
  }

  showOfficialPlaylistFallback(server) {
    const playlistId = server?.playlistId;
    const index = server?.playlistOptions?.index;
    if (!/^[\w-]{10,}$/.test(playlistId || '') ||
        !Number.isInteger(index) ||
        index < 0) {
      return false;
    }

    const url = new URL('https://www.youtube.com/playlist');
    url.searchParams.set('list', playlistId);
    url.searchParams.set('index', String(index + 1));
    return this.showOfficialExternalWatch({
      site: 'YouTube',
      url: url.href
    });
  }

  async loadOfficialPlaylist(server, requestId) {
    this.youtubePlaylistRequestId = requestId;
    this.embedIframe.classList.add('hidden');
    this.embedIframe.src = '';
    this.getOfficialPlaylistElement()?.classList.remove('hidden');
    this.showPlayerLoading(true);

    try {
      const player = await this.ensureOfficialPlaylistPlayer();
      if (requestId !== this.streamRequestId) return;
      this.getOfficialPlaylistElement()?.classList.remove('hidden');
      player.getIframe?.()?.classList.remove('hidden');
      if (!server.playlistOptions ||
          server.playlistOptions.list !== server.playlistId ||
          !Number.isInteger(server.playlistOptions.index) ||
          server.playlistOptions.index < 0) {
        throw new Error('Official playlist episode mapping is invalid');
      }
      player.loadPlaylist(server.playlistOptions);
      if (this.loadTimeout) clearTimeout(this.loadTimeout);
      this.loadTimeout = setTimeout(() => {
        if (requestId === this.streamRequestId) this.showPlayerLoading(false);
      }, 10000);
    } catch (error) {
      if (requestId !== this.streamRequestId) return;
      console.error('Official YouTube playlist could not start:', error);
      this.handleStreamFailure(error, requestId);
    }
  }

  openExternalStream() {
    if (!this.currentItem) {
      this.showToast('Select an item to stream first', 'alert-circle');
      return;
    }
    if (this.currentItem.type === 'anime') {
      this.showToast('Anime playback is limited to official in-site embeds.', 'alert-circle');
      return;
    }
    const servers = this.currentItem.episodesList?.[this.currentEpisode - 1]?.servers || [];
    const currentServer = servers[this.currentServerIndex];
    const fallbackServer = currentServer?.type === 'resolved-hls'
      ? servers.find(server => server.type === 'embed')
      : null;
    const streamUrl = currentServer?.type === 'official-youtube-playlist'
      ? `https://www.youtube.com/playlist?list=${encodeURIComponent(currentServer.playlistId)}`
      : (currentServer?.watchUrl || fallbackServer?.url || currentServer?.url || this.embedIframe.src || this.currentItem.videoUrl);
    if (streamUrl) {
      window.open(streamUrl, '_blank', 'noopener,noreferrer');
      this.showToast('Opened stream in external player', 'external-link');
    }
  }

  filterPlayableServers(rawServers) {
    return (Array.isArray(rawServers) ? rawServers : []).filter(server => {
      if (!server || !server.type) return false;
      if (server.type === 'official-youtube-playlist') {
        return /^[\w-]{10,}$/.test(server.playlistId || '');
      }
      return ['auto-resolve', 'youtube', 'embed', 'direct', 'hls', 'resolved-hls', 'official-external'].includes(server.type);
    });
  }

  // Load stream for current episode of anime
  loadStreamForCurrentEpisode() {
    if (!this.currentItem || !this.currentItem.episodesList) return;

    const requestId = ++this.streamRequestId;
    this.cancelStreamResolution();
    if (this.loadTimeout) clearTimeout(this.loadTimeout);
    this.embedIframe.onload = null;
    this.hideOfficialExternalWatch();
    const epData = this.currentItem.episodesList[this.currentEpisode - 1];
    const servers = this.filterPlayableServers(epData?.servers);
    if (!epData || servers.length === 0) {
      this.stopOfficialPlaylistPlayer();
      this.hideOfficialExternalWatch();
      this.embedIframe.classList.add('hidden');
      this.embedIframe.src = '';
      this.nativeVideo.pause();
      this.nativeVideo.removeAttribute('src');
      this.nativeVideo.load();
      this.serverList.textContent = this.currentItem.type === 'anime'
        ? 'No verified free, legally embeddable full episode is available.'
        : 'No streaming source is available for this episode.';
      this.showPlayerLoading(false);
      this.showToast(this.currentItem.type === 'anime'
        ? 'No verified legal in-site source is available.'
        : 'Episode streaming source is unavailable.', 'alert-circle');
      return;
    }

    if (this.currentServerIndex >= servers.length) {
      this.currentServerIndex = 0;
    }
    const selectedServer = servers[this.currentServerIndex] || servers[0];

    // Render Server Selector Buttons
    this.serverList.innerHTML = '';
    servers.forEach((srv, idx) => {
      const btn = document.createElement('button');
      btn.className = `server-btn ${idx === this.currentServerIndex ? 'active' : ''}`;
      btn.textContent = srv.name;
      btn.onclick = () => {
        this.currentServerIndex = idx;
        this.loadStreamForCurrentEpisode();
      };
      this.serverList.appendChild(btn);
    });

    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }

    if (selectedServer.type === 'official-external') {
      this.stopOfficialPlaylistPlayer();
      this.embedIframe.classList.add('hidden');
      this.embedIframe.src = '';
      this.nativeVideo.classList.add('hidden');
      this.nativeVideo.pause();
      this.nativeVideo.removeAttribute('src');
      this.nativeVideo.load();
      if (this.showOfficialExternalWatch(selectedServer)) {
        this.showPlayerLoading(false);
      }
    } else if (selectedServer.type === 'official-youtube-playlist') {
      this.nativeVideo.classList.add('hidden');
      this.nativeVideo.pause();
      this.nativeVideo.removeAttribute('src');
      this.nativeVideo.load();
      this.loadOfficialPlaylist(selectedServer, requestId);
    } else if (selectedServer.type === 'auto-resolve') {
      this.stopOfficialPlaylistPlayer();
      this.loadAutoResolvedEpisode(selectedServer, requestId);
    } else if (selectedServer.type === 'resolved-hls') {
      this.stopOfficialPlaylistPlayer();
      this.loadResolvedAnimeStream(selectedServer.url, requestId);
    } else if (selectedServer.type === 'hls' || selectedServer.type === 'direct') {
      this.stopOfficialPlaylistPlayer();
      this.embedIframe.classList.add('hidden');
      this.embedIframe.src = '';
      this.nativeVideo.classList.remove('hidden');
      this.showPlayerLoading(true);

      if (selectedServer.type === 'hls') {
        this.playHlsStream(selectedServer.url, selectedServer.subtitleUrl || null, requestId);
      } else {
        this.playNativeVideo(selectedServer.url, requestId, selectedServer.subtitleUrl || null);
      }
    } else {
      this.stopOfficialPlaylistPlayer();
      if (this.hls) {
        this.hls.destroy();
        this.hls = null;
      }
      this.nativeVideo.classList.add('hidden');
      this.nativeVideo.pause();
      this.nativeVideo.src = '';

      if (this.loadTimeout) clearTimeout(this.loadTimeout);
      this.embedIframe.classList.remove('hidden');
      this.showPlayerLoading(true);
      this.embedIframe.src = selectedServer.url;
      this.embedIframe.onload = () => {
        this.showPlayerLoading(false);
      };
      this.loadTimeout = setTimeout(() => {
        this.showPlayerLoading(false);
      }, 1500);
    }

    // Update episode navigation button states
    this.prevEpBtn.disabled = this.currentEpisode <= 1;
    this.nextEpBtn.disabled = this.currentEpisode >= this.currentItem.totalEpisodes;

    // Update active episode in grid
    document.querySelectorAll('.ep-pill').forEach(pill => {
      const epNum = parseInt(pill.getAttribute('data-ep'));
      pill.classList.toggle('active', epNum === this.currentEpisode);
      if (epNum === this.currentEpisode) pill.classList.add('watched');
    });
    this.playerSubtitle.textContent = `Streaming Episode ${this.currentEpisode} of ${this.currentItem.totalEpisodes}`;
    this.miniSub.textContent = `Episode ${this.currentEpisode}`;
  }

  async loadAutoResolvedEpisode(server, requestId) {
    this.embedIframe.classList.add('hidden');
    this.embedIframe.src = '';
    this.nativeVideo.classList.add('hidden');
    this.nativeVideo.pause();
    this.showPlayerLoading(true);

    const controller = new AbortController();
    this.streamResolveController = controller;
    const resolveTimeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(server.url, { signal: controller.signal });
      const result = await response.json();
      if (requestId !== this.streamRequestId) return;

      const epData = this.currentItem?.episodesList?.[this.currentEpisode - 1];
      if (!epData) return;

      const discovered = Array.isArray(result.servers) ? result.servers : [];
      const existingNonAuto = (epData.servers || []).filter(s => s.type !== 'auto-resolve');
      const seenUrls = new Set(discovered.map(s => s.url).filter(Boolean));
      const merged = [
        ...discovered,
        ...existingNonAuto.filter(s => !s.url || !seenUrls.has(s.url))
      ];

      if (merged.length === 0) {
        this.showPlayerLoading(false);
        this.showToast('No playable free source found for this episode.', 'alert-triangle');
        return;
      }

      epData.servers = merged;
      epData.subtitleUrl = merged.find(s => s.subtitleUrl)?.subtitleUrl || epData.subtitleUrl || null;
      epData.rawSubtitleUrl = merged.find(s => s.rawSubtitleUrl)?.rawSubtitleUrl || epData.rawSubtitleUrl || null;
      this.currentServerIndex = 0;
      this.loadStreamForCurrentEpisode();
    } catch (error) {
      if (requestId !== this.streamRequestId) return;
      console.warn('Auto-resolve episode sources failed:', error.message);
      this.handleStreamFailure(error, requestId);
    } finally {
      clearTimeout(resolveTimeout);
      if (this.streamResolveController === controller) {
        this.streamResolveController = null;
      }
    }
  }

  async loadResolvedAnimeStream(url, requestId) {
    this.stopOfficialPlaylistPlayer();
    this.embedIframe.classList.add('hidden');
    this.embedIframe.src = '';
    this.nativeVideo.classList.remove('hidden');
    this.nativeVideo.pause();
    this.nativeVideo.removeAttribute('src');
    this.nativeVideo.querySelectorAll('track').forEach(track => track.remove());
    this.nativeVideo.load();
    this.showPlayerLoading(true);

    const controller = new AbortController();
    this.streamResolveController = controller;
    const resolveTimeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(url, { signal: controller.signal });
      const result = await response.json();
      if (!response.ok || !result.success || !result.streamUrl) {
        throw new Error(result.error || result.message || 'Stream resolution failed');
      }
      if (requestId !== this.streamRequestId) return;
      if (result.streamType === 'direct') {
        this.playNativeVideo(result.streamUrl, requestId, result.subtitleUrl || null);
      } else {
        this.playHlsStream(result.streamUrl, result.subtitleUrl, requestId);
      }
    } catch (error) {
      if (requestId !== this.streamRequestId) return;
      if (error.name === 'AbortError') {
        error = new Error('Stream resolution timed out after 20 seconds');
      }
      console.error('Anime stream resolution failed:', error);
      this.handleStreamFailure(error, requestId);
    } finally {
      clearTimeout(resolveTimeout);
      if (this.streamResolveController === controller) {
        this.streamResolveController = null;
      }
    }
  }

  handleStreamFailure(error, requestId) {
    if (requestId !== this.streamRequestId) return;
    const failedKey = `${this.currentEpisode}:${this.currentServerIndex}`;
    this.failedPlaybackServers.add(failedKey);
    const servers = this.currentItem?.episodesList?.[this.currentEpisode - 1]?.servers || [];
    const fallbackIndex = servers.findIndex((server, index) =>
      index !== this.currentServerIndex &&
      ['official-youtube-playlist', 'youtube', 'embed', 'hls', 'direct', 'resolved-hls'].includes(server.type) &&
      !this.failedPlaybackServers.has(`${this.currentEpisode}:${index}`)
    );

    if (fallbackIndex >= 0) {
      this.showToast('Stream failed; trying another in-site source…', 'refresh-cw');
      this.currentServerIndex = fallbackIndex;
      this.loadStreamForCurrentEpisode();
      return;
    }

    this.showPlayerLoading(false);
    console.error('Playback failed:', error);
    const failedServer = servers[this.currentServerIndex];
    if (failedServer?.type === 'official-youtube-playlist') {
      this.showOfficialPlaylistFallback(failedServer);
    }
    const timedOut = /timeout|timed out/i.test(String(error?.message || ''));
    this.showToast(
      timedOut
        ? 'The official upload timed out. No other verified in-site source is available.'
        : 'This official upload cannot be played here. No other verified in-site source is available.',
      'alert-triangle'
    );
  }

  playHlsStream(streamUrl, subtitleUrl, requestId, allowDirectFallback = true) {
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
    this.nativeVideo.pause();
    this.nativeVideo.onloadeddata = null;
    this.nativeVideo.onloadedmetadata = null;
    this.nativeVideo.onerror = null;
    this.nativeVideo.removeAttribute('src');
    this.nativeVideo.querySelectorAll('track').forEach(track => track.remove());
    this.nativeVideo.load();

    const enableTextTracks = () => {
      try {
        const tracks = this.nativeVideo.textTracks;
        if (tracks) {
          for (let i = 0; i < tracks.length; i += 1) {
            tracks[i].mode = 'showing';
          }
        }
      } catch (_) {}
    };
    if (subtitleUrl) {
      const track = document.createElement('track');
      track.kind = 'subtitles';
      track.label = 'English';
      track.srclang = 'en';
      track.src = subtitleUrl;
      track.default = true;
      this.nativeVideo.appendChild(track);
      try {
        if (track.track) track.track.mode = 'showing';
      } catch (_) {}
      enableTextTracks();
    }

    const onReady = () => {
      if (requestId !== this.streamRequestId) return;
      this.showPlayerLoading(false);
      this.nativeVideo.play().catch(() => {
        this.showToast('Stream is ready. Press Play to start.', 'play');
      });
    };
    const onError = error => {
      this.handleStreamFailure(error, requestId);
    };

    const originalUrl = new URL(streamUrl, window.location.origin).href;
    const playbackUrl = allowDirectFallback ? this.getHlsProxyUrl(originalUrl) : originalUrl;
    const alreadyProxied = new URL(originalUrl).origin === window.location.origin &&
      new URL(originalUrl).pathname.startsWith('/api/proxy/hls/');
    const retryWithoutProxy = () => {
      if (!allowDirectFallback || alreadyProxied || playbackUrl === originalUrl) return false;
      this.showToast('Proxy could not reach the host; trying the source directly…', 'refresh-cw');
      this.playHlsStream(originalUrl, subtitleUrl, requestId, false);
      return true;
    };
    if (window.Hls?.isSupported()) {
      const hls = new window.Hls({
        enableWorker: true,
        startFragPrefetch: true,
        capLevelToPlayerSize: true,
        maxBufferLength: 20,
        manifestLoadingTimeOut: 10000,
        manifestLoadingMaxRetry: 2,
        manifestLoadingRetryDelay: 750,
        levelLoadingTimeOut: 12000,
        fragLoadingTimeOut: 20000,
        fragLoadingMaxRetry: 2,
        fragLoadingRetryDelay: 750,
        xhrSetup: xhr => { xhr.withCredentials = false; }
      });
      this.hls = hls;
      hls.on(window.Hls.Events.MANIFEST_PARSED, onReady);
      hls.on(window.Hls.Events.ERROR, (event, data) => {
        if (data.fatal) {
          hls.destroy();
          if (this.hls === hls) this.hls = null;
          if (retryWithoutProxy()) return;
          onError(data);
        }
      });
      hls.loadSource(playbackUrl);
      hls.attachMedia(this.nativeVideo);
    } else if (this.nativeVideo.canPlayType('application/vnd.apple.mpegurl') ||
               this.nativeVideo.canPlayType('application/x-mpegURL')) {
      this.nativeVideo.src = playbackUrl;
      this.nativeVideo.onloadedmetadata = onReady;
      this.nativeVideo.onerror = () => {
        if (!retryWithoutProxy()) onError(this.nativeVideo.error || new Error('Native HLS playback failed'));
      };
    } else {
      onError(new Error('HLS playback is not supported by this browser'));
    }

  }

  getHlsProxyUrl(streamUrl) {
    const parsed = new URL(streamUrl, window.location.origin);
    if (parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/proxy/hls/')) {
      return parsed.href;
    }
    const proxyUrl = new URL('/api/proxy/hls/master.m3u8', window.location.origin);
    proxyUrl.searchParams.set('url', parsed.href);
    return proxyUrl.href;
  }

  playNativeVideo(videoUrl, requestId, subtitleUrl = null) {
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
    if (this.loadTimeout) clearTimeout(this.loadTimeout);
    this.nativeVideo.pause();
    this.nativeVideo.oncanplay = null;
    this.nativeVideo.onloadeddata = null;
    this.nativeVideo.onloadedmetadata = null;
    this.nativeVideo.onerror = null;
    this.nativeVideo.removeAttribute('src');
    this.nativeVideo.querySelectorAll('track').forEach(track => track.remove());
    this.nativeVideo.load();
    const enableTextTracks = () => {
      try {
        const tracks = this.nativeVideo.textTracks;
        if (tracks) {
          for (let i = 0; i < tracks.length; i += 1) {
            tracks[i].mode = 'showing';
          }
        }
      } catch (_) {}
    };
    if (subtitleUrl) {
      const track = document.createElement('track');
      track.kind = 'subtitles';
      track.label = 'English';
      track.srclang = 'en';
      track.src = subtitleUrl;
      track.default = true;
      this.nativeVideo.appendChild(track);
      try {
        if (track.track) track.track.mode = 'showing';
      } catch (_) {}
      enableTextTracks();
    }
    const originalUrl = new URL(videoUrl, window.location.origin).href;
    const parsedOriginal = new URL(originalUrl);
    const alreadyProxied = parsedOriginal.origin === window.location.origin &&
      parsedOriginal.pathname.startsWith('/api/proxy/hls/');
    const proxyUrl = alreadyProxied ? originalUrl : this.getMediaProxyUrl(originalUrl);
    let triedProxyFallback = alreadyProxied || proxyUrl === originalUrl;
    const fallbackToProxy = () => {
      if (requestId !== this.streamRequestId || triedProxyFallback) return false;
      triedProxyFallback = true;
      this.showToast('Direct stream blocked or slow; trying media proxy…', 'refresh-cw');
      this.nativeVideo.src = proxyUrl;
      this.nativeVideo.load();
      return true;
    };
    this.nativeVideo.onloadedmetadata = () => {
      if (requestId !== this.streamRequestId) return;
      enableTextTracks();
    };
    this.nativeVideo.oncanplay = () => {
      if (requestId !== this.streamRequestId) return;
      if (this.loadTimeout) clearTimeout(this.loadTimeout);
      enableTextTracks();
      this.showPlayerLoading(false);
      this.nativeVideo.play().catch(() => {
        this.showToast('Video is ready. Press Play to start.', 'play');
      });
    };
    this.nativeVideo.onerror = () => {
      if (requestId !== this.streamRequestId) return;
      if (this.loadTimeout) clearTimeout(this.loadTimeout);
      if (fallbackToProxy()) return;
      this.handleStreamFailure(this.nativeVideo.error || new Error('Video could not be decoded'), requestId);
    };
    // Stream direct MP4/WebM straight from the host first so playback does not
    // bottleneck through the app server, falling back to the proxy if needed.
    this.loadTimeout = setTimeout(() => {
      if (requestId !== this.streamRequestId) return;
      if (this.nativeVideo.readyState < 2) fallbackToProxy();
    }, 10000);
    this.nativeVideo.src = originalUrl;
    this.nativeVideo.load();
  }

  getMediaProxyUrl(mediaUrl) {
    const parsed = new URL(mediaUrl, window.location.origin);
    if (parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/proxy/hls/')) {
      return parsed.href;
    }
    const proxyUrl = new URL('/api/proxy/hls/resource', window.location.origin);
    proxyUrl.searchParams.set('url', parsed.href);
    return proxyUrl.href;
  }

  // Render Episode Grid for Anime
  renderEpisodeGrid() {
    if (!this.currentItem || this.currentItem.type !== 'anime') {
      this.episodeSection.classList.add('hidden');
      return;
    }

    const episodes = this.currentItem.episodesList;
    if (!episodes || episodes.length <= 1) {
      this.episodeSection.classList.add('hidden');
      return;
    }

    this.episodeSection.classList.remove('hidden');
    this.totalEpCount.textContent = episodes.length;
    this.episodeGrid.innerHTML = '';

    // Generate episode pills
    episodes.forEach(ep => {
      const pill = document.createElement('button');
      pill.className = `ep-pill ${ep.number === this.currentEpisode ? 'active' : ''}`;
      pill.setAttribute('data-ep', ep.number);
      pill.textContent = `Ep ${ep.number}`;
      pill.onclick = () => {
        this.currentEpisode = ep.number;
        this.loadStreamForCurrentEpisode();
      };
      this.episodeGrid.appendChild(pill);
    });
  }

  playNextEpisode() {
    if (this.currentItem && this.currentEpisode < this.currentItem.totalEpisodes) {
      this.currentEpisode++;
      this.loadStreamForCurrentEpisode();
      this.saveHistory();
    }
  }

  playPreviousEpisode() {
    if (this.currentItem && this.currentEpisode > 1) {
      this.currentEpisode--;
      this.loadStreamForCurrentEpisode();
      this.saveHistory();
    }
  }

  // Render Metadata in Player bar
  renderPlayerMeta() {
    const title = this.currentItem.title;
    this.playerTitle.textContent = title;
    this.miniTitle.textContent = title;
    this.playerSubtitle.textContent = this.currentItem.type === 'anime' ? `Episode ${this.currentEpisode}` : 'Now Streaming';
    this.miniSub.textContent = this.playerSubtitle.textContent;

    // Check if in watchlist
    const isBookmarked = this.watchlist.some(w => w.id === this.currentItem.id);
    this.updateBookmarkButtonState(isBookmarked);
  }

  showPlayerLoading(show) {
    if (show) {
      this.playerLoading.classList.remove('hidden');
    } else {
      this.playerLoading.classList.add('hidden');
    }
  }

  scrollToPlayer() {
    this.playerSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  closePlayer() {
    ++this.streamRequestId;
    this.cancelStreamResolution();
    this.stopOfficialPlaylistPlayer();
    this.hideOfficialExternalWatch();
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
    this.nativeVideo.pause();
    this.nativeVideo.src = '';
    this.embedIframe.src = '';
    this.playerSection.classList.add('hidden');
    this.miniPlayer.classList.add('hidden');
    if (this.externalMirrorsRow) this.externalMirrorsRow.classList.add('hidden');
    if (this.isCinemaMode) this.toggleCinemaMode();
  }

  toggleCinemaMode() {
    this.isCinemaMode = !this.isCinemaMode;
    this.cinemaOverlay.classList.toggle('hidden', !this.isCinemaMode);
    this.playerSection.style.zIndex = this.isCinemaMode ? '95' : '90';
  }

  // -------------------------------------------------------------
  // Custom URL / Paste Link Streamer Engine
  // -------------------------------------------------------------
  openPasteModal() {
    this.pasteModal.classList.remove('hidden');
    document.getElementById('customUrlInput').focus();
    this.renderIcons();
  }

  closePasteModal() {
    this.pasteModal.classList.add('hidden');
  }

  fillUrl(url, title = '') {
    document.getElementById('customUrlInput').value = url;
  }

  playCustomUrl() {
    const input = document.getElementById('customUrlInput').value.trim();
    if (!input) {
      this.showToast('Please enter a valid video or YouTube URL', 'alert-circle');
      return;
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(input);
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) throw new Error('Unsupported URL protocol');
    } catch (_) {
      this.showToast('Enter a valid HTTP or HTTPS video URL', 'alert-circle');
      return;
    }

    ++this.streamRequestId;
    this.closePasteModal();

    // Check if YouTube
    const ytMatch = input.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|v\/)|youtu\.be\/)([\w-]{11})/i);
    if (ytMatch) {
      const videoId = ytMatch[1];
      this.playYouTubeVideo({
        id: videoId,
        title: 'Custom YouTube Stream',
        thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        channel: 'YouTube Video'
      });
      this.showToast('Playing YouTube Stream', 'play');
      return;
    }

    // Direct MP4 or M3U8
    if (/\.(mp4|webm|m3u8)$/i.test(parsedUrl.pathname)) {
      const isHls = /\.m3u8$/i.test(parsedUrl.pathname);
      this.playDirectVideo({
        id: 'direct-' + Date.now(),
        title: isHls ? 'Direct HLS Anime Stream' : 'Direct MP4 Video Stream',
        videoUrl: input,
        downloadUrl: input,
        streamType: isHls ? 'hls' : 'direct',
        thumbnail: 'https://images.unsplash.com/photo-1578632767115-351597cf2477?w=600'
      });
      this.showToast('Playing Direct Stream', 'play');
      return;
    }

    // Generic web embed for services that permit embedding.
    this.stopOfficialPlaylistPlayer();
    this.hideOfficialExternalWatch();
    this.currentItem = {
      type: 'embed',
      id: 'custom-embed-' + Date.now(),
      title: 'Custom Stream Embed',
      embedUrl: input,
      downloadUrl: input
    };

    this.episodeSection.classList.add('hidden');
    this.playerSection.classList.remove('hidden');
    this.scrollToPlayer();
    this.renderPlayerMeta();

    this.serverList.innerHTML = `<button class="server-btn active">Custom Embed</button>`;
    this.nativeVideo.classList.add('hidden');
    this.nativeVideo.pause();
    this.embedIframe.classList.remove('hidden');
    this.showPlayerLoading(true);
    this.embedIframe.src = input;
    this.embedIframe.onload = () => this.showPlayerLoading(false);

    this.showToast('Playing Custom Stream Link', 'play');
  }

  // -------------------------------------------------------------
  // Video Downloader Engine (Multi-Resolution 1080p, 720p, 480p, 360p, MP3)
  // -------------------------------------------------------------
  async openDownloadModal() {
    if (!this.currentItem) {
      this.showToast('Please play a video first to download', 'alert-circle');
      return;
    }

    const modal = this.downloadModal;
    const dlThumb = document.getElementById('dlThumb');
    const dlTitle = document.getElementById('dlTitle');
    const dlSub = document.getElementById('dlSub');
    const dlFormatTag = document.getElementById('dlFormatTag');
    const dlDurationTag = document.getElementById('dlDurationTag');
    const optionsList = document.getElementById('downloadOptionsList');
    const mirrorsSection = document.getElementById('downloadMirrorsSection');
    const mirrorsList = document.getElementById('downloadMirrorsList');
    const filterBar = document.querySelector('.dl-filter-bar');

    const item = this.currentItem;
    const isAnime = item.type === 'anime';
    const title = item.title;
    const epText = isAnime ? `Episode ${this.currentEpisode} of ${item.totalEpisodes}` : 'Full HD';
    const cleanDuration = item.duration || (isAnime ? '24 min' : '12 min');

    dlTitle.textContent = title;
    dlSub.textContent = `${epText} • Multi-Quality Downloads`;
    dlThumb.style.backgroundImage = `url('${item.poster || "https://images.unsplash.com/photo-1578632767115-351597cf2477?w=600"}')`;
    if (dlFormatTag) dlFormatTag.textContent = item.type === 'youtube' ? 'YOUTUBE HD' : (isAnime ? 'ANIME HD' : 'DIRECT MP4');
    if (dlDurationTag) dlDurationTag.textContent = cleanDuration;

    optionsList.innerHTML = '<div class="spinner" style="margin: 25px auto;"></div>';
    if (mirrorsSection) mirrorsSection.classList.add('hidden');
    if (filterBar) filterBar.classList.remove('hidden');
    modal.classList.remove('hidden');

    // Reset filter chips to 'All'
    this.currentDlFilter = 'all';
    document.querySelectorAll('.dl-chip').forEach(c => c.classList.toggle('active', c.getAttribute('data-filter') === 'all'));

    const selectedEpisode = item.episodesList?.[this.currentEpisode - 1];
    const selectedServer = selectedEpisode?.servers?.[this.currentServerIndex] || selectedEpisode?.servers?.[0];
    if (selectedServer?.type === 'official-external') {
      let officialUrl;
      try {
        officialUrl = new URL(selectedServer.url);
      } catch (_) {
        officialUrl = null;
      }
      if (!officialUrl || officialUrl.protocol !== 'https:') {
        optionsList.textContent = 'The official provider link is unavailable.';
        return;
      }

      dlSub.textContent = `${epText} • Official ${selectedServer.site} page`;
      if (filterBar) filterBar.classList.add('hidden');
      const notice = document.createElement('div');
      notice.className = 'download-unavailable';
      const message = document.createElement('p');
      message.textContent = 'This episode is hosted by an official streaming service. Downloads are not provided by this site.';
      const providerNote = document.createElement('p');
      providerNote.textContent = 'Continue to the provider to watch. Offline viewing depends on its app, plan, and region.';
      const link = document.createElement('a');
      link.href = officialUrl.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'mirror-link-btn';
      link.textContent = `Open official ${selectedServer.site} episode`;
      notice.append(message, providerNote, link);
      optionsList.replaceChildren(notice);
      return;
    }

    try {
      let streamUrl = '';
      let resolvedStreamType = item.streamType || '';
      let rawSubUrl = selectedServer?.rawSubtitleUrl || selectedEpisode?.rawSubtitleUrl || '';
      if (item.type === 'direct') {
        streamUrl = item.videoUrl || '';
      } else if (item.type === 'youtube') {
        streamUrl = `https://www.youtube.com/watch?v=${item.id}`;
      } else if (isAnime) {
        const epData = item.episodesList?.[this.currentEpisode - 1];
        const srv = epData?.servers?.[this.currentServerIndex] || epData?.servers?.[0];
        if (srv?.type === 'direct' || srv?.type === 'hls') {
          streamUrl = srv.url || '';
          resolvedStreamType = srv.type;
        } else if (srv?.type === 'youtube') {
          streamUrl = srv.watchUrl || srv.url || '';
        } else if (srv?.type === 'official-youtube-playlist') {
          const ytSrv = (epData?.servers || []).find(s => s?.type === 'youtube' && s.youtubeId);
          streamUrl = ytSrv ? (ytSrv.watchUrl || ytSrv.url || '') : '';
        } else {
          streamUrl = srv?.url || '';
        }
        if (!rawSubUrl) rawSubUrl = srv?.rawSubtitleUrl || epData?.rawSubtitleUrl || '';
      }

      const params = new URLSearchParams({
        url: streamUrl,
        title: title + (isAnime ? ` Ep ${this.currentEpisode}` : ''),
        seriesTitle: title,
        duration: cleanDuration,
        type: item.type,
        streamType: resolvedStreamType,
        referer: window.location.origin + '/',
        id: item.id || '',
        episode: isAnime ? this.currentEpisode : 1
      });
      if (rawSubUrl) params.set('subUrl', rawSubUrl);

      const res = await fetch(`/api/download/resolve?${params.toString()}`);
      const data = await res.json();

      if (!data.success || !data.formats) {
        throw new Error('Resolution failed');
      }

      this.downloadFormatsCache = data.formats;
      this.updateDownloadFilters(data.formats);
      this.renderDownloadOptions(data.formats);

      // Render Dedicated Mirrors
      if (mirrorsSection && mirrorsList && data.mirrors && data.mirrors.length > 0) {
        mirrorsSection.classList.remove('hidden');
        mirrorsList.innerHTML = data.mirrors.map(m => `
          <a href="${m.url}" target="_blank" rel="noopener" class="dl-mirror-pill" title="${m.note || m.name}">
            <i data-lucide="external-link"></i>
            <span>${m.name}</span>
          </a>
        `).join('');
      }

      this.renderIcons();
    } catch (err) {
      console.warn('Download resolver fallback triggered:', err);
      this.renderFallbackDownloadOptions();
    }
  }

  // Render Multi-Resolution Download Option Cards
  renderDownloadOptions(formats) {
    const optionsList = document.getElementById('downloadOptionsList');
    if (!optionsList) return;

    const filtered = (this.currentDlFilter === 'all')
      ? formats
      : formats.filter(f => f.quality.toLowerCase().includes(this.currentDlFilter) || f.badgeType === this.currentDlFilter || f.format === this.currentDlFilter);

    if (filtered.length === 0) {
      optionsList.innerHTML = `
        <div style="text-align: center; padding: 22px; color: var(--text-muted); font-size: 0.85rem;">
          <i data-lucide="alert-circle" style="width: 24px; height: 24px; margin-bottom: 6px; color: #64748b;"></i>
          <p>No formats match this filter. Select "All" to view all available files.</p>
        </div>
      `;
      this.renderIcons();
      return;
    }

    optionsList.innerHTML = filtered.map(f => {
      const targetUrl = f.directUrl || f.externalUrl || '#';
      const safeFilename = this.cleanFilename(this.currentItem.title) + `_${f.quality}.${f.format}`;
      const isExternalOnly = !f.directUrl && !!f.externalUrl;

      return `
        <div class="dl-resolution-row">
          <div class="dl-row-main">
            <div class="dl-quality-badge badge-${f.badgeType}">${f.badge}</div>
            <div class="dl-row-info">
              <div class="dl-row-title-line">
                <span class="dl-format-title">${f.name}</span>
                <span class="dl-size-pill">${f.size}</span>
                ${f.recommended ? '<span class="dl-recommended-pill">BEST</span>' : ''}
              </div>
              <span class="dl-format-desc">${f.resolution} • ${f.format.toUpperCase()} • ${f.bitrate}</span>
            </div>
          </div>
          <div class="dl-row-actions">
            <button class="dl-btn primary" onclick="app.executeDownload(event, '${encodeURIComponent(targetUrl)}', '${safeFilename}', '${f.quality}', '${f.format}', ${isExternalOnly})">
              <i data-lucide="download"></i>
              <span>Download</span>
            </button>
            <button class="dl-btn icon-only" title="Copy Direct Download Link" onclick="app.copyToClipboard('${targetUrl}')">
              <i data-lucide="copy"></i>
            </button>
          </div>
        </div>
      `;
    }).join('');

    this.renderIcons();
  }

  // Fallback Download Cards with accurate size estimates
  renderFallbackDownloadOptions() {
    const isAnime = this.currentItem.type === 'anime';
    const isMovie = this.currentItem.title?.toLowerCase().includes('movie');
    const minutes = isMovie ? 105 : 24;

    const buildFallbackUrl = (quality, format) => {
      const p = new URLSearchParams();
      p.set('title', this.currentItem?.title || 'Video');
      p.set('quality', quality);
      p.set('format', format);
      p.set('type', this.currentItem?.type || 'video');
      if (this.currentItem?.id) p.set('id', this.currentItem.id);
      if (this.currentItem?.videoUrl) p.set('url', this.currentItem.videoUrl);
      if (this.currentItem?.streamType) p.set('streamType', this.currentItem.streamType);
      p.set('referer', window.location.origin + '/');
      return `/api/download/file?${p.toString()}`;
    };

    const fallbackFormats = [
      {
        quality: '1080p',
        format: 'mp4',
        name: '1080p Full HD',
        badge: '1080p FHD',
        badgeType: '1080p',
        size: Math.round(minutes * 13.8) + ' MB',
        resolution: '1920x1080',
        bitrate: '~3.2 Mbps',
        recommended: true,
        directUrl: buildFallbackUrl('1080p', 'mp4'),
        externalUrl: this.currentItem.type === 'youtube' ? `https://cobalt.tools/#https://www.youtube.com/watch?v=${this.currentItem.id}` : (this.currentItem.videoUrl || window.location.href)
      },
      {
        quality: '720p',
        format: 'mp4',
        name: '720p High Definition',
        badge: '720p HD',
        badgeType: '720p',
        size: Math.round(minutes * 7.2) + ' MB',
        resolution: '1280x720',
        bitrate: '~1.8 Mbps',
        recommended: false,
        directUrl: buildFallbackUrl('720p', 'mp4'),
        externalUrl: this.currentItem.type === 'youtube' ? `https://cobalt.tools/#https://www.youtube.com/watch?v=${this.currentItem.id}` : (this.currentItem.videoUrl || window.location.href)
      },
      {
        quality: '480p',
        format: 'mp4',
        name: '480p Standard Quality',
        badge: '480p SD',
        badgeType: '480p',
        size: Math.round(minutes * 3.8) + ' MB',
        resolution: '854x480',
        bitrate: '~950 kbps',
        recommended: false,
        directUrl: buildFallbackUrl('480p', 'mp4'),
        externalUrl: this.currentItem.type === 'youtube' ? `https://en.savefrom.net/1-youtube-video-downloader-4vA/?url=https://youtube.com/watch?v=${this.currentItem.id}` : (this.currentItem.videoUrl || window.location.href)
      },
      {
        quality: '360p',
        format: 'mp4',
        name: '360p Mobile Saver',
        badge: '360p Mobile',
        badgeType: '360p',
        size: Math.round(minutes * 2.0) + ' MB',
        resolution: '640x360',
        bitrate: '~500 kbps',
        recommended: false,
        directUrl: buildFallbackUrl('360p', 'mp4'),
        externalUrl: this.currentItem.type === 'youtube' ? `https://www.y2mate.com/youtube/${this.currentItem.id}` : (this.currentItem.videoUrl || window.location.href)
      },
      {
        quality: '320kbps',
        format: 'mp3',
        name: 'MP3 High Quality Audio',
        badge: 'MP3 Audio',
        badgeType: 'mp3',
        size: Math.round(minutes * 1.4) + ' MB',
        resolution: 'Audio Only',
        bitrate: '320 kbps MP3',
        recommended: false,
        directUrl: buildFallbackUrl('320kbps', 'mp3'),
        externalUrl: this.currentItem.type === 'youtube' ? `https://www.y2mate.com/youtube-mp3/${this.currentItem.id}` : (this.currentItem.videoUrl || window.location.href)
      }
    ];

    this.downloadFormatsCache = fallbackFormats;
    this.updateDownloadFilters(fallbackFormats);
    this.renderDownloadOptions(fallbackFormats);
  }

  updateDownloadFilters(formats) {
    document.querySelectorAll('.dl-chip').forEach(chip => {
      const filter = chip.getAttribute('data-filter');
      const hasMatch = filter === 'all' || formats.some(option =>
        String(option.quality || '').toLowerCase().includes(filter) ||
        option.badgeType === filter ||
        option.format === filter
      );
      if (filter === 'all') chip.textContent = `All (${formats.length})`;
      chip.classList.toggle('hidden', !hasMatch);
    });
  }

  // Filter Download Formats by Chip
  filterDownloadFormats(filter, btn) {
    this.currentDlFilter = filter;
    document.querySelectorAll('.dl-chip').forEach(c => c.classList.toggle('active', c === btn));
    if (this.downloadFormatsCache) {
      this.renderDownloadOptions(this.downloadFormatsCache);
    }
  }

  // Execute Download Action - Enforces Genuine File Download without page redirection
  executeDownload(event, encodedUrl, filename, quality, format, isExternalOnly = false) {
    if (event && event.preventDefault) {
      event.preventDefault();
    }
    const url = decodeURIComponent(encodedUrl);
    this.showToast(`Starting ${quality} download (${format.toUpperCase()})...`, 'download');

    if (isExternalOnly) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }

    // Use one same-origin request only; the previous iframe + anchor combination
    // started two full conversions/downloads for every click.
    const a = document.createElement('a');
    a.href = url;
    a.setAttribute('download', filename);
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 2000);
  }

  closeDownloadModal() {
    this.downloadModal.classList.add('hidden');
  }

  cleanFilename(str) {
    return (str || 'video').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  }

  copyToClipboard(text) {
    const fullUrl = text.startsWith('/') ? window.location.origin + text : text;
    navigator.clipboard.writeText(fullUrl).then(() => {
      this.showToast('Download link copied to clipboard!', 'clipboard-check');
    }).catch(() => {
      this.showToast('Could not copy link', 'alert-circle');
    });
  }

  // -------------------------------------------------------------
  // Watchlist & History Persistence
  // -------------------------------------------------------------
  toggleWatchlistFromPlayer() {
    if (!this.currentItem) return;
    this.toggleWatchlist(this.currentItem);
  }

  toggleWatchlistFromHero(id, encodedObj) {
    try {
      const item = JSON.parse(decodeURIComponent(encodedObj));
      this.toggleWatchlist(item);
    } catch (e) {
      console.warn('Error parsing hero item:', e);
    }
  }

  toggleWatchlist(item) {
    const idx = this.watchlist.findIndex(w => w.id === item.id);
    if (idx >= 0) {
      this.watchlist.splice(idx, 1);
      this.showToast('Removed from Watchlist', 'bookmark-minus');
      this.updateBookmarkButtonState(false);
    } else {
      this.watchlist.unshift({
        id: item.id,
        title: item.title,
        coverImage: { large: item.poster || item.coverImage?.large },
        format: item.format || 'ANIME',
        averageScore: item.averageScore,
        type: item.type || 'anime'
      });
      this.showToast('Saved to Watchlist', 'bookmark-check');
      this.updateBookmarkButtonState(true);
    }

    this.saveStorage('animestream_watchlist', this.watchlist);
    this.updateWatchlistCounter();

    if (this.currentTab === 'watchlist') {
      this.showWatchlist();
    }
  }

  updateBookmarkButtonState(isSaved) {
    if (!this.playerBookmarkBtn) return;
    if (isSaved) {
      this.playerBookmarkBtn.style.color = '#38bdf8';
      this.playerBookmarkBtn.querySelector('.btn-label').textContent = 'Saved';
    } else {
      this.playerBookmarkBtn.style.color = '';
      this.playerBookmarkBtn.querySelector('.btn-label').textContent = 'Save';
    }
  }

  updateWatchlistCounter() {
    const counter = document.getElementById('watchlistCount');
    if (counter) counter.textContent = this.watchlist.length;
  }

  showWatchlist() {
    this.paginationBar.classList.add('hidden');
    this.sectionTitle.textContent = 'My Saved Watchlist';
    this.sectionCount.textContent = `${this.watchlist.length} Saved`;
    if (this.watchlist.length === 0) {
      this.mediaGrid.innerHTML = '';
      this.emptyState.classList.remove('hidden');
      this.emptyState.querySelector('h3').textContent = 'Your Watchlist is empty';
      this.emptyState.querySelector('p').textContent = 'Bookmark your favorite anime series, cartoons, or movies to watch anytime.';
      return;
    }
    this.renderMediaGrid(this.watchlist);
  }

  saveHistory() {
    if (!this.currentItem) return;
    this.history[this.currentItem.id] = {
      id: this.currentItem.id,
      title: this.currentItem.title,
      episode: this.currentEpisode,
      timestamp: Date.now()
    };
    this.saveStorage('animestream_history', this.history);
  }

  // -------------------------------------------------------------
  // Dedicated YouTube Hub
  // -------------------------------------------------------------
  showYouTubeHub() {
    this.mediaGrid.classList.add('hidden');
    this.emptyState.classList.add('hidden');
    this.youtubeHubSection.classList.remove('hidden');
    this.loadCuratedYouTube('tom-jerry');
  }

  async loadCuratedYouTube(category, button = null) {
    if (button) {
      document.querySelectorAll('.yt-tab-btn').forEach(btn => btn.classList.remove('active'));
      button.classList.add('active');
    }

    this.youtubeGrid.innerHTML = '<div class="card-skeleton skeleton"></div><div class="card-skeleton skeleton"></div><div class="card-skeleton skeleton"></div><div class="card-skeleton skeleton"></div>';

    try {
      const res = await fetch(`/api/youtube/cartoons?category=${category}`);
      const json = await res.json();
      if (json.success && json.data) {
        this.renderYouTubeGrid(json.data);
      }
    } catch (e) {
      console.warn('YouTube load failed:', e);
    }
  }

  async searchYouTubeDirect() {
    const q = document.getElementById('ytSearchInput').value.trim();
    if (!q) return;

    this.youtubeGrid.innerHTML = '<div class="card-skeleton skeleton"></div><div class="card-skeleton skeleton"></div><div class="card-skeleton skeleton"></div><div class="card-skeleton skeleton"></div>';

    try {
      const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}`);
      const json = await res.json();
      if (json.success && json.data) {
        this.renderYouTubeGrid(json.data);
      }
    } catch (e) {
      console.warn('YouTube search failed:', e);
    }
  }

  renderYouTubeGrid(videos) {
    this.youtubeGrid.innerHTML = '';
    videos.forEach(v => {
      const card = document.createElement('div');
      card.className = 'media-card is-video';
      card.innerHTML = `
        <div class="card-poster-wrapper">
          <img class="card-poster" src="${v.thumbnail}" alt="${v.title}" loading="lazy">
          <div class="card-badges">
            <span class="badge-format" style="background: rgba(220, 38, 38, 0.9);">YouTube</span>
          </div>
          <span class="badge-duration">${v.duration}</span>
          <div class="play-hover-btn">
            <div class="play-circle" style="background: #dc2626;">
              <i data-lucide="play"></i>
            </div>
          </div>
        </div>
        <div class="card-info">
          <h3 class="card-title" title="${v.title}">${v.title}</h3>
          <p class="card-sub">${v.channel} • ${v.views}</p>
        </div>
      `;
      card.addEventListener('click', () => {
        this.playYouTubeVideo(v);
      });
      this.youtubeGrid.appendChild(card);
    });
    this.renderIcons();
  }

  // -------------------------------------------------------------
  // Search Engine (Debounced)
  // -------------------------------------------------------------
  toggleSearch() {
    this.searchDrawer.classList.toggle('hidden');
    if (!this.searchDrawer.classList.contains('hidden')) {
      this.globalSearchInput.focus();
    }
    this.renderIcons();
  }

  setSearchScope(scope, button) {
    this.searchScope = scope;
    document.querySelectorAll('.search-chips .chip').forEach(c => c.classList.remove('active'));
    button.classList.add('active');
    if (this.globalSearchInput.value.trim()) {
      this.executeSearch(this.globalSearchInput.value.trim());
    }
  }

  handleSearchInput(value) {
    const val = value.trim();
    this.clearSearchBtn.classList.toggle('hidden', !val);

    if (this.searchTimeout) clearTimeout(this.searchTimeout);
    if (!val) {
      this.currentSearchQuery = '';
      this.switchCategory(this.currentCategory);
      return;
    }

    this.searchTimeout = setTimeout(() => {
      this.executeSearch(val);
    }, 350);
  }

  clearSearch() {
    this.globalSearchInput.value = '';
    this.currentSearchQuery = '';
    this.clearSearchBtn.classList.add('hidden');
    this.switchCategory(this.currentCategory);
  }

  async executeSearch(query, page = 1) {
    this.renderSkeletons();
    this.sectionTitle.textContent = `Search results for "${query}"`;
    this.sectionCount.textContent = 'Searching...';

    // If YouTube scope selected
    if (this.searchScope === 'youtube') {
      try {
        const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(query)}`);
        const json = await res.json();
        if (json.success && json.data) {
          this.renderMediaGrid(json.data);
          this.sectionCount.textContent = `${json.data.length} Results`;
        }
      } catch (e) {
        console.warn('YouTube search failed:', e);
      }
      return;
    }

    // AniList Anime / Cartoons / Movies search
    try {
      this.currentSearchQuery = query;
      let url = `/api/anime/search?q=${encodeURIComponent(query)}&page=${page}&limit=24`;
      if (this.searchScope === 'movies') url += '&format=MOVIE';
      if (this.searchScope === 'cartoons') url += '&genre=Comedy';

      const res = await fetch(url);
      const json = await res.json();
      if (json.success && json.data && json.data.length > 0) {
        this.renderMediaGrid(json.data);
        this.sectionCount.textContent = `${json.data.length} Results`;
        if (json.pageInfo) {
          this.updatePagination(json.pageInfo);
        }
      } else {
        // Fallback search to YouTube cartoons/anime
        const ytRes = await fetch(`/api/youtube/search?q=${encodeURIComponent(query)}`);
        const ytJson = await ytRes.json();
        if (ytJson.success && ytJson.data && ytJson.data.length > 0) {
          this.renderMediaGrid(ytJson.data);
          this.sectionTitle.textContent = `YouTube Results for "${query}"`;
          this.sectionCount.textContent = `${ytJson.data.length} Videos`;
          this.paginationBar.classList.add('hidden');
        } else {
          this.mediaGrid.innerHTML = '';
          this.emptyState.classList.remove('hidden');
          this.sectionCount.textContent = '0 Results';
          this.paginationBar.classList.add('hidden');
        }
      }
    } catch (e) {
      console.warn('Search failed:', e);
      this.mediaGrid.innerHTML = '';
      this.emptyState.classList.remove('hidden');
      this.paginationBar.classList.add('hidden');
    }
  }

  handleGenreFilter(genre) {
    if (!genre) {
      this.switchCategory(this.currentCategory, null, 1);
      return;
    }
    this.renderSkeletons();
    this.sectionTitle.textContent = `${genre} Animations & Series`;

    fetch(`/api/anime/search?genre=${encodeURIComponent(genre)}&page=1&limit=24`)
      .then(res => res.json())
      .then(json => {
        if (json.success && json.data) {
          this.renderMediaGrid(json.data);
          this.sectionCount.textContent = `${json.data.length} Titles`;
          if (json.pageInfo) {
            this.updatePagination(json.pageInfo);
          }
        }
      })
      .catch(() => {
        this.switchCategory(this.currentCategory, null, 1);
      });
  }

  // -------------------------------------------------------------
  // Universal Pagination Controller
  // -------------------------------------------------------------
  updatePagination(pageInfo) {
    if (!pageInfo) {
      this.paginationBar.classList.add('hidden');
      return;
    }

    this.currentPage = pageInfo.currentPage || 1;
    this.totalPages = pageInfo.lastPage || (pageInfo.hasNextPage ? this.currentPage + 1 : this.currentPage);
    this.hasNextPage = !!pageInfo.hasNextPage;
    this.totalItems = pageInfo.total || 0;

    if (this.totalPages <= 1) {
      this.paginationBar.classList.add('hidden');
      return;
    }

    this.paginationBar.classList.remove('hidden');
    this.currentPageNum.textContent = this.currentPage;
    this.totalPagesNum.textContent = this.totalPages;

    this.prevPageBtn.disabled = this.currentPage <= 1;
    this.nextPageBtn.disabled = !this.hasNextPage && this.currentPage >= this.totalPages;

    this.renderPageNumbers();
  }

  renderPageNumbers() {
    this.pageNumberButtons.innerHTML = '';
    const current = this.currentPage;
    const total = this.totalPages;

    const pages = [];
    if (total <= 7) {
      for (let i = 1; i <= total; i++) pages.push(i);
    } else {
      pages.push(1);
      if (current > 3) pages.push('...');
      
      const start = Math.max(2, current - 1);
      const end = Math.min(total - 1, current + 1);
      for (let i = start; i <= end; i++) {
        pages.push(i);
      }

      if (current < total - 2) pages.push('...');
      pages.push(total);
    }

    pages.forEach(p => {
      const btn = document.createElement('button');
      if (p === '...') {
        btn.className = 'page-num-btn dots';
        btn.textContent = '...';
      } else {
        btn.className = `page-num-btn ${p === current ? 'active' : ''}`;
        btn.textContent = p;
        btn.onclick = () => this.changePage(p);
      }
      this.pageNumberButtons.appendChild(btn);
    });
  }

  changePage(newPage) {
    if (newPage < 1 || (this.totalPages > 1 && newPage > this.totalPages)) return;
    this.currentPage = newPage;

    if (this.currentTab === 'directory') {
      this.loadDirectory(newPage);
    } else if (this.currentSearchQuery) {
      this.executeSearch(this.currentSearchQuery, newPage);
    } else {
      this.switchCategory(this.currentCategory, null, newPage);
    }

    // Scroll smoothly to top of grid
    const target = this.currentTab === 'directory' ? this.directorySection : document.querySelector('.section-heading-row') || this.mediaGrid;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  goToPrevPage() {
    if (this.currentPage > 1) this.changePage(this.currentPage - 1);
  }

  goToNextPage() {
    this.changePage(this.currentPage + 1);
  }

  jumpToPage(val) {
    const p = parseInt(val);
    if (!isNaN(p) && p >= 1) {
      this.changePage(p);
      if (this.jumpPageInput) this.jumpPageInput.value = '';
    }
  }

  // -------------------------------------------------------------
  // Complete Anime Directory / Catalog System
  // -------------------------------------------------------------
  showDirectory(page = 1) {
    this.directorySection.classList.remove('hidden');
    this.mediaGrid.classList.add('hidden');
    this.emptyState.classList.add('hidden');
    this.loadDirectory(page);
  }

  async loadDirectory(page = 1) {
    this.currentPage = page;
    this.directoryContent.innerHTML = '<div class="card-skeleton skeleton"></div><div class="card-skeleton skeleton"></div><div class="card-skeleton skeleton"></div><div class="card-skeleton skeleton"></div>';

    let url = `/api/anime/directory?page=${page}&limit=24&sort=${this.dirFilter.sort}`;
    if (this.dirFilter.status) url += `&status=${this.dirFilter.status}`;
    if (this.dirFilter.format) url += `&format=${this.dirFilter.format}`;
    if (this.dirFilter.genre) url += `&genre=${encodeURIComponent(this.dirFilter.genre)}`;
    if (this.dirFilter.search) url += `&search=${encodeURIComponent(this.dirFilter.search)}`;

    try {
      const res = await fetch(url);
      const json = await res.json();
      if (json.success && json.data && json.data.length > 0) {
        this.dirItems = json.data;
        this.renderDirectoryContent(this.dirItems);
        this.updatePagination(json.pageInfo);
      } else {
        this.directoryContent.innerHTML = '<div class="empty-state"><i data-lucide="inbox"></i><h3>No anime found matching directory filters</h3><p>Try resetting filters or searching another title.</p></div>';
        this.paginationBar.classList.add('hidden');
        this.renderIcons();
      }
    } catch (e) {
      console.warn('Directory fetch failed:', e);
      this.directoryContent.innerHTML = '<div class="empty-state"><h3>Error loading directory</h3></div>';
      this.paginationBar.classList.add('hidden');
    }
  }

  setDirectoryView(mode) {
    this.directoryView = mode;
    this.viewModeGrid.classList.toggle('active', mode === 'grid');
    this.viewModeList.classList.toggle('active', mode === 'list');
    if (this.dirItems && this.dirItems.length > 0) {
      this.renderDirectoryContent(this.dirItems);
    }
  }

  renderDirectoryContent(items) {
    if (this.directoryView === 'list') {
      this.renderDirectoryTable(items);
    } else {
      this.renderDirectoryGrid(items);
    }
  }

  renderDirectoryGrid(items) {
    this.directoryContent.innerHTML = '<div class="media-grid" id="dirInnerGrid"></div>';
    const grid = document.getElementById('dirInnerGrid');

    items.forEach(item => {
      const card = document.createElement('div');
      card.className = 'media-card';
      const title = item.title?.english || item.title?.romaji || 'Untitled';
      const poster = item.coverImage?.large || item.coverImage?.extraLarge || 'https://images.unsplash.com/photo-1578632767115-351597cf2477?w=600';
      const format = item.format || 'TV';
      const score = item.averageScore ? `${item.averageScore}%` : null;
      const subInfo = item.genres?.slice(0, 2).join(' • ') || (item.seasonYear ? `${item.seasonYear}` : '');

      card.innerHTML = `
        <div class="card-poster-wrapper">
          <img class="card-poster" src="${poster}" alt="${title}" loading="lazy">
          <div class="card-badges">
            <span class="badge-format">${format}</span>
            ${score ? `<span class="badge-score"><i data-lucide="star"></i> ${score}</span>` : ''}
          </div>
          ${item.episodes ? `<span class="badge-ep">Ep ${item.episodes}</span>` : ''}
          <div class="play-hover-btn">
            <div class="play-circle"><i data-lucide="play"></i></div>
          </div>
        </div>
        <div class="card-info">
          <h3 class="card-title" title="${title}">${title}</h3>
          <p class="card-sub">${subInfo}</p>
        </div>
      `;
      card.addEventListener('click', () => {
        this.playAnime(item.id);
      });
      grid.appendChild(card);
    });
    this.renderIcons();
  }

  renderDirectoryTable(items) {
    let rowsHtml = '';
    items.forEach((item, idx) => {
      const title = item.title?.english || item.title?.romaji || 'Untitled';
      const poster = item.coverImage?.medium || item.coverImage?.large || '';
      const format = item.format || 'TV';
      const episodes = item.episodes ? `${item.episodes} Ep` : 'Ongoing';
      const score = item.averageScore ? `${item.averageScore}%` : 'N/A';
      const statusClass = item.status === 'RELEASING' ? 'badge-status-ongoing' : 'badge-status-finished';
      const statusLabel = item.status === 'RELEASING' ? 'Ongoing' : 'Completed';
      const genres = item.genres?.slice(0, 3).join(', ') || 'Anime';

      rowsHtml += `
        <tr class="dir-table-row" onclick="app.playAnime(${item.id})">
          <td style="color: var(--text-muted); font-weight: 600;">${(this.currentPage - 1) * 24 + idx + 1}</td>
          <td class="dir-thumb-cell">
            <img class="dir-thumb-img" src="${poster}" alt="${title}" loading="lazy">
          </td>
          <td class="dir-title-cell">
            <span class="dir-main-title">${title}</span>
            <span class="dir-sub-genres">${genres}</span>
          </td>
          <td><span class="badge-format">${format}</span> <small style="color: var(--text-muted); margin-left: 4px;">${episodes}</small></td>
          <td style="color: #34d399; font-weight: 700;"><i data-lucide="star" style="width: 13px; height: 13px; display: inline-block; vertical-align: middle;"></i> ${score}</td>
          <td><span class="${statusClass}">${statusLabel}</span></td>
          <td>
            <button class="dir-play-btn" onclick="event.stopPropagation(); app.playAnime(${item.id})">
              <i data-lucide="play"></i> Watch
            </button>
          </td>
        </tr>
      `;
    });

    this.directoryContent.innerHTML = `
      <div class="directory-table-wrap">
        <table class="directory-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Poster</th>
              <th>Title</th>
              <th>Format</th>
              <th>Score</th>
              <th>Status</th>
              <th>Play</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;
    this.renderIcons();
  }

  handleDirFilter() {
    this.dirFilter.sort = this.dirSort.value;
    this.dirFilter.status = this.dirStatus.value;
    this.dirFilter.format = this.dirFormat.value;
    this.dirFilter.genre = this.dirGenre.value;
    this.loadDirectory(1);
  }

  handleDirSearch(val) {
    if (this.dirSearchTimeout) clearTimeout(this.dirSearchTimeout);
    this.dirSearchTimeout = setTimeout(() => {
      this.dirFilter.search = val.trim();
      this.loadDirectory(1);
    }, 350);
  }
}

// Instantiate application on DOM ready
document.addEventListener('DOMContentLoaded', () => {
  window.app = new AnimeStreamApp();
});

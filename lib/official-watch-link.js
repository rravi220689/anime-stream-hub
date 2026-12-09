'use strict';

const PROVIDER_DOMAINS = {
  crunchyroll: ['crunchyroll.com'],
  funimation: ['funimation.com'],
  netflix: ['netflix.com'],
  hulu: ['hulu.com'],
  hidive: ['hidive.com'],
  primevideo: ['primevideo.com', 'amazon.com'],
  amazonprimevideo: ['primevideo.com', 'amazon.com'],
  youtube: ['youtube.com', 'youtube-nocookie.com', 'youtu.be'],
  bilibili: ['bilibili.com', 'bilibili.tv'],
  tubi: ['tubitv.com'],
  plutotv: ['pluto.tv'],
  disney: ['disneyplus.com']
};

function normalizeProviderName(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function getOfficialWatchLink(streamingEpisode) {
  const site = String(streamingEpisode?.site || '').trim();
  const domains = PROVIDER_DOMAINS[normalizeProviderName(site)];
  if (!site || !domains || typeof streamingEpisode?.url !== 'string') return null;

  let url;
  try {
    url = new URL(streamingEpisode.url);
  } catch (_) {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;

  const host = url.hostname.toLowerCase();
  if (!domains.some(domain => host === domain || host.endsWith(`.${domain}`))) return null;

  // Provider episode links from AniList can be HTTP even when the provider
  // supports HTTPS; never send viewers to a plain-HTTP watch page.
  url.protocol = 'https:';
  return {
    site,
    url: url.href
  };
}

module.exports = { getOfficialWatchLink };

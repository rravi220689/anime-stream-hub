'use strict';

function makeProxyUrl(resourceUrl, referer = '') {
  const params = new URLSearchParams({ url: resourceUrl });
  if (referer) params.set('referer', referer);
  return `/api/proxy/hls/resource?${params.toString()}`;
}

function rewriteHlsManifest(contents, manifestUrl, referer = '') {
  if (typeof contents !== 'string' || !contents.trimStart().startsWith('#EXTM3U')) {
    throw new Error('Upstream did not return a valid HLS playlist');
  }

  return contents.split(/\r?\n/).map(line => {
    const trimmed = line.trim();
    if (!trimmed) return line;

    const rewriteUri = rawUri => {
      try {
        const resolved = new URL(rawUri, manifestUrl);
        if (!['http:', 'https:'].includes(resolved.protocol)) return rawUri;
        return makeProxyUrl(resolved.href, referer);
      } catch {
        return rawUri;
      }
    };

    if (trimmed.startsWith('#')) {
      return line.replace(/\bURI="([^"]+)"/g, (_match, uri) => `URI="${rewriteUri(uri)}"`);
    }

    return rewriteUri(trimmed);
  }).join('\n');
}

module.exports = { makeProxyUrl, rewriteHlsManifest };

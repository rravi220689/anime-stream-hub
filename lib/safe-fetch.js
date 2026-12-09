'use strict';

const dns = require('node:dns').promises;
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const axios = require('axios');
const ipaddr = require('ipaddr.js');

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 4;

function isPublicAddress(address) {
  try {
    return ipaddr.process(address).range() === 'unicast';
  } catch {
    return false;
  }
}

function parsePublicUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('A valid upstream URL is required');
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Only HTTP and HTTPS upstream URLs are allowed');
  }
  if (url.username || url.password) {
    throw new Error('URLs containing credentials are not allowed');
  }
  if (!url.hostname || url.hostname.endsWith('.localhost') || url.hostname === 'localhost') {
    throw new Error('Private and local upstream hosts are not allowed');
  }
  const literalHost = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(literalHost) && !isPublicAddress(literalHost)) {
    throw new Error('Private or non-public upstream addresses are not allowed');
  }

  return url;
}

async function resolvePublicAddress(hostname) {
  const normalizedHost = hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const literalFamily = net.isIP(normalizedHost);
  const records = literalFamily
    ? [{ address: normalizedHost, family: literalFamily }]
    : await dns.lookup(normalizedHost, { all: true, verbatim: true });

  if (!records.length || records.some(record => !isPublicAddress(record.address))) {
    throw new Error('Private or non-public upstream addresses are not allowed');
  }

  // Prefer IPv4 where available; some hosts have unusable IPv6 routes.
  return records.find(record => record.family === 4) || records[0];
}

function pinnedLookup(expectedHost, record) {
  return (hostname, options, callback) => {
    if (typeof options === 'function') {
      callback = options;
      options = {};
    }
    const requestedHost = hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
    if (requestedHost !== expectedHost) {
      callback(new Error('Unexpected upstream hostname'));
      return;
    }
    if (options && options.all) {
      callback(null, [record]);
      return;
    }
    callback(null, record.address, record.family);
  };
}

/**
 * Fetch a public HTTP(S) URL while pinning DNS to a validated public address.
 * Redirects are handled manually so every redirect target is validated too.
 * The returned response owns an agent; callers must dispose it when finished.
 */
async function safeGet(input, options = {}) {
  let currentUrl = parsePublicUrl(input);

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
    const hostname = currentUrl.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
    const record = await resolvePublicAddress(hostname);
    const lookup = pinnedLookup(hostname, record);
    const agentOptions = { keepAlive: false, lookup };
    const agent = currentUrl.protocol === 'https:'
      ? new https.Agent(agentOptions)
      : new http.Agent(agentOptions);

    let response;
    try {
      response = await axios.request({
        method: options.method || 'get',
        url: currentUrl.href,
        ...options,
        httpAgent: agent,
        httpsAgent: agent,
        proxy: false,
        maxRedirects: 0,
        validateStatus: () => true
      });
    } catch (error) {
      agent.destroy();
      throw error;
    }

    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.location;
      response.data?.destroy?.();
      agent.destroy();
      if (!location || redirectCount === MAX_REDIRECTS) {
        throw new Error('Upstream redirect limit exceeded');
      }
      currentUrl = parsePublicUrl(new URL(location, currentUrl).href);
      continue;
    }

    if (response.status < 200 || response.status >= 300) {
      response.data?.destroy?.();
      agent.destroy();
      const error = new Error(`Upstream returned HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }

    response.upstreamUrl = currentUrl.href;
    response.dispose = () => agent.destroy();
    return response;
  }

  throw new Error('Upstream redirect limit exceeded');
}

module.exports = { isPublicAddress, parsePublicUrl, safeGet };

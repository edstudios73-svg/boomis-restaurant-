// BOOMiiS Restaurant: Cloudflare Worker that serves the whole website.
// The site's files are packed into .worker-build/files.mjs by scripts/build_worker.mjs
// (run `npm run deploy`). This script handles clean URLs, the 404 page, redirects to
// boomiisgh.com and the response headers that used to live in vercel.json.
import { FILES } from './.worker-build/files.mjs';

const CANONICAL_HOST = 'boomiisgh.com';

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=63072000'
};

// pages that must not be cached or shown in search results
const PRIVATE_PAGES = new Set(['/admin', '/track', '/table']);

const redirect = (url, status = 301) => new Response(null, { status, headers: { Location: url } });

function cacheControl(path) {
  if (PRIVATE_PAGES.has(path)) return 'no-store';
  if (/^\/(assets|icons|vendor)\//.test(path)) return 'public, max-age=604800, stale-while-revalidate=86400';
  if (['/robots.txt', '/sitemap.xml', '/llms.txt'].includes(path)) return 'public, max-age=3600';
  return 'public, max-age=0, must-revalidate';
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    // http://, www.boomiisgh.com and *.workers.dev -> https://boomiisgh.com (same path and query)
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (!local && (url.hostname !== CANONICAL_HOST || url.protocol !== 'https:')) {
      url.hostname = CANONICAL_HOST;
      url.protocol = 'https:';
      url.port = '';
      return redirect(url.toString());
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }

    let path = decodeURIComponent(url.pathname);
    // clean URLs: /menu.html -> /menu, /index.html -> /, /menu/ -> /menu
    if (path.endsWith('/index.html')) return redirect(path.slice(0, -10) + url.search, 308);
    if (path.endsWith('.html')) return redirect(path.slice(0, -5) + url.search, 308);
    if (path.length > 1 && path.endsWith('/')) return redirect(path.replace(/\/+$/, '') + url.search, 308);

    const file = FILES[path === '/' ? '/index.html' : path] || FILES[path + '.html'];
    const status = file ? 200 : 404;
    const f = file || FILES['/404.html'];

    const headers = new Headers(SECURITY_HEADERS);
    headers.set('Content-Type', f.type);
    headers.set('Cache-Control', file ? cacheControl(path) : 'no-store');
    if (PRIVATE_PAGES.has(path)) headers.set('X-Robots-Tag', 'noindex, nofollow');
    if (file) {
      headers.set('ETag', f.etag);
      if (request.headers.get('If-None-Match') === f.etag) return new Response(null, { status: 304, headers });
    }
    return new Response(request.method === 'HEAD' ? null : f.body, { status, headers });
  }
};

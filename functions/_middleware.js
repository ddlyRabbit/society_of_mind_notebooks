import {availability} from '../site-src/spots.js';
import {totals} from './api/places.js';
import {PLACES} from '../site-src/community/settings.js';
export function live(html, t) {
  const status = t ? availability(t.signups, PLACES) : null;
  return html.replace(/<!--live-->([\s\S]*?)<!--\/live-->/g, (_, line) => t ? line : '')
    .replace(/(<span data-live="(home|invite|spots|installs)">)[^<]*/g, (all, tag, key) =>
      !t ? all : tag + (key === 'installs' ? t.installs : status[key]));
}
export async function onRequest({request, next, env}) {
  if (new URL(request.url).pathname.startsWith('/api/')) return next();
  // Always work from the whole page: a "not changed" answer could bring back a
  // stale count from the browser cache.
  const headers = new Headers(request.headers);
  for (const h of ['if-none-match', 'if-modified-since', 'range']) headers.delete(h);
  const page = await next(new Request(request, {headers}));
  if (page.status !== 200 || !/text\/html/.test(page.headers.get('content-type') || '')) return page;
  const out = new Headers(page.headers);
  for (const h of ['etag', 'last-modified', 'content-length', 'content-encoding', 'accept-ranges']) out.delete(h);
  out.set('cache-control', 'private, no-cache, no-transform');
  if (request.method === 'HEAD') return new Response(null, {status: 200, headers: out});
  const t = await totals(env), html = live(await page.text(), t);
  // "no-transform" keeps Cloudflare's visitor counter off the page, and its compression too. So we compress.
  if (!/\bgzip\b/.test(request.cf?.clientAcceptEncoding ?? request.headers.get('accept-encoding') ?? '')) return new Response(html, {status: 200, headers: out});
  out.set('content-encoding', 'gzip');
  out.append('vary', 'Accept-Encoding');
  return new Response(new Blob([html]).stream().pipeThrough(new CompressionStream('gzip')), {status: 200, headers: out, encodeBody: 'manual'});
}

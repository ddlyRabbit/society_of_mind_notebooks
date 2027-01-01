// Prices: visitors in India see rupees, everyone else sees dollars, never both.
// The built pages carry dollars. For a visit from India the amounts are swapped
// here, before the page is sent. The country is read from the request Cloudflare
// already labels, used once and kept nowhere. Runs only on the addresses listed
// in site/_routes.json.
// The offer: a page carries both texts, <!--open-->…<!--full …-->. Once the first
// 500 have signed up, the second one is sent.
// The numbers between <!--live--> and <!--/live--> are filled in too. When they can't be read, the line goes.
import {totals} from './api/places.js';
import {PLACES} from '../site-src/community/settings.js';
const RUPEES = {month: '₹49', once: '₹750', full: '₹1,500'};
export const priced = (html, country) => country === 'IN'
  ? html.replace(/(<span data-price="(month|once|full)">)[^<]*(<\/span>)/g, (_, a, k, z) => a + RUPEES[k] + z) : html;
export const offer = (html, open) => html.replace(/<!--open-->([\s\S]*?)<!--full ([\s\S]*?)-->/g, (_, a, b) => open ? a : b);
export const live = (html, t) => html.replace(/<!--live-->([\s\S]*?)<!--\/live-->/g, (_, a) => t ? a.replace(/(<span data-live="(signups|left|installs)">)[^<]*/g, (_, tag, k) => tag + (k === 'left' ? Math.max(0, PLACES - t.signups) : t[k])) : '');
export async function onRequest({request, next, env}) {
  if (new URL(request.url).pathname.startsWith('/api/')) return next();
  // Always work from the whole page: a "not changed" answer could bring back a
  // copy that was made for another country.
  const headers = new Headers(request.headers);
  for (const h of ['if-none-match', 'if-modified-since', 'range']) headers.delete(h);
  const page = await next(new Request(request, {headers}));
  if (page.status !== 200 || !/text\/html/.test(page.headers.get('content-type') || '')) return page;
  const out = new Headers(page.headers);
  for (const h of ['etag', 'last-modified', 'content-length', 'content-encoding', 'accept-ranges']) out.delete(h);
  out.set('cache-control', 'private, no-cache, no-transform');
  if (request.method === 'HEAD') return new Response(null, {status: 200, headers: out});
  const t = await totals(env), html = priced(live(offer(await page.text(), !t || t.signups < PLACES), t), request.cf?.country);
  // "no-transform" keeps Cloudflare's visitor counter off the page, and its compression too. So we compress.
  if (!/\bgzip\b/.test(request.cf?.clientAcceptEncoding ?? request.headers.get('accept-encoding') ?? '')) return new Response(html, {status: 200, headers: out});
  out.set('content-encoding', 'gzip');
  out.append('vary', 'Accept-Encoding');
  return new Response(new Blob([html]).stream().pipeThrough(new CompressionStream('gzip')), {status: 200, headers: out, encodeBody: 'manual'});
}

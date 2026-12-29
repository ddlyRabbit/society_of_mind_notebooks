// "Paste a link" in the web app. A browser may not read most other sites, so this
// fetches one PDF and passes it straight on.
//
// Only for people signed in to our web app, only PDFs, only public addresses
// (checked again after every redirect), with a size limit and a limit on how
// often. The link, the file and the sign-in pass are never stored or logged.
import {CLIENT_ID} from '../../site-src/community/settings.js';
const MAX = 100 * 1024 * 1024, HOPS = 5, LIMITS = [[600, 20], [86400, 150]];
class Refusal extends Error { constructor(status, message) { super(message); this.status = status; } }
const refuse = (status, message) => { throw new Refusal(status, message); };
const BY_HAND = ' Open the link in your browser and save the PDF, then press Import PDF.';
/** Why a site gave no file, in words that help. */
const noFile = (status, host) => [401, 403, 406, 451].includes(status) ? host + ' doesn’t let apps fetch this file.' + BY_HAND : [404, 410].includes(status) ? 'There is no file at that address. Check the link.' : status === 429 || status >= 500 ? host + ' is busy or not working just now. Try again later.' : host + ' didn’t give the file (' + status + ').' + BY_HAND;
/** The file itself, where people copy the address of the page around it. */
export function fileOf(u) {
  let m; if (/^(www\.)?arxiv\.org$/.test(u.hostname) && u.pathname.startsWith('/abs/')) return u.origin + u.pathname.replace('/abs/', '/pdf/');
  if (u.hostname === 'github.com' && (m = /^\/([^/]+\/[^/]+)\/blob\/(.+\.pdf)$/i.exec(u.pathname))) return 'https://github.com/' + m[1] + '/raw/' + m[2];
  if (/^(www\.)?dropbox\.com$/.test(u.hostname) && /\.pdf$/i.test(u.pathname)) { const d = new URL(u); d.searchParams.set('dl', '1'); return d.href; }
  if (u.hostname === 'drive.google.com' && (m = /^\/file\/d\/([\w-]{10,100})(\/|$)/.exec(u.pathname))) return 'https://drive.google.com/uc?export=download&id=' + m[1];
  if (u.hostname === 'openreview.net' && u.pathname === '/forum' && u.searchParams.get('id')) return 'https://openreview.net/pdf?id=' + encodeURIComponent(u.searchParams.get('id'));
  return u.href;
}

/** Addresses that belong to a home, an office or a machine, and never to the public web. */
export function privateAddress(ip) {
  const v = String(ip).toLowerCase(), four = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v);
  if (four) { const [a, b, c] = four.slice(1).map(Number); return four.slice(1).some(n => n > 255) || a === 0 || a === 10 || a === 127 || a >= 224 || a === 100 && b >= 64 && b <= 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && (b === 168 || b === 0 && (c === 0 || c === 2) || b === 88 && c === 99) || a === 198 && (b === 18 || b === 19 || b === 51 && c === 100) || a === 203 && b === 0 && c === 113; }
  // Public IPv6 is 2000::/3. The ranges inside it that carry or stand for other addresses are out too.
  return !/^[23][0-9a-f]{3}:/.test(v) || /^(2002|3fff):/.test(v) || /^2001:(0{0,4}:|0?db8:|[0-9a-f]{1,2}:|1[0-9a-f]{2}:)/.test(v);
}
export function checked(raw) {
  let u; try { u = new URL(String(raw)); } catch { refuse(400, 'That isn’t a web address.'); }
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.href.length > 4096 || host.includes(':') || host.includes('[') || !host.includes('.') || /^[\d.]+$/.test(host) || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa|test|onion|invalid|example)$/.test(host)) refuse(400, 'Only public https links work.');
  return u;
}
async function publicHost(go, host) {
  const look = async type => { const r = await go('https://cloudflare-dns.com/dns-query?type=' + type + '&name=' + encodeURIComponent(host), {headers: {accept: 'application/dns-json'}}); if (!r.ok) throw Error('dns'); return ((await r.json()).Answer || []).filter(a => a.type === 1 || a.type === 28).map(a => a.data); };
  let all; try { all = (await Promise.all([look('A'), look('AAAA')])).flat(); } catch { refuse(502, 'That site couldn’t be found just now. Try again.'); }
  if (!all.length) refuse(404, 'That site doesn’t exist.'); if (all.some(privateAddress)) refuse(400, 'Only public https links work.');
}
/** Whose pass is this, and was it given to our own web app? */
async function person(go, pass) {
  if (typeof pass !== 'string' || !/^[\w.~+/=-]{8,4096}$/.test(pass)) refuse(401, 'Sign in again.');
  const [seen, about] = await Promise.all([go('https://oauth2.googleapis.com/tokeninfo', {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'}, body: 'access_token=' + encodeURIComponent(pass)}), go('https://www.googleapis.com/drive/v3/about?fields=user(permissionId)', {headers: {authorization: 'Bearer ' + pass}})]).catch(() => refuse(502, 'Google didn’t answer. Try again.'));
  if (!seen.ok || !about.ok) refuse(401, 'Sign in again.'); const t = await seen.json(), id = (await about.json())?.user?.permissionId;
  if (t.aud !== CLIENT_ID || !(Number(t.expires_in) > 0) || typeof id !== 'string' || !id) refuse(401, 'Sign in again.'); return id;
}
// How often, counted for each person under a scrambled name that lasts a day at most.
const here = new Map();
async function often(id) {
  const now = Math.floor(Date.now() / 1000), store = globalThis.caches?.default;
  for (const [span, most] of LIMITS) {
    const slot = Math.floor(now / span), h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(['link', id, span, slot].join(':'))), key = [...new Uint8Array(h)].slice(0, 16).map(x => x.toString(16).padStart(2, '0')).join(''), at = 'https://notebooks.societyofmind.co/api/link/count/' + key;
    let n = here.get(key) || 0; try { n = Math.max(n, Number(await (await store?.match(at))?.text()) || 0); } catch { /* the count in memory stands */ }
    if (n >= most) refuse(429, span > 3600 ? 'That’s enough links for today.' : 'Too many links at once. Try again in ten minutes.');
    if (here.size > 5000) here.clear(); here.set(key, n + 1); try { await store?.put(at, new Response(String(n + 1), {headers: {'cache-control': 'max-age=' + span}})); } catch { /* same */ }
  }
}
const title = (r, u) => { const d = r.headers.get('content-disposition') || '', m = /filename\*=(?:utf-8|iso-8859-1)''([^;]+)/i.exec(d), p = /filename="?([^";]+)"?/i.exec(d); let n; try { n = m ? decodeURIComponent(m[1]) : p ? p[1] : decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || ''); } catch { n = ''; } n = n.replace(/[\\/\p{C}"]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) || 'Paper'; return /\.pdf$/i.test(n) ? n : n + '.pdf'; };

export async function onRequest({request, env = {}}) {
  const go = typeof env.TEST_FETCH === 'function' ? env.TEST_FETCH : fetch, say = (status, error) => new Response(JSON.stringify({error}), {status, headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff'}});
  try {
    if (request.method !== 'POST') refuse(405, 'Use the web app.');
    if (request.headers.get('origin') !== new URL(request.url).origin) refuse(403, 'Use the web app.');
    if (!/^application\/json\b/.test(request.headers.get('content-type') || '')) refuse(415, 'Send JSON.');
    const raw = await request.text(); if (raw.length > 12000) refuse(413, 'That link is too long.'); let q; try { q = JSON.parse(raw); } catch { refuse(400, 'Send JSON.'); }
    let u = checked(q?.url); const id = await person(go, q.pass); await often(id);
    u = checked(fileOf(u));
    let r; for (let hop = 0; ; hop++) {
      await publicHost(go, u.hostname);
      try { r = await go(u.href, {redirect: 'manual', headers: {accept: 'application/pdf', 'user-agent': 'Mozilla/5.0 (compatible; NotebooksLinkImport; +https://notebooks.societyofmind.co)'}, signal: AbortSignal.timeout(120000)}); } catch { refuse(502, u.hostname + ' didn’t answer.' + BY_HAND); }
      if (![301, 302, 303, 307, 308].includes(r.status)) break; await r.body?.cancel(); const to = r.headers.get('location'); if (!to || hop >= HOPS) refuse(502, 'That link goes round in circles.'); let next; try { next = new URL(to, u); } catch { refuse(502, 'That link is broken.'); }
      // Some sites still pass through an old http address on the way. We only ever ask for the safe one.
      if (next.protocol === 'http:' && !next.port) next.protocol = 'https:'; u = checked(fileOf(checked(next.href)));
    }
    if (!r.ok) { await r.body?.cancel(); refuse(502, noFile(r.status, u.hostname)); }
    const size = Number(r.headers.get('content-length')) || 0, coded = r.headers.get('content-encoding'), known = size && !coded; if (size > MAX) { await r.body?.cancel(); refuse(413, 'That PDF is over 100 MB.' + BY_HAND); }
    // It is a PDF only if it starts like one, whatever the site calls it.
    const from = r.body.getReader(); let head = new Uint8Array(0); while (head.length < 1024) { const {done, value} = await from.read(); if (done) break; const both = new Uint8Array(head.length + value.length); both.set(head); both.set(value, head.length); head = both; }
    if (!/%PDF-[12]\.\d/.test(new TextDecoder('latin1').decode(head.subarray(0, 1024)))) { await from.cancel(); refuse(415, 'That link leads to a web page, not to a PDF. Copy the link of the PDF itself, or save the page with the installed app.'); }
    let sent = head.length; const body = new ReadableStream({start(c) { c.enqueue(head); }, async pull(c) { const {done, value} = await from.read(); if (done) { c.close(); return; } sent += value.length; if (sent > MAX) { await from.cancel(); c.error(Error('too large')); return; } c.enqueue(value); }, cancel: x => from.cancel(x)});
    return new Response(body, {headers: {'content-type': 'application/pdf', 'content-disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(title(r, u)), ...(known ? {'x-size': String(size)} : {}), 'cache-control': 'no-store, no-transform', 'x-content-type-options': 'nosniff', 'content-security-policy': "sandbox; default-src 'none'"}});
  } catch (e) { return e instanceof Refusal ? say(e.status, e.message) : say(500, 'That didn’t work. Try again.'); }
}

// Sign-ups for sync stop after the first 500 (PLACES in site-src/community/settings.js).
//
//   GET    {open, signups, places, installs}   may somebody new sign up, and the totals the website shows
//   POST   {open}                              apps before 1.0.16 say "one more" here; it is no longer counted
//
// Only totals ever leave this address. Who signed up is counted from the list in people.js, so each
// person counts once. The apps ask before they make the first folder in a Drive, so nobody who has
// notebooks there is ever turned away. About 500 is enough: when this can't answer, people get in.
import {PLACES} from '../../site-src/community/settings.js';
const MOST = 20, DAY = 86400;
export const say = (status, data) => new Response(JSON.stringify(data), {status, headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer'}});

let seen = {until: 0}; export const forgetCounts = () => { seen = {until: 0}; };
/** The totals. The pages ask this too, so it looks every ten seconds at most. null: no database, or it's down. */
export async function totals(env, now = Date.now()) {
  const bound = Boolean(env?.DB); if (seen.bound === bound && seen.until > now) return seen.is;
  const one = sql => env.DB.prepare(sql).first().then(r => Number(r?.n) || 0, e => { if (/no such table/.test(String(e?.message))) return 0; throw e; }); // no table yet: nobody
  let is = null; try { if (bound) { const [signups, installs] = await Promise.all([one('SELECT COUNT(*) AS n FROM people'), one('SELECT SUM(n) AS n FROM installs')]); is = {signups, installs}; } } catch { /* said as null */ }
  seen = {bound, until: now + 10e3, is}; return is;
}
/** Whether a place is left. */
export const placesOpen = async (env, now) => { const t = await totals(env, now); return !t || t.signups < PLACES; };
/** One address counts a few times a day, so that nobody can push a number up alone. Its name is scrambled and gone after a day. */
export async function tooOften(request, what = 'places') {
  const store = globalThis.caches?.default, ip = request.headers.get('cf-connecting-ip'); if (!store || !ip) return false;
  const day = Math.floor(Date.now() / 1000 / DAY), home = ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
  const name = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(what + '\0' + day + '\0' + home)))].map(b => b.toString(16).padStart(2, '0')).join('');
  const key = 'https://notebooks.societyofmind.co/api/' + what + '/count/' + name, n = Number(await (await store.match(key))?.text() || 0); if (n >= MOST) return true;
  await store.put(key, new Response(String(n + 1), {headers: {'cache-control': 'max-age=' + DAY}})); return false;
}
export async function onRequest({request, env = {}}) {
  if (request.method === 'GET') { const t = await totals(env); return say(200, {open: !t || t.signups < PLACES, ...(t ? {signups: t.signups, places: PLACES, installs: t.installs} : {})}); }
  if (request.method !== 'POST') return say(405, {error: 'Use the app.'});
  // A page on another site can't send this without asking us first, and we don't answer that.
  if (!/^application\/json\b/.test(request.headers.get('content-type') || '')) return say(415, {error: 'Send JSON.'});
  return say(200, {open: await placesOpen(env)});
}

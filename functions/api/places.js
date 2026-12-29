// Sign-ups for sync stop after the first 500 (PLACES in site-src/community/settings.js).
//
//   GET   {open}   may somebody new sign up?
//   POST  {open}   somebody did: one more
//
// What is kept is a number for each day, and nothing about who it was. The apps ask before they
// make the first folder in a Drive, so nobody who has notebooks there is ever turned away.
// About 500 is enough: when this can't answer, people get in.
import {PLACES} from '../../site-src/community/settings.js';
import {SCHEMA} from '../../site-src/community/schema.js';
const TABLE = SCHEMA.find(x => x.includes(' places ')), MOST = 20, DAY = 86400;
const say = (status, data) => new Response(JSON.stringify(data), {status, headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer'}});

let seen = {until: 0};
/** Whether a place is left. The pages ask this too, so it looks once a minute at most. */
export async function placesOpen(env, now = Date.now()) {
  const bound = Boolean(env?.DB); if (seen.bound === bound && seen.until > now) return seen.open;
  let open = true; try { if (bound) open = (await env.DB.prepare('SELECT COALESCE(SUM(n), 0) AS n FROM places').first()).n < PLACES; } catch { /* no table yet: nobody signed up */ }
  seen = {bound, until: now + 60e3, open}; return open;
}
/** One address counts a few times a day, so that nobody can use up the places alone. Its name is scrambled and gone after a day. */
async function tooOften(request) {
  const store = globalThis.caches?.default, ip = request.headers.get('cf-connecting-ip'); if (!store || !ip) return false;
  const day = Math.floor(Date.now() / 1000 / DAY), home = ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
  const name = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('places\0' + day + '\0' + home)))].map(b => b.toString(16).padStart(2, '0')).join('');
  const key = 'https://notebooks.societyofmind.co/api/places/count/' + name, n = Number(await (await store.match(key))?.text() || 0); if (n >= MOST) return true;
  await store.put(key, new Response(String(n + 1), {headers: {'cache-control': 'max-age=' + DAY}})); return false;
}
export async function onRequest({request, env = {}}) {
  if (request.method === 'GET') return say(200, {open: await placesOpen(env)});
  if (request.method !== 'POST') return say(405, {error: 'Use the app.'});
  // A page on another site can't send this without asking us first, and we don't answer that.
  if (!/^application\/json\b/.test(request.headers.get('content-type') || '')) return say(415, {error: 'Send JSON.'});
  if (!env.DB || await tooOften(request).catch(() => false)) return say(200, {open: await placesOpen(env)});
  try {
    // One step in the database, so two people at the same moment can't take the same place.
    const day = new Date().toISOString().slice(0, 10);
    await env.DB.batch([env.DB.prepare(TABLE), env.DB.prepare('INSERT INTO places (day, n) SELECT ?, 1 WHERE (SELECT COALESCE(SUM(n), 0) FROM places) < ? ON CONFLICT (day) DO UPDATE SET n = n + 1').bind(day, PLACES)]);
    seen = {until: 0};
  } catch { /* one that isn't counted does no harm */ }
  return say(200, {open: await placesOpen(env)});
}

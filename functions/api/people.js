// The list of people who sync: their Google name and e-mail address, so that the owner knows how
// many there are and can reach them. Only the owner of the site can read it (community/[[path]].js).
//
//   POST {pass, agreed, device, news?, remove?}   joins, after a yes to the terms and the privacy policy
//   POST {pass, device}                           this device is still in use; asked once a day
//   POST {pass, device, gone: true}             this device was logged out
//   POST {pass, news}                             product news on or off
//   POST {pass, leave: true}                      everything about this person goes
//   GET  ?stop=…   POST ?stop=…                   the way out of product news, from a mail, without signing in
//
// An app never says who someone is. It hands over the pass it has for the person's Drive, and
// Google tells us here whose it is. The pass is used for that and then forgotten.
// A device is one installed app, or one browser. It is known by a random number it made itself.
import {CLIENT_ID, PRIVACY, TERMS, DEVICES, LISTED} from '../../site-src/community/settings.js';
import {SCHEMA} from '../../site-src/community/schema.js';
import {forgetCounts} from './places.js';
const DAY = 86400e3, IDLE = 90 * DAY, GONE = 3 * 365 * DAY, PROJECT = CLIENT_ID.split('-')[0] + '-', DRIVE = 'https://www.googleapis.com/auth/drive.file';
const KINDS = ['Android phone', 'Android tablet', 'iPhone', 'iPad', 'Mac', 'Windows', 'Ubuntu', 'Browser'];
const HEADERS = {'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer'};
class Refusal extends Error { constructor(status, message) { super(message); this.status = status; } }
const refuse = (status, message) => { throw new Refusal(status, message); };
const say = (status, data) => new Response(JSON.stringify(data), {status, headers: {...HEADERS, 'content-type': 'application/json; charset=utf-8'}});
const hex = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const clean = (v, max) => [...String(v ?? '').replace(/[\p{C}\u2028\u2029]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, max).join('');

/** Whose pass is this, and was it given to one of our own apps? Google answers both. */
export async function person(go, pass) {
  if (typeof pass !== 'string' || !/^[\w.~+/=-]{8,4096}$/.test(pass)) refuse(401, 'Sign in again.');
  const wait = {signal: AbortSignal.timeout(8000)};
  const [seen, about] = await Promise.all([go('https://oauth2.googleapis.com/tokeninfo', {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'}, body: 'access_token=' + encodeURIComponent(pass), ...wait}), go('https://www.googleapis.com/drive/v3/about?fields=user(permissionId,displayName,emailAddress)', {headers: {authorization: 'Bearer ' + pass}, ...wait})]).catch(() => refuse(502, 'Google didn’t answer. Try again.'));
  if (seen.status >= 500 || about.status >= 500 || about.status === 429) refuse(502, 'Google didn’t answer. Try again.');
  if (!seen.ok || !about.ok) refuse(401, 'Sign in again.');
  const t = await seen.json(), u = (await about.json())?.user;
  if (!String(t.aud || '').startsWith(PROJECT) || !(Number(t.expires_in) > 0) || !String(t.scope || '').split(/\s+/).includes(DRIVE) || typeof u?.permissionId !== 'string' || !u.permissionId) refuse(401, 'Sign in again.');
  return {id: await hex('person:' + u.permissionId), name: clean(u.displayName, 200), email: clean(u.emailAddress, 320).toLowerCase()};
}
/** The version someone agreed to: one that told them about this list, and none that doesn't exist yet. */
const version = (v, now) => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && v >= LISTED && v <= now ? v : null;

async function answer(request, env) {
  const db = env.DB, go = env.TEST_FETCH || fetch, now = Date.now(); if (!db) refuse(503, 'Try again later.');
  if (!/^application\/json\b/.test(request.headers.get('content-type') || '')) refuse(415, 'Send JSON.'); // a page on another site can't send this
  const raw = await request.text(); if (raw.length > 8000) refuse(413, 'That is too long.');
  let input; try { input = JSON.parse(raw); } catch { refuse(400, 'Send JSON.'); } if (!input || typeof input !== 'object' || Array.isArray(input)) refuse(400, 'Send JSON.');
  const q = (sql, ...a) => db.prepare(sql).bind(...a), one = (...a) => q(...a).first(), {id, name, email} = await person(go, input.pass);
  if (input.gone === true) { if (/^[0-9a-f-]{32,36}$/.test(input.device?.id || '')) await q('DELETE FROM devices WHERE person = ? AND id = ?', id, (await hex(id + ':' + input.device.id)).slice(0, 32)).run(); return say(200, {ok: true}); }
  if (input.leave === true) { await db.batch([q('DELETE FROM devices WHERE person = ?', id), q('DELETE FROM people WHERE id = ?', id)]); forgetCounts(); return say(200, {ok: true}); }

  let me = await one('SELECT * FROM people WHERE id = ?', id); const news = typeof input.news === 'boolean' ? input.news : null;
  const terms = version(input.agreed?.terms, TERMS), privacy = version(input.agreed?.privacy, PRIVACY);
  if (!me && !(terms && privacy)) return say(200, {ok: false, known: false});
  if (!me) {
    const stop = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
    await q('INSERT INTO people (id, name, email, terms, privacy, agreed, news, news_at, joined, seen, stop) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING', id, name, email, terms, privacy, now, news ? 1 : 0, news === null ? null : now, now, now, stop).run(); forgetCounts();
  } else await db.batch([q('UPDATE people SET name = ?, email = ?, seen = ? WHERE id = ?', name || me.name, email || me.email, now, id),
    ...(terms && privacy && (terms > me.terms || privacy > me.privacy) ? [q('UPDATE people SET terms = ?, privacy = ?, agreed = ? WHERE id = ?', terms, privacy, now, id)] : []),
    ...(news === null || news === Boolean(me.news) ? [] : [q('UPDATE people SET news = ?, news_at = ? WHERE id = ?', news ? 1 : 0, now, id)])]);
  me = await one('SELECT news FROM people WHERE id = ?', id); const done = {ok: true, known: true, news: Boolean(me?.news)};
  if (input.device === undefined) return say(200, done);

  // ---- The device. One not used for 90 days gives its place back by itself.
  const d = input.device; if (!/^[0-9a-f-]{32,36}$/.test(d?.id || '') || !KINDS.includes(d?.kind)) refuse(400, 'Update Notebooks.');
  const key = (await hex(id + ':' + d.id)).slice(0, 32);
  if (/^[0-9a-f]{32}$/.test(input.remove || '')) await q('DELETE FROM devices WHERE person = ? AND id = ?', id, input.remove).run();
  await db.batch([q('DELETE FROM devices WHERE person = ? AND seen < ?', id, now - IDLE), q('DELETE FROM devices WHERE person IN (SELECT id FROM people WHERE seen < ?)', now - GONE), q('DELETE FROM people WHERE seen < ?', now - GONE),
    // One step in the database, so two devices at the same moment can't take the same place.
    q('UPDATE devices SET seen = ?, kind = ? WHERE person = ? AND id = ?', now, d.kind, id, key),
    q('INSERT OR IGNORE INTO devices (person, id, kind, added, seen) SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM devices WHERE person = ?) < ?', id, key, d.kind, now, now, id, DEVICES)]);
  if (await one('SELECT 1 AS x FROM devices WHERE person = ? AND id = ?', id, key)) return say(200, done);
  const list = (await q('SELECT id, kind, seen FROM devices WHERE person = ? ORDER BY seen', id).all()).results;
  return say(200, {...done, ok: false, full: true, devices: list});
}

const page = (title, body, status = 200) => new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${title}</title><body style="font:18px/1.5 system-ui;max-width:32rem;margin:20vh auto;padding:0 1rem"><h1 style="font-size:1.5rem">${title}</h1>${body}</body></html>`, {status, headers: {...HEADERS, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});
/** Mail programs open links by themselves, so the link only shows a button, and the button does it. */
async function stopNews(request, env, mark) {
  if (!/^[0-9a-f]{48}$/.test(mark)) return page('This link isn’t complete', '<p>Open it again from the mail.</p>', 400);
  if (request.method === 'GET') return page('Stop product news?', '<form method="post"><button style="font:inherit;padding:.5rem 1rem">Stop</button></form>');
  await env.DB.prepare('UPDATE people SET news = 0, news_at = ? WHERE stop = ? AND news = 1').bind(Date.now(), mark).run();
  return page('Done', '<p>You won’t get product news any more.</p>');
}
export async function onRequest({request, env = {}}) {
  const stop = new URL(request.url).searchParams.get('stop'), again = request.clone(), run = r => stop !== null && ['GET', 'POST'].includes(r.method) ? stopNews(r, env, stop) : r.method === 'POST' ? answer(r, env) : say(405, {error: 'Use the app.'});
  try {
    try { return await run(request); } catch (e) { if (e instanceof Refusal || !env.DB || !/no such table/.test(String(e?.message))) throw e; await env.DB.batch(SCHEMA.map(x => env.DB.prepare(x))); return await run(again); }
  } catch (e) {
    if (e instanceof Refusal) return say(e.status, {error: e.message});
    console.error('people', String(e?.message).slice(0, 200)); return say(500, {error: 'That didn’t work. Try again.'});
  }
}

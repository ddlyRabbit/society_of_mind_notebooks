// Keeps the web app signed in to Google Drive without asking every hour.
//
// Google's pass for the browser lasts an hour. Renewing it takes a key that
// Google gives only to a server. We keep nothing: the key goes back to the
// person's own browser, sealed so that only this file can open it, in a cookie
// that no page can read and that is sent to this address alone.
//
//   GET                  {on}                      switched on, and does Google accept our secret?
//   POST {code}          {access_token, …, renews} the first sign-in
//   POST {account}       {access_token, …}         a new pass for that account
//   DELETE                                         signing out
//
// Switched on by the secret GOOGLE_CLIENT_SECRET. Without it the web app asks
// for one tap an hour. Nothing here is stored or logged.
import {CLIENT_ID} from '../../site-src/community/settings.js';
const SCOPE = 'https://www.googleapis.com/auth/drive.file', COOKIE = '__Secure-notebooks-pass', PLACE = '; Path=/api/pass; Secure; HttpOnly; SameSite=Strict';
const STAY = 180 * 86400; // Google ends a key that wasn't used for six months
const text = new TextEncoder(), b64 = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), un64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const say = (status, data, cookie) => new Response(data ? JSON.stringify(data) : null, {status, headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...(cookie ? {'set-cookie': cookie} : {})}});
const put = v => COOKIE + '=' + v + '; Max-Age=' + STAY + PLACE, DROP = COOKIE + '=; Max-Age=0' + PLACE;

const sealer = async secret => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', text.encode('notebooks-web-pass-v1\0' + secret)), {name: 'AES-GCM'}, false, ['encrypt', 'decrypt']);
async function seal(secret, account, key) { const iv = crypto.getRandomValues(new Uint8Array(12)); return account + '.' + b64(iv) + '.' + b64(new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: text.encode(account)}, await sealer(secret), text.encode(key)))); }
/** {account, key} from the cookie, or null when there is none that this server sealed. */
async function open(secret, request) {
  const all = (request.headers.get('cookie') || '').split(';').map(x => x.trim()).filter(x => x.startsWith(COOKIE + '=')); if (all.length !== 1) return null;
  const m = /^([\w-]{1,200})\.([\w-]{16})\.([\w-]{20,6000})$/.exec(all[0].slice(COOKIE.length + 1)); if (!m) return null;
  try { return {account: m[1], key: new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: un64(m[2]), additionalData: text.encode(m[1])}, await sealer(secret), un64(m[3])))}; } catch { return null; }
}
const good = t => typeof t?.access_token === 'string' && t.access_token.length > 0 && t.access_token.length <= 4096 && String(t.token_type).toLowerCase() === 'bearer' && Number(t.expires_in) > 0 && String(t.scope || '').trim() === SCOPE;
// A wrong secret must not get in anyone's way, so Google is asked about it first.
let seen = {};
async function works(ask, secret) {
  if (seen.secret === secret && seen.until > Date.now()) return seen.on;
  let on = false, sure = false; try { const {body} = await ask({grant_type: 'refresh_token', refresh_token: 'none'}); sure = !!body?.error; on = sure && !['invalid_client', 'unauthorized_client'].includes(body.error); } catch { /* ask again soon */ }
  seen = {secret, on, until: Date.now() + (sure ? 600e3 : 20e3)}; return on;
}
const pass = t => ({access_token: t.access_token, token_type: 'Bearer', expires_in: Math.min(Number(t.expires_in), 3600), scope: SCOPE});

export async function onRequest({request, env = {}}) {
  const secret = env.GOOGLE_CLIENT_SECRET, on = typeof secret === 'string' && secret.length > 0, go = typeof env.TEST_FETCH === 'function' ? env.TEST_FETCH : fetch, here = new URL(request.url).origin;
  const ask = async form => { const r = await go('https://oauth2.googleapis.com/token', {method: 'POST', redirect: 'manual', headers: {'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({client_id: CLIENT_ID, client_secret: secret, ...form}).toString(), signal: AbortSignal.timeout(15000)}); return {ok: r.ok, body: await r.json().catch(() => null)}; };
  if (request.method === 'GET') return say(200, {on: on && await works(ask, secret)});
  if (!['POST', 'DELETE'].includes(request.method)) return say(405, {error: 'Use the web app.'});
  // Another site can neither set this header without our leave nor claim our address.
  if (request.headers.get('origin') !== here || request.headers.get('x-requested-with') !== 'XmlHttpRequest') return say(403, {error: 'Use the web app.'});
  if (request.method === 'DELETE') return say(204, null, DROP);
  if (!on) return say(503, {error: 'Not switched on.'});
  if (!/^application\/json\b/.test(request.headers.get('content-type') || '')) return say(415, {error: 'Send JSON.'});
  const raw = await request.text(); let q = null; try { q = raw.length <= 8000 ? JSON.parse(raw) : null; } catch { /* refused below */ }
  const busy = () => say(502, {error: 'Google didn’t answer. Try again.'});
  try {
    if (typeof q?.code === 'string' && /^[\w/.~%-]{10,4096}$/.test(q.code)) {
      const {ok, body} = await ask({grant_type: 'authorization_code', code: q.code, redirect_uri: here});
      if (!ok || !good(body)) return say(401, {error: 'Google sign-in didn’t work. Try again.'}, DROP);
      const who = await go('https://www.googleapis.com/drive/v3/about?fields=user(permissionId)', {headers: {authorization: 'Bearer ' + body.access_token}, signal: AbortSignal.timeout(15000)}), account = who.ok ? (await who.json())?.user?.permissionId : null;
      // Whoever was signed in here before is not kept beside a new person.
      const key = typeof body.refresh_token === 'string' && body.refresh_token.length <= 2048 ? body.refresh_token : '', renews = !!key && /^[\w-]{1,200}$/.test(account || '');
      return say(200, {...pass(body), renews}, renews ? put(await seal(secret, account, key)) : DROP);
    }
    if (typeof q?.account === 'string') {
      const kept = await open(secret, request); if (!kept) return say(401, {error: 'Sign in again.'}, DROP);
      if (kept.account !== q.account) return say(409, {error: 'Another account is signed in.'});
      const {ok, body} = await ask({grant_type: 'refresh_token', refresh_token: kept.key});
      // Access was removed in the Google account, or the key ran out.
      if (!ok && body?.error === 'invalid_grant' || ok && body && !good(body)) return say(401, {error: 'Sign in again.'}, DROP);
      if (!ok || !body) return busy();
      return say(200, pass(body), put(await seal(secret, kept.account, typeof body.refresh_token === 'string' && body.refresh_token.length <= 2048 ? body.refresh_token : kept.key)));
    }
    return say(400, {error: 'Use the web app.'});
  } catch { return busy(); }
}

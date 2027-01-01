// The community: posts and comments, kept in a Cloudflare D1 database.
//
// Anyone can read. Writing needs a Google sign-in, which is checked here against
// Google's own keys. What is kept of it is a scrambled account number, so the
// same person is the same person next time. The e-mail address is looked at once,
// to recognise the owner of the site, and never stored or sent to a page.
// Each yes to the terms and to the privacy policy is kept with its version and date.
import {CLIENT_ID, TERMS, PRIVACY} from '../../../site-src/community/settings.js';
import {SCHEMA} from '../../../site-src/community/schema.js';

const HOUR = 3600e3, DAY = 24 * HOUR, STAY = 30 * DAY, KEEP = 180 * DAY, PAGE = 30;
const DOCS = {terms: TERMS, privacy: PRIVACY}, BOTH = TERMS + ' ' + PRIVACY; // what an account has said yes to, in one mark
const KINDS = ['question', 'issue', 'feedback'];
const LIMITS = {post: [[HOUR, 5], [DAY, 20]], comment: [[10 * 60e3, 15], [DAY, 150]], edit: [[HOUR, 60]]};
const text = new TextEncoder();

class Refusal extends Error { constructor(status, message) { super(message); this.status = status; } }
const refuse = (status, message) => { throw new Refusal(status, message); };
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {status, headers: {
  'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'", ...headers}});
const hex = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', text.encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');

// ---- Google's sign-in token
const unpack = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
let keys = {until: 0, list: []};
async function googleKey(kid, env) {
  const find = () => keys.list.find(k => k.kid === kid && k.kty === 'RSA');
  if (keys.until > Date.now() && find()) return find();
  if (keys.until > Date.now() && keys.asked > Date.now() - 60e3) return null; // an unknown key does not make us ask again and again
  const r = await fetch(env.TEST_GOOGLE_KEYS || 'https://www.googleapis.com/oauth2/v3/certs');
  if (!r.ok) refuse(502, 'Google can’t be reached. Try again.');
  const age = Number(/max-age=(\d+)/.exec(r.headers.get('cache-control') || '')?.[1] || 600);
  keys = {until: Date.now() + Math.min(age, 86400) * 1000, asked: Date.now(), list: (await r.json()).keys || []};
  return find();
}
async function whoIs(token, env) {
  const bad = () => refuse(401, 'Google sign-in didn’t work. Try again.');
  if (typeof token !== 'string' || token.length > 8000) bad();
  const parts = token.split('.'); if (parts.length !== 3) bad();
  let head, body, mark;
  try { head = JSON.parse(new TextDecoder().decode(unpack(parts[0]))); body = JSON.parse(new TextDecoder().decode(unpack(parts[1]))); mark = unpack(parts[2]); } catch { bad(); }
  if (head.alg !== 'RS256' || typeof head.kid !== 'string') bad();
  const jwk = await googleKey(head.kid, env); if (!jwk) bad();
  const rsa = {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, key = await crypto.subtle.importKey('jwk', {kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true}, rsa, false, ['verify']);
  if (!await crypto.subtle.verify(rsa, key, mark, text.encode(parts[0] + '.' + parts[1]))) bad();
  const now = Date.now() / 1000;
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(body.iss) || body.aud !== CLIENT_ID || !(body.exp > now) || !(body.iat < now + 300) || !/^\d{5,40}$/.test(String(body.sub || ''))) bad();
  return body;
}

// ---- Words people write
const SECRET = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g; // invisible and direction-changing characters
function words(v, max, what, many = false) {
  if (typeof v !== 'string') refuse(400, what + ' is missing.');
  let s = v.replace(/\r\n?/g, '\n').replace(SECRET, '').normalize('NFC');
  s = many ? s.replace(/\n{4,}/g, '\n\n\n').trim() : s.replace(/\s+/g, ' ').trim();
  if (!s) refuse(400, what + ' is missing.');
  if ([...s].length > max) refuse(400, what + ' is too long. The limit is ' + max + ' characters.');
  return s;
}
function displayName(v, owner) {
  const s = words(v, 30, 'A name');
  if ([...s].length < 2) refuse(400, 'Use at least 2 characters for the name.');
  if (/@|https?:|www\./i.test(s)) refuse(400, 'Use a name, not an address.');
  if (!owner && /^(admin(istrator)?|moderator|mod|support|staff|owner|notebooks( (team|support))?|society ?of ?mind)$/i.test(s)) refuse(400, 'That name is taken.');
  return s;
}

/** A new database is empty. Make its tables on the first visit, then answer. */
export async function onRequest(context) {
  const again = context.request.clone(); let r = await answer(context);
  if (r === EMPTY) { await context.env.DB.batch(SCHEMA.map(x => context.env.DB.prepare(x))); r = await answer({request: again, env: context.env}); }
  return r === EMPTY ? json({error: 'The community isn’t open yet.'}, 503) : r;
}
const EMPTY = Symbol('empty');
async function answer(context) {
  const {request, env} = context, url = new URL(request.url), db = env.DB, method = request.method;
  try {
    if (!db) refuse(503, 'The community isn’t open yet.');
    const path = url.pathname.replace(/^\/api\/community\/?/, '').split('/').filter(Boolean);
    const writing = !['GET', 'HEAD'].includes(method);
    let input = {};
    if (writing) {
      // Only our own pages may write, and only as JSON, so another site can't post in someone's name.
      if (request.headers.get('origin') !== url.origin) refuse(403, 'That request came from another site.');
      if (!/^application\/json\b/.test(request.headers.get('content-type') || '')) refuse(415, 'Send JSON.');
      const raw = await request.text(); if (raw.length > 40000) refuse(413, 'That is too long.');
      try { input = JSON.parse(raw || '{}'); } catch { refuse(400, 'Send JSON.'); }
      if (!input || typeof input !== 'object' || Array.isArray(input)) refuse(400, 'Send JSON.');
    }
    const now = Date.now(), one = (sql, ...a) => db.prepare(sql).bind(...a).first(), all = async (sql, ...a) => (await db.prepare(sql).bind(...a).all()).results, run = (sql, ...a) => db.prepare(sql).bind(...a).run(), q = (sql, ...a) => db.prepare(sql).bind(...a);

    // ---- Who is asking
    const cookie = /(?:^|;\s*)__Host-community=([0-9a-f]{64})(?:;|$)/.exec(request.headers.get('cookie') || '')?.[1];
    const key = cookie ? await hex(cookie) : null;
    const session = key ? await one('SELECT google, owner FROM sessions WHERE key = ? AND expires > ?', key, now) : null;
    const me = session ? await one('SELECT * FROM users WHERE id = ?', session.google) : null;
    const boss = Boolean(session?.owner);
    // Which of the two texts this person has not agreed to yet, in the version that counts now.
    const missing = async (user, u) => u?.terms === BOTH ? [] : (rows => Object.keys(DOCS).filter(d => !rows.some(r => r.doc === d && r.version === DOCS[d])))(u ? await all('SELECT doc, version FROM accepted WHERE user = ?', user) : []);
    const profile = async () => ({signedIn: Boolean(session), name: me?.name || null, owner: boss, ready: Boolean(me && me.terms === BOTH), ask: session ? await missing(session.google, me) : [], ...DOCS});
    const member = () => {
      if (!session) refuse(401, 'Sign in first.');
      if (!me || me.terms !== BOTH) refuse(428, 'Choose a name and tick both boxes first.');
      if (me.blocked && !boss) refuse(403, 'You can’t post here.');
      return me;
    };
    const limit = async kind => {
      if (boss) return;
      for (const [span, most] of LIMITS[kind]) if ((await one('SELECT count(*) AS n FROM writes WHERE user = ? AND kind = ? AND at > ?', me.id, kind, now - span)).n >= most) refuse(429, 'That’s a lot at once. Try again later.');
      await db.batch([q('INSERT INTO writes (user, kind, at) VALUES (?, ?, ?)', me.id, kind, now), q('DELETE FROM writes WHERE at < ?', now - 2 * DAY)]);
    };
    const card = p => ({id: p.id, kind: p.kind, title: p.title, solved: Boolean(p.solved), locked: Boolean(p.locked), hidden: Boolean(p.hidden), by: p.name, byOwner: Boolean(p.owner), mine: Boolean(me && p.user === me.id), created: p.created, edited: p.edited || null, active: p.active, replies: p.replies});
    const COLUMNS = 'p.*, u.name, u.owner, (SELECT count(*) FROM comments c WHERE c.post = p.id' + (boss ? '' : ' AND c.hidden = 0') + ') AS replies';
    const readPost = async id => {
      const p = /^\d{1,12}$/.test(id || '') ? await one('SELECT ' + COLUMNS + ' FROM posts p JOIN users u ON u.id = p.user WHERE p.id = ?', Number(id)) : null;
      if (!p || p.hidden && !boss) refuse(404, 'That post isn’t here.');
      return p;
    };
    // A post or comment the owner took down is kept out of sight for 180 days, then goes.
    const keepRow = (table, where, args) => q("INSERT INTO kept (user, what, data, until) SELECT user, '" + table + "', json_object('id', id, " + (table === 'posts' ? "'title', title" : "'post', post") + ", 'body', body, 'created', created, 'removed', ?), ? FROM " + table + ' WHERE ' + where, now, now + KEEP, ...args);
    const keepHidden = (comments, posts, a, b) => [keepRow('comments', 'hidden = 1 AND (' + comments + ')', a), keepRow('posts', 'hidden = 1 AND (' + posts + ')', b)];
    const tidy = () => run('DELETE FROM kept WHERE until < ?', now);
    const [what, id, more] = path;

    if (what === 'me' && !id) {
      if (method === 'GET') return json(await profile());
      if (method === 'PUT') {
        if (!session) refuse(401, 'Sign in first.');
        const need = await missing(session.google, me);
        if (need.some(d => input.accept?.[d] !== DOCS[d])) refuse(428, need.length > 1 ? 'Tick both boxes first.' : 'Tick the box first.');
        const name = displayName(input.name ?? me?.name, boss);
        if (await one('SELECT 1 AS x FROM users WHERE name = ? AND id <> ?', name, session.google)) refuse(409, 'That name is taken.');
        await db.batch([...need.map(d => q('INSERT OR IGNORE INTO accepted (user, doc, version, at) VALUES (?, ?, ?, ?)', session.google, d, DOCS[d], now)),
          me ? q('UPDATE users SET name = ?, owner = ?, terms = ?, terms_at = ? WHERE id = ?', name, boss ? 1 : 0, BOTH, need.length ? now : me.terms_at, me.id)
            : q('INSERT INTO users (id, name, owner, terms, terms_at, created) VALUES (?, ?, ?, ?, ?, ?)', session.google, name, boss ? 1 : 0, BOTH, now, now)]);
        return json({signedIn: true, name, owner: boss, ready: true, ask: [], ...DOCS});
      }
      // Everything of theirs goes: name, posts with their comments, and comments elsewhere.
      if (method === 'DELETE') {
        if (!session) refuse(401, 'Sign in first.');
        const g = session.google;
        // A blocked person's marker stays, without a name, or the block would end here.
        if (me) await db.batch([q("INSERT INTO kept (user, what, data, until) SELECT id, 'account', json_object('name', name, 'created', created, 'closed', ?, 'agreed', (SELECT group_concat(doc || ' ' || version || ' ' || at) FROM accepted WHERE user = users.id)), ? FROM users WHERE id = ?", now, now + KEEP, g), ...keepHidden('user = ? OR post IN (SELECT id FROM posts WHERE user = ?)', 'user = ?', [g, g], [g])]);
        await db.batch([q('DELETE FROM accepted WHERE user = ?', g), q('DELETE FROM comments WHERE user = ? OR post IN (SELECT id FROM posts WHERE user = ?)', g, g), q('DELETE FROM posts WHERE user = ?', g), q('DELETE FROM writes WHERE user = ?', g), q('DELETE FROM sessions WHERE google = ?', g),
          me?.blocked ? q("UPDATE users SET name = 'removed ' || substr(id, 1, 12) WHERE id = ?", g) : q('DELETE FROM users WHERE id = ?', g)]);
        return json({ok: true}, 200, {'set-cookie': '__Host-community=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'});
      }
    }

    if (what === 'session' && !id) {
      if (method === 'POST') {
        const g = await whoIs(input.credential, env), google = await hex('google:' + g.sub);
        const owner = Boolean(env.OWNER_EMAIL && g.email_verified === true && String(g.email).toLowerCase() === String(env.OWNER_EMAIL).trim().toLowerCase());
        const pass = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
        await db.batch([q('DELETE FROM sessions WHERE expires < ?', now), q('INSERT INTO sessions (key, google, owner, expires) VALUES (?, ?, ?, ?)', await hex(pass), google, owner ? 1 : 0, now + STAY), q('UPDATE users SET owner = ? WHERE id = ?', owner ? 1 : 0, google)]);
        const u = await one('SELECT * FROM users WHERE id = ?', google); await tidy();
        return json({signedIn: true, name: u?.name || null, suggested: u ? null : String(g.given_name || g.name || '').replace(SECRET, '').slice(0, 30), owner, ready: Boolean(u && u.terms === BOTH), ask: await missing(google, u), ...DOCS}, 200,
          {'set-cookie': '__Host-community=' + pass + '; Path=/; Max-Age=' + STAY / 1000 + '; HttpOnly; Secure; SameSite=Lax'});
      }
      if (method === 'DELETE') {
        if (key) await run('DELETE FROM sessions WHERE key = ?', key);
        return json({ok: true}, 200, {'set-cookie': '__Host-community=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'});
      }
    }

    if (what === 'posts' && !id) {
      if (method === 'GET') {
        const where = [boss ? '1 = 1' : 'p.hidden = 0'], args = [], kind = url.searchParams.get('kind'), state = url.searchParams.get('state'), find = (url.searchParams.get('q') || '').slice(0, 100).trim(), before = /^(\d{1,15})-(\d{1,12})$/.exec(url.searchParams.get('before') || '');
        if (KINDS.includes(kind)) { where.push('p.kind = ?'); args.push(kind); }
        if (state === 'open' || state === 'solved') { where.push('p.solved = ?'); args.push(state === 'solved' ? 1 : 0); }
        for (const w of find.split(/\s+/).filter(Boolean).slice(0, 6)) {
          const like = '%' + w.replace(/[\\%_]/g, c => '\\' + c) + '%';
          where.push("(p.title LIKE ? ESCAPE '\\' OR p.body LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM comments c WHERE c.post = p.id AND c.hidden = 0 AND c.body LIKE ? ESCAPE '\\'))"); args.push(like, like, like);
        }
        if (before) { where.push('(p.active < ? OR p.active = ? AND p.id < ?)'); args.push(Number(before[1]), Number(before[1]), Number(before[2])); }
        if (!before) await tidy();
        const rows = await all('SELECT ' + COLUMNS + ' FROM posts p JOIN users u ON u.id = p.user WHERE ' + where.join(' AND ') + ' ORDER BY p.active DESC, p.id DESC LIMIT ' + (PAGE + 1), ...args), last = rows[PAGE - 1];
        return json({posts: rows.slice(0, PAGE).map(card), next: rows.length > PAGE ? last.active + '-' + last.id : null});
      }
      if (method === 'POST') {
        member(); if (!KINDS.includes(input.kind)) refuse(400, 'Pick question, issue or feedback.');
        const title = words(input.title, 120, 'A title'), body = words(input.body, 8000, 'The text', true); await limit('post');
        const made = await one('INSERT INTO posts (user, kind, title, body, created, active) VALUES (?, ?, ?, ?, ?, ?) RETURNING id', me.id, input.kind, title, body, now, now);
        return json({id: made.id}, 201);
      }
    }

    if (what === 'posts' && id && !more) {
      const p = await readPost(id), own = Boolean(me && p.user === me.id);
      if (method === 'GET') {
        const list = await all('SELECT c.*, u.name, u.owner FROM comments c JOIN users u ON u.id = c.user WHERE c.post = ?' + (boss ? '' : ' AND c.hidden = 0') + ' ORDER BY c.id LIMIT 1000', p.id);
        return json({post: {...card(p), body: p.body}, comments: list.map(c => ({id: c.id, body: c.body, hidden: Boolean(c.hidden), by: c.name, byOwner: Boolean(c.owner), byAuthor: c.user === p.user, mine: Boolean(me && c.user === me.id), created: c.created, edited: c.edited || null}))});
      }
      if (method === 'PATCH') {
        if (!boss) member(); if (!own && !boss) refuse(403, 'Only the author can change this.');
        const set = [], args = [];
        if (typeof input.solved === 'boolean') { set.push('solved = ?'); args.push(input.solved ? 1 : 0); }
        for (const flag of ['locked', 'hidden']) if (typeof input[flag] === 'boolean') { if (!boss) refuse(403, 'Only the site’s owner can do that.'); set.push(flag + ' = ?'); args.push(input[flag] ? 1 : 0); }
        if (input.title !== undefined || input.body !== undefined || input.kind !== undefined) {
          if (!own) refuse(403, 'Only the author can change this.'); if (p.locked && !boss) refuse(403, 'This post is locked.');
          if (input.kind !== undefined) { if (!KINDS.includes(input.kind)) refuse(400, 'Pick question, issue or feedback.'); set.push('kind = ?'); args.push(input.kind); }
          if (input.title !== undefined) { set.push('title = ?'); args.push(words(input.title, 120, 'A title')); }
          if (input.body !== undefined) { set.push('body = ?'); args.push(words(input.body, 8000, 'The text', true)); }
          set.push('edited = ?'); args.push(now);
        }
        if (!set.length) refuse(400, 'Nothing to change.');
        if (me) await limit('edit'); await run('UPDATE posts SET ' + set.join(', ') + ' WHERE id = ?', ...args, p.id); return json({ok: true});
      }
      if (method === 'DELETE') {
        if (!session) refuse(401, 'Sign in first.'); if (!own && !boss) refuse(403, 'Only the author can delete this.');
        await db.batch([keepRow('comments', 'post = ? AND hidden = 1', [p.id]), ...(!own || p.hidden ? [keepRow('posts', 'id = ?', [p.id])] : []), q('DELETE FROM comments WHERE post = ?', p.id), q('DELETE FROM posts WHERE id = ?', p.id)]); return json({ok: true});
      }
      if (method === 'POST') {
        member(); if (p.locked && !boss) refuse(403, 'This post is locked.');
        const body = words(input.body, 4000, 'The text', true); await limit('comment');
        const made = await one('INSERT INTO comments (post, user, body, created) VALUES (?, ?, ?, ?) RETURNING id', p.id, me.id, body, now);
        await run('UPDATE posts SET active = ? WHERE id = ?', now, p.id); return json({id: made.id}, 201);
      }
    }

    if (what === 'comments' && /^\d{1,12}$/.test(id || '') && !more && ['PATCH', 'DELETE'].includes(method)) {
      const c = await one('SELECT c.*, p.locked, p.hidden AS gone FROM comments c JOIN posts p ON p.id = c.post WHERE c.id = ?', Number(id)), own = Boolean(me && c?.user === me.id);
      if (!session) refuse(401, 'Sign in first.');
      if (!c || (c.hidden || c.gone) && !boss) refuse(404, 'That comment isn’t here.');
      if (method === 'DELETE') { if (!own && !boss) refuse(403, 'Only the author can delete this.'); await db.batch([...(!own || c.hidden ? [keepRow('comments', 'id = ?', [c.id])] : []), q('DELETE FROM comments WHERE id = ?', c.id)]); return json({ok: true}); }
      if (typeof input.hidden === 'boolean') { if (!boss) refuse(403, 'Only the site’s owner can do that.'); await run('UPDATE comments SET hidden = ? WHERE id = ?', input.hidden ? 1 : 0, c.id); return json({ok: true}); }
      member(); if (!own) refuse(403, 'Only the author can change this.'); if (c.locked && !boss) refuse(403, 'This post is locked.');
      const body = words(input.body, 4000, 'The text', true); await limit('edit'); await run('UPDATE comments SET body = ?, edited = ? WHERE id = ?', body, now, c.id); return json({ok: true});
    }

    // The people who sync (functions/api/people.js). For the owner's eyes only, on the page or as a file.
    if (what === 'people' && !id && method === 'GET') {
      if (!boss) refuse(404, 'There’s nothing here.');
      const rows = await all('SELECT p.name, p.email, p.news, p.joined, p.seen, p.stop, (SELECT count(*) FROM devices d WHERE d.person = p.id) AS devices FROM people p ORDER BY p.joined DESC'), installs = await all('SELECT kind, SUM(n) AS n FROM installs GROUP BY kind ORDER BY kind');
      if (!url.searchParams.has('file')) return json({people: rows.map(({stop, ...r}) => ({...r, news: Boolean(r.news)})), installs});
      // A name that starts like a formula must stay a name in a spreadsheet.
      const cell = v => '"' + String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"', date = t => new Date(t).toISOString().slice(0, 10);
      const lines = [['Name', 'Email', 'Product news', 'Joined', 'Last seen', 'Devices', 'Unsubscribe link'], ...rows.map(r => [r.name, r.email, r.news ? 'yes' : 'no', date(r.joined), date(r.seen), r.devices, url.origin + '/api/people?stop=' + r.stop])];
      return new Response('\ufeff' + lines.map(l => l.map(cell).join(',')).join('\r\n') + '\r\n', {headers: {'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="notebooks-users.csv"', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer'}});
    }

    // Blocking is by post or comment, so no account number ever reaches a page.
    if (what === 'block' && !id && method === 'POST') {
      if (!boss) refuse(403, 'Only the site’s owner can do that.');
      const who = await one(input.comment ? 'SELECT user FROM comments WHERE id = ?' : 'SELECT user FROM posts WHERE id = ?', Number(input.comment || input.post) || 0);
      if (!who) refuse(404, 'That isn’t here.'); if (who.user === session.google) refuse(400, 'That’s you.');
      await run('UPDATE users SET blocked = ? WHERE id = ?', input.blocked === false ? 0 : 1, who.user); return json({ok: true});
    }
    refuse(404, 'There’s nothing here.');
  } catch (e) {
    if (e instanceof Refusal) return json({error: e.message}, e.status);
    if (/UNIQUE constraint failed: users\.name/.test(String(e?.message))) return json({error: 'That name is taken.'}, 409);
    if (/no such table/.test(String(e?.message))) return EMPTY;
    console.error('community', e?.stack || e); return json({error: 'That didn’t work. Try again.'}, 500);
  }
}

// The community page. Everything people wrote is put on the page as plain text,
// never as HTML. Google's script loads only once someone wants to sign in.
// Public settings shared by the community's server and its page.
const CLIENT_ID = '1029426721779-4bbc11tes012flcho0f3n4k7o13n0j0q.apps.googleusercontent.com';
/** The versions people agree to, one box each. Change one when its text changes, and everyone is asked for that one again. */
const TERMS = '2027-01-02';
const PRIVACY = '2027-01-02';
/** So many people get sync free for life. Then nobody new can sign up, and the website says so by itself. A higher number opens it again. */
const PLACES = 500;
/** The first version of both texts that says we keep a list of the people who sync. Only a yes to this one, or a later one, puts someone on it. */
const LISTED = '2027-01-02';
/** On so many devices one person can sync. An installed app is one, and so is a browser. */
const DEVICES = 10;
const root = document.getElementById('comm'), API = '/api/community/';
const KINDS = {question: 'Question', issue: 'Issue', feedback: 'Feedback'};
const el = (tag, props = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== null && v !== false) { if (k.startsWith('on')) n[k] = v; else if (k === 'class') n.className = v; else if (['value', 'checked', 'textContent', 'disabled', 'hidden'].includes(k)) n[k] = v; else n.setAttribute(k, v === true ? '' : v); } n.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false)); return n; };
const button = (text, onclick, cls = 'link') => el('button', {type: 'button', class: cls, onclick: async e => { const b = e.currentTarget; b.disabled = true; try { await onclick(e); } catch (x) { tell(x.message); } finally { b.disabled = false; } }}, text);
const ask = async (method, path, body) => {
  let r; try { r = await fetch(API + path, {method, credentials: 'same-origin', ...(method === 'GET' ? {} : {headers: {'content-type': 'application/json'}, body: JSON.stringify(body || {})})}); } catch { throw Error('You’re offline.'); }
  const data = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(Error(data.error || 'That didn’t work. Try again.'), {status: r.status}); return data;
};
const ago = t => { const s = (Date.now() - t) / 1000, f = new Intl.RelativeTimeFormat('en', {numeric: 'auto', style: 'narrow'}); return s < 60 ? 'now' : s < 3600 ? f.format(-Math.floor(s / 60), 'minute') : s < 86400 ? f.format(-Math.floor(s / 3600), 'hour') : s < 2592000 ? f.format(-Math.floor(s / 86400), 'day') : new Date(t).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'}); };
const when = (t, edited) => el('time', {datetime: new Date(t).toISOString(), title: new Date(t).toLocaleString()}, ago(t) + (edited ? ', edited' : ''));
// Web addresses become links; everything else stays exactly as typed.
function prose(text) {
  const box = el('div', {class: 'prose'}); let at = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"']+/g)) {
    const shown = m[0].replace(/[).,;:!?\]]+$/, ''); let u; try { u = new URL(shown); } catch { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;
    box.append(text.slice(at, m.index), el('a', {href: u.href, rel: 'nofollow ugc noopener noreferrer', target: '_blank'}, shown)); at = m.index + shown.length;
  }
  box.append(text.slice(at)); return box;
}

let me = {signedIn: false, ready: false}, note = null;
const tell = text => { if (note) note.textContent = text || ''; };

// ---- Signing in
let gis; const google = () => gis ??= new Promise((ok, no) => { const s = el('script', {src: 'https://accounts.google.com/gsi/client', async: true}); s.onload = () => globalThis.google?.accounts?.id ? ok(globalThis.google.accounts.id) : no(Error('Google didn’t load.')); s.onerror = () => no(Error('Google didn’t load. Try again.')); document.head.append(s); }).catch(e => { gis = null; throw e; });
let done = () => {}, set = false;
async function googleButton(host, after) {
  done = after; host.replaceChildren(el('span', {class: 'small'}, 'Loading Google…'));
  try {
    const id = await google();
    if (!set) { set = true; id.initialize({client_id: CLIENT_ID, ux_mode: 'popup', auto_select: false, callback: async r => { try { me = await ask('POST', 'session', {credential: r.credential}); tell(''); done(); } catch (e) { tell(e.message); } }}); }
    host.replaceChildren(); id.renderButton(host, {type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill'});
  } catch (e) { host.replaceChildren(button('Sign in with Google', () => googleButton(host, after), 'btn')); tell(e.message); }
}
/** The bottom of a form: Google's button, or a name and the boxes the first time, then the button itself. */
function finish(label, send, cancel) {
  const box = el('div', {class: 'finish'});
  const draw = () => {
    box.replaceChildren(); const row = el('div', {class: 'row'});
    if (!me.signedIn) { const host = el('div', {class: 'gsi'}); row.append(host); box.append(row); void googleButton(host, () => { draw(); account(); box.querySelector('input,button')?.focus(); }); }
    else {
      let name, ticks = []; if (!me.ready) {
        name = el('input', {type: 'text', maxlength: 30, value: me.name || me.suggested || '', autocomplete: 'nickname', required: true}); ticks = me.ask.map(doc => [doc, el('input', {type: 'checkbox', required: true})]);
        box.append(el('label', {class: 'field'}, 'Public name', name), ...ticks.map(([doc, t]) => el('label', {class: 'tick'}, t, doc === 'terms' ? el('span', {}, 'I’m 18 or over and agree to the ', el('a', {href: '/terms', target: '_blank'}, 'terms')) : el('span', {}, 'I agree to the ', el('a', {href: '/privacy-policy', target: '_blank'}, 'privacy policy')))));
      }
      row.append(el('button', {type: 'submit', class: 'btn'}, label)); box.append(row);
      box.ready = async () => { if (me.ready) return; const open = ticks.find(([, t]) => !t.checked); if (open) { open[1].focus(); throw Error(ticks.length > 1 ? 'Tick both boxes first.' : 'Tick the box first.'); } me = await ask('PUT', 'me', {name: name.value, accept: {terms: TERMS, privacy: PRIVACY}}); account(); draw(); };
    }
    if (cancel) row.append(button('Cancel', cancel));
  };
  draw(); box.send = async () => { if (!me.signedIn) return; await box.ready(); await send(); }; return box;
}
const form = (fields, end) => { const status = el('p', {class: 'small say', role: 'status'}), f = el('form', {class: 'paper', onsubmit: async e => { e.preventDefault(); note = status; tell(''); const b = f.querySelector('[type=submit]'); if (b) b.disabled = true; try { await end.send(); } catch (x) { tell(x.message); } finally { const again = f.querySelector('[type=submit]'); if (again) again.disabled = false; } }}, ...fields, end, status); f.noValidate = true; f.addEventListener('focusin', () => { note = status; }); return f; };
const area = (value, max, label, rows = 6) => el('textarea', {rows, maxlength: max, 'aria-label': label, placeholder: label, value: value || ''});

const bar = el('div', {class: 'who small'});
function account() {
  bar.replaceChildren(); if (!me.signedIn) return;
  bar.append(...[el('span', {}, me.name ? me.name + (me.owner ? ' (owner)' : '') : 'Signed in'), me.ready && button('Rename', async () => { const name = prompt('Public name', me.name); if (name === null) return; me = await ask('PUT', 'me', {name}); account(); await route(); }),
    me.owner && button('Users', () => people()),
    button('Sign out', async () => { await ask('DELETE', 'session'); me = {signedIn: false}; account(); await route(); }),
    me.name && button('Delete my account', async () => { if (!confirm('Take your name, posts and comments off the site for good?')) return; await ask('DELETE', 'me'); me = {signedIn: false}; account(); go('/community'); })].filter(Boolean));
}

// ---- The people who sync, for the owner only
async function people() {
  const {people: list, installs} = await ask('GET', 'people'), day = t => new Date(t).toLocaleDateString(undefined, {dateStyle: 'medium'}), sum = installs.reduce((n, i) => n + i.n, 0);
  root.replaceChildren(bar, back(), el('h2', {}, list.length + (list.length === 1 ? ' user' : ' users')), el('p', {class: 'small'}, 'Installs: ' + sum + (sum ? ' (' + installs.map(i => i.kind + ' ' + i.n).join(', ') + ')' : '') + '. Product news: ' + list.filter(p => p.news).length + '.'),
    el('p', {}, el('a', {class: 'btn', href: '/api/community/people?file', download: 'notebooks-users.csv'}, 'Download list')),
    ...list.slice(0, 500).map(p => el('p', {class: 'small'}, el('b', {}, p.name || 'No name'), ' ' + p.email + ' · joined ' + day(p.joined) + ' · ' + p.devices + (p.devices === 1 ? ' device' : ' devices') + (p.news ? ' · news' : ''))));
}

// ---- The list
let view = {q: '', kind: '', state: ''};
const go = url => { history.pushState(null, '', url); return route(); };
const facts = p => [KINDS[p.kind], p.solved ? el('b', {class: 'ok'}, 'Solved') : p.kind === 'feedback' ? null : 'Open', p.locked && 'Locked', p.hidden && el('b', {}, 'Hidden'), p.by + (p.byOwner ? ' (owner)' : '')];
const line = (parts, ...more) => el('p', {class: 'meta small'}, ...[...parts, ...more].filter(Boolean).flatMap((x, i) => i ? [' · ', x] : [x]));
function chips(name, options) {
  return el('div', {class: 'chips', role: 'group', 'aria-label': name}, ...options.map(([v, t]) => el('button', {type: 'button', 'aria-pressed': String(view[name] === v), onclick: e => { view[name] = v; for (const b of e.currentTarget.parentElement.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); void load(); }}, t)));
}
let list, turn = 0;
async function load(more) {
  const mine = ++turn, q = new URLSearchParams(Object.entries({...view, before: more}).filter(([, v]) => v));
  try {
    const r = await ask('GET', 'posts?' + q); if (mine !== turn) return; if (!more) list.replaceChildren(); else list.querySelector('.more')?.remove();
    for (const p of r.posts) list.append(el('li', {}, el('a', {href: '/community?p=' + p.id, onclick: e => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); void go('/community?p=' + p.id); }}, p.title), line(facts(p), when(p.active), p.replies + (p.replies === 1 ? ' comment' : ' comments'))));
    if (!r.posts.length && !more) list.append(el('li', {class: 'none'}, view.q || view.kind || view.state ? 'Nothing found.' : 'No posts yet. Yours can be the first.'));
    if (r.next) list.append(el('li', {class: 'more'}, button('More', () => load(r.next))));
  } catch (e) { if (mine === turn) list.replaceChildren(el('li', {class: 'none'}, e.message)); }
}
function home() {
  document.title = 'Notebooks community'; const place = el('div'), find = el('input', {type: 'search', placeholder: 'Search', 'aria-label': 'Search the community', value: view.q}); let wait;
  find.oninput = () => { clearTimeout(wait); wait = setTimeout(() => { view.q = find.value.trim(); void load(); }, 250); };
  const fresh = el('button', {type: 'button', class: 'btn', onclick: () => { fresh.hidden = true; place.replaceChildren(editor({}, 'Post', async v => { const {id} = await ask('POST', 'posts', v); await go('/community?p=' + id); }, () => { place.replaceChildren(); fresh.hidden = false; fresh.focus(); })); place.querySelector('input,textarea').focus(); }}, 'New post');
  list = el('ul', {class: 'posts'});
  root.replaceChildren(bar, el('div', {class: 'tools'}, find, fresh), place, el('div', {class: 'sieve'}, chips('kind', [['', 'All'], ['question', 'Questions'], ['issue', 'Issues'], ['feedback', 'Feedback']]), chips('state', [['', 'Any'], ['open', 'Open'], ['solved', 'Solved']])), list);
  return load();
}
function editor(p, label, send, cancel) {
  const name = 'k' + Math.random().toString(36).slice(2), kind = el('div', {class: 'chips', role: 'radiogroup', 'aria-label': 'Type'}, ...Object.entries(KINDS).map(([v, t], i) => el('label', {}, el('input', {type: 'radio', name, value: v, checked: p.kind ? p.kind === v : !i}), el('span', {}, t))));
  const title = el('input', {type: 'text', maxlength: 120, 'aria-label': 'Title', placeholder: 'Title', value: p.title || ''}), body = area(p.body, 8000, 'What happened, or what you’d like');
  return form([kind, title, body], finish(label, () => send({kind: kind.querySelector(':checked').value, title: title.value, body: body.value}), cancel));
}

// ---- One post
async function post(id, focus) {
  let r; try { r = await ask('GET', 'posts/' + id); } catch (e) { root.replaceChildren(bar, back(), el('p', {class: 'none'}, e.message)); return; }
  const p = r.post, path = 'posts/' + p.id, again = () => post(id), change = v => async () => { await ask('PATCH', path, v); await again(); }; document.title = p.title + ' · Notebooks community';
  const status = el('p', {class: 'small say', role: 'status'}), top = el('article', {class: 'post'}, el('h2', {tabindex: -1}, p.title), line(facts(p), when(p.created, p.edited)), prose(p.body));
  const tools = el('div', {class: 'acts'},
    (p.mine || me.owner) && p.kind !== 'feedback' && button(p.solved ? 'Reopen' : 'Mark solved', change({solved: !p.solved})),
    p.mine && (!p.locked || me.owner) && button('Edit', () => { top.replaceWith(editor(p, 'Save', async v => { await ask('PATCH', path, v); await again(); }, again)); }),
    (p.mine || me.owner) && button('Delete', async () => { if (!confirm('Delete this post and its comments for good?')) return; await ask('DELETE', path); await go('/community'); }),
    me.owner && button(p.locked ? 'Unlock' : 'Lock', change({locked: !p.locked})), me.owner && button(p.hidden ? 'Show' : 'Hide', change({hidden: !p.hidden})), me.owner && !p.mine && block({post: p.id}, again));
  if (tools.children.length) top.append(tools);
  const replies = el('ol', {class: 'replies'}, ...r.comments.map(c => {
    const li = el('li', {id: 'c' + c.id}, line([c.by + (c.byOwner ? ' (owner)' : c.byAuthor ? ' (author)' : ''), c.hidden && el('b', {}, 'Hidden')], when(c.created, c.edited)), prose(c.body)), at = 'comments/' + c.id;
    const acts = el('div', {class: 'acts'}, c.mine && (!p.locked || me.owner) && button('Edit', () => { const t = area(c.body, 4000, 'Comment', 4); li.replaceChildren(form([t], finish('Save', async () => { await ask('PATCH', at, {body: t.value}); await again(); }, again))); t.focus(); }),
      (c.mine || me.owner) && button('Delete', async () => { if (!confirm('Delete this comment for good?')) return; await ask('DELETE', at); await again(); }), me.owner && button(c.hidden ? 'Show' : 'Hide', async () => { await ask('PATCH', at, {hidden: !c.hidden}); await again(); }), me.owner && !c.mine && block({comment: c.id}, again));
    if (acts.children.length) li.append(acts); return li;
  }));
  const t = area('', 4000, 'Add a comment', 4);
  root.replaceChildren(bar, back(), top, status, r.comments.length ? replies : '', p.locked && !me.owner ? el('p', {class: 'none'}, 'Locked.') : form([t], finish('Comment', async () => { const {id: made} = await ask('POST', path, {body: t.value}); await post(id); document.getElementById('c' + made)?.scrollIntoView({block: 'center'}); })));
  note = status; if (focus) top.querySelector('h2').focus({preventScroll: true});
}
const block = (v, then) => button('Block author', async () => { if (!confirm('Stop this person from posting?')) return; await ask('POST', 'block', v); tell('Blocked.'); });
const back = () => el('p', {class: 'back'}, el('a', {href: '/community', onclick: e => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); void go('/community'); }}, 'All posts'));

async function route(first) { const p = new URLSearchParams(location.search).get('p'); if (!first) scrollTo(0, 0); return /^\d+$/.test(p || '') ? post(p, !first) : home(); }
addEventListener('popstate', () => void route());
ask('GET', 'me').then(x => { me = x; }, () => {}).then(() => { account(); return route(true); });

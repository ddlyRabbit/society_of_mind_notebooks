// How many copies of the apps are installed. An app says "one more" the first time it starts, and
// never again. What is kept is a number for each day and system, and nothing about who or which copy.
import {SCHEMA} from '../../site-src/community/schema.js';
import {say, tooOften, forgetCounts} from './places.js';
const KINDS = ['android', 'ios', 'mac', 'windows', 'ubuntu'], ROBOTS = [8075, 36459]; // our own tests run in GitHub's and Microsoft's data centres
export async function onRequest({request, env = {}}) {
  if (request.method !== 'POST') return say(405, {error: 'Use the app.'});
  if (!/^application\/json\b/.test(request.headers.get('content-type') || '')) return say(415, {error: 'Send JSON.'});
  const kind = (await request.json().catch(() => null))?.kind; if (!KINDS.includes(kind)) return say(400, {error: 'Update Notebooks.'});
  if (!env.DB) return say(503, {ok: false}); if (ROBOTS.includes(Number(request.cf?.asn)) || await tooOften(request, 'installs').catch(() => false)) return say(200, {ok: true});
  try {
    await env.DB.batch([env.DB.prepare(SCHEMA.find(x => x.includes(' installs '))), env.DB.prepare('INSERT INTO installs (day, kind, n) VALUES (?, ?, 1) ON CONFLICT (day, kind) DO UPDATE SET n = n + 1').bind(new Date().toISOString().slice(0, 10), kind)]);
    forgetCounts(); return say(200, {ok: true});
  } catch { return say(503, {ok: false}); }
}

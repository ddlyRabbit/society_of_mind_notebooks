// What the newest downloads are: version, size and checksum of each file behind the site's fixed
// addresses. scripts/newest-downloads.py writes the list on GitHub, and a browser may not read it
// there itself. Nothing about the visitor is read, sent on or kept.
const LIST = 'https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/notebooks-downloads/versions.json';
/** Only the fields the page shows, and only in the form it expects. */
export function clean(raw) {
  const out = {};
  for (const app of ['android', 'ubuntu', 'mac', 'windows', 'remarkable']) {
    const a = raw?.[app]; if (!a || !/^\d+\.\d+\.\d+$/.test(a.version) || !a.files || typeof a.files !== 'object') continue;
    const files = Object.entries(a.files).filter(([n, f]) => /^Notebooks[\w.-]*$/.test(n) && Number.isSafeInteger(f?.size) && f.size > 0 && /^[0-9a-f]{64}$/.test(f.sha256));
    if (files.length) out[app] = {version: a.version, ...(/^(notebooks|remarkable)-[a-z0-9.-]{1,70}$/.test(a.tag) && {tag: a.tag}), files: Object.fromEntries(files.map(([n, f]) => [n, {size: f.size, sha256: f.sha256}]))};
  }
  return out;
}
export async function onRequestGet() {
  const head = {'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff'};
  try {
    const r = await fetch(LIST, {cf: {cacheTtlByStatus: {'200-299': 300, '300-599': 0}}, signal: AbortSignal.timeout(8000)});
    if (!r.ok) throw Error(String(r.status));
    return new Response(JSON.stringify(clean(await r.json())), {headers: {...head, 'cache-control': 'public, max-age=300'}});
  } catch { return new Response('{}', {status: 502, headers: {...head, 'cache-control': 'no-store'}}); }
}

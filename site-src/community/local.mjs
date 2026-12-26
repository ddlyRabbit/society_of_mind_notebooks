// Runs the finished site with its functions and a local copy of the database, for tests.
// Needs wrangler (npm i wrangler). Google is a stand-in: keys made here, people invented.
import {spawn, execFileSync} from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http'; import {fileURLToPath} from 'node:url'; import {generateKeyPairSync, createSign} from 'node:crypto';
import {CLIENT_ID} from './settings.js';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
export async function start({port = 8799, schema = true, wrangler = process.env.WRANGLER || 'wrangler'} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'community-')), pair = generateKeyPairSync('rsa', {modulusLength: 2048}), stranger = generateKeyPairSync('rsa', {modulusLength: 2048}), jwk = {...pair.publicKey.export({format: 'jwk'}), kid: 'k1', alg: 'RS256', use: 'sig'};
  for (const f of ['site', 'functions']) fs.cpSync(path.join(root, f), path.join(dir, f), {recursive: true});
  fs.mkdirSync(path.join(dir, 'site-src/community'), {recursive: true}); for (const f of ['settings.js', 'schema.sql']) fs.copyFileSync(path.join(root, 'site-src/community', f), path.join(dir, 'site-src/community', f));
  const keys = http.createServer((q, a) => a.writeHead(200, {'content-type': 'application/json', 'cache-control': 'max-age=3600'}).end(JSON.stringify({keys: [jwk]}))); await new Promise(ok => keys.listen(port + 1, '127.0.0.1', ok));
  fs.writeFileSync(path.join(dir, 'wrangler.toml'), `name = "local"\ncompatibility_date = "2026-01-01"\npages_build_output_dir = "site"\n[vars]\nTEST_GOOGLE_KEYS = "http://127.0.0.1:${port + 1}/"\nOWNER_EMAIL = "owner@example.test"\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "community"\ndatabase_id = "local"\n`);
  const env = {...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1'};
  const sql = (...a) => execFileSync(wrangler, ['d1', 'execute', 'community', '--local', '--json', ...a], {cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
  if (schema) { sql('--file', 'site-src/community/schema.sql'); sql('--file', 'site-src/community/schema.sql'); }
  const p = spawn(wrangler, ['pages', 'dev', '--port', String(port), '--ip', '127.0.0.1'], {cwd: dir, env, detached: true}); let said = ''; p.stdout.on('data', d => said += d); p.stderr.on('data', d => said += d);
  const url = 'http://127.0.0.1:' + port; for (let i = 0; ; i++) { try { await fetch(url + '/api/community/me'); break; } catch { if (i > 120) throw Error('wrangler did not start\n' + said); await new Promise(r => setTimeout(r, 500)); } }
  const b64 = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
  /** A token like Google's. Pass changes to make a bad one. */
  const token = (person, changes = {}, head = {}, key = pair.privateKey) => { const now = Math.floor(Date.now() / 1000), t = b64({alg: 'RS256', kid: 'k1', typ: 'JWT', ...head}) + '.' + b64({iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: person.sub, email: person.email, email_verified: true, given_name: person.name, name: person.name + ' Test', iat: now, exp: now + 3600, ...changes}); return t + '.' + createSign('RSA-SHA256').update(t).sign(key).toString('base64url'); };
  return {url, token, stranger: stranger.privateKey, sql: s => JSON.parse(sql('--command', s))[0].results, log: () => said, stop() { try { process.kill(-p.pid); } catch {} keys.close(); }};
}
export const PEOPLE = {asha: {sub: '100000000000000000001', email: 'asha@example.test', name: 'Asha'}, bilal: {sub: '100000000000000000002', email: 'bilal@example.test', name: 'Bilal'}, owner: {sub: '100000000000000000009', email: 'owner@example.test', name: 'Olive'}};

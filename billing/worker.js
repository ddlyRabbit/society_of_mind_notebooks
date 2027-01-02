// A separate Worker, never a Pages route. Nothing in the public app imports it.
import DodoPayments from 'dodopayments';
import {person} from '../functions/api/people.js';
import {CLIENT_ID} from '../site-src/community/settings.js';
import {billing, prices, Problem} from './service.js';
import {page, script} from './page.js';

const headers = {
  'cache-control':'private, no-store', 'x-robots-tag':'noindex, nofollow',
  'referrer-policy':'no-referrer', 'x-content-type-options':'nosniff',
  'content-security-policy':"default-src 'none'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'unsafe-inline' https://accounts.google.com; frame-src https://accounts.google.com; connect-src 'self' https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'"
};
const json = (data,status=200) => Response.json(data,{status,headers});

function enabled(url, env) {
  // Even a configured deployment cannot serve the UI on a public hostname.
  // A separate HTTPS callback may forward just Dodo's signed notifications.
  const local = ['127.0.0.1','localhost','[::1]'].includes(url.hostname) &&
    url.origin === env.TEST_ORIGIN;
  const callback = url.protocol === 'https:' && url.origin === env.WEBHOOK_ORIGIN &&
    url.pathname === '/webhook' && url.hostname !== 'notebooks.societyofmind.co';
  return env.BILLING_MODE === 'test_mode' && (local || callback) &&
    env.SANDBOX_DB && env.TESTERS && env.BUSINESS_ID &&
    env.QUARTERLY_ID && env.LIFETIME_ID && env.QUARTERLY_ID !== env.LIFETIME_ID &&
    env.DODO_PAYMENTS_API_KEY?.startsWith('dodo_test_') && env.DODO_PAYMENTS_WEBHOOK_KEY;
}

export async function handle(request, env, go=fetch, now=Date.now()) {
  const url = new URL(request.url);
  if (!enabled(url,env)) return json({},404);
  const path = url.pathname;
  if (request.method === 'GET' && (path === '/' || path === '/app.js')) {
    const html = path === '/';
    return new Response(html ? page(CLIENT_ID) : script, {
      headers:{...headers,'content-type':(html?'text/html':'text/javascript')+'; charset=utf-8'}
    });
  }
  if (request.method !== 'POST') return json({},404);
  try {
    const client = new DodoPayments({
      environment:'test_mode',baseURL:null,bearerToken:env.DODO_PAYMENTS_API_KEY,
      webhookKey:env.DODO_PAYMENTS_WEBHOOK_KEY,fetch:go,maxRetries:0,timeout:10000
    });
    const service = billing(env,client,now);
    if (path === '/webhook') {
      await service.webhook(request);
      return json({ok:true});
    }
    if (request.headers.get('origin') !== url.origin ||
        !/^application\/json\b/.test(request.headers.get('content-type'))) return json({},403);
    const body = await request.json().catch(()=>null);
    if (!body?.pass) return json({error:'Sign in to the sandbox.'},401);
    let user;
    try { user = await person(go,body.pass); }
    catch (e) { return json({error:'Please sign in again.'},e.status === 401 ? 401 : 503); }
    if (!user.email || !env.TESTERS.toLowerCase().split(',').map(s=>s.trim()).includes(user.email))
      return json({error:'This account is not a sandbox tester.'},403);
    const result = await service.action(user,path,body.plan);
    return json(path === '/status' || path === '/trial' ? {...result,prices,email:user.email} : result);
  } catch (error) {
    if (error instanceof Problem) return json({error:error.message},error.status);
    return json({error:'Could not confirm billing status. Please retry.'},503);
  }
}

// Do not pass the Worker's execution context as the HTTP transport.
export default {fetch:(request,env)=>handle(request,env)};

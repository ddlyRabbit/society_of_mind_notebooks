export const page = id => `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Notebooks · Test checkout</title>
<style>
[hidden]{display:none!important}*{box-sizing:border-box}body{margin:0;background:#fff5e8;color:#201d2b;font:17px/1.55 system-ui,sans-serif}
main{max-width:44rem;margin:7vh auto;padding:24px}h1{font-size:clamp(32px,6vw,50px);line-height:1.1;letter-spacing:-.04em}
strong{background:#ffdb6a;padding:6px 12px;border-radius:9px}section{padding:22px;border-radius:18px;background:white}
button{background:#51408e;color:white;border:0;border-radius:12px;padding:14px 18px;font:inherit;font-weight:600;margin:5px 5px 5px 0;cursor:pointer}
button:disabled{opacity:.6}p{overflow-wrap:anywhere}#plans button{display:block;width:100%;text-align:left}
</style><main data-client="${id}"><strong>Sandbox · Test payments only</strong>
<h1>Notebooks sync</h1><p>Use a test Google account. No real charges or changes to your notebooks.</p>
<button id="login">Connect Google Drive</button>
<p role="status" id="notice"></p>
<section hidden id="account">
<p id="status"></p><button id="refresh">Refresh access</button><button id="portal">Manage subscription</button>
<button id="purchase" aria-expanded="false" aria-controls="plans">Purchase</button>
<div hidden id="plans">
<p>India prices apply to Indian billing addresses. Confirm your currency and total at checkout. Use test payment details only.</p>
<button id="trial">Try one month free · No automatic charge</button>
<button id="quarterly"></button><button id="lifetime"></button>
</div></section></main>
<script src="https://accounts.google.com/gsi/client"></script><script src="/app.js"></script></html>`;

export const script = String.raw`'use strict';
  const el = id => document.getElementById(id);
  // Never act on provider return parameters or keep the Drive pass on disk.
  history.replaceState(null,'','/');
  let pass;
  function show(result) {
    const {access,expires,prices,order,plan} = result;
    el('notice').textContent = result.email;
    el('account').hidden = false;
    el('status').textContent = 'Sync access: ' + access +
      (expires ? ' until ' + new Date(expires).toLocaleDateString() : '') +
      (order ? ' · Order: ' + order : '');
    el('portal').hidden = !result.portal;
    el('purchase').hidden = !!order && order !== 'pending';
    el('plans').hidden = true;
    el('purchase').setAttribute('aria-expanded','false');
    el('trial').hidden = !result.canTry || !!order;
    for (const key of ['quarterly','lifetime']) {
      const {USD,INR} = prices[key];
      el(key).hidden = !!order && key !== plan;
      el(key).textContent = (order ? 'Resume · ' : '') +
        (key === 'quarterly' ? 'Every three months' : 'Perpetual licence') +
        ' · ₹' + (INR/100).toLocaleString('en-IN') + ' / $' + (USD/100).toFixed(2);
    }
  }
  async function send(path,plan) {
    const buttons = document.querySelectorAll('button');
    for (const b of buttons) b.disabled = true;
    try {
      const response = await fetch(path,{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({pass,plan})});
      const result = await response.json();
      if (!response.ok) {
        if ([401,403].includes(response.status)) el('account').hidden = true;
        el('notice').textContent = result.error || 'Try again.';
      } else if (result.url) location.assign(result.url);
      else show(result);
    } catch { el('notice').textContent = 'No answer. Refresh to try again.'; }
    finally { for (const b of buttons) b.disabled = false; }
  }
  el('login').onclick = () => {
    el('account').hidden = true;
    if (!window.google?.accounts?.oauth2) {
      el('notice').textContent = 'Google sign-in is unavailable.'; return;
    }
    google.accounts.oauth2.initTokenClient({
      client_id:document.querySelector('main').dataset.client,
      scope:'https://www.googleapis.com/auth/drive.file',
      callback:result=>{
        pass = result.access_token;
        if (pass) send('/status');
        else el('notice').textContent = 'Sign-in cancelled.';
      }
    }).requestAccessToken();
  };
  el('purchase').onclick = () => {
    el('plans').hidden = !el('plans').hidden;
    el('purchase').setAttribute('aria-expanded',String(!el('plans').hidden));
  };
  el('refresh').onclick = () => send('/status');
  for (const key of ['trial','portal']) el(key).onclick = () => send('/'+key);
  for (const key of ['quarterly','lifetime']) el(key).onclick = () => send('/checkout',key);
`;

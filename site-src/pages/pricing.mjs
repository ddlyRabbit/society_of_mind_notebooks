export const meta={title:'Notebooks pricing: sync free for life for the first 500',description:'Free without sync. The first 500 signups get sync free for life. After that it is monthly or one payment.'};
export const body=({money,facts,PLACES,WHY,either})=>`
<section class="sheet pagehead"><div class="wrap"><h1>${either(`First ${PLACES} signups: sync free for life`,'Free without sync')}</h1><!--live--><p class="live"><span data-live="signups">0</span> of ${PLACES} signed up. <span data-live="left">${PLACES}</span> left.</p><!--/live--></div></section>
<section class="band flush"><div class="wrap"><div class="price three">
<div class="a"><h2>Without sync</h2><p class="amount">Free</p><p>Forever.</p></div>
${either(`<div class="b"><p class="tag">First ${PLACES}</p><h2>Sync</h2><p class="amount">Free</p><p>For life. Connect Google Drive to sign up.</p></div>`,`<div class="b"><h2>Sync</h2><p class="amount">Full</p><p>All ${PLACES} free places are taken.</p></div>`)}
<div class="a"><h2>After that</h2><p class="amount">${money('month')}<small>a month</small></p><p>Or ${money('once')} once. 3 months free first.</p><p class="small">Opens later. Signups pause until then.</p></div></div></div></section>
<section class="band"><div class="wrap"><div class="facts">
<div><h3>Why ${PLACES}?</h3><p>${WHY}</p></div>
<div><h3>No storage to buy</h3><p>Sync uses your own Google Drive.</p></div>
<div><h3>Always yours</h3><p>Stop paying, keep your notes.</p></div></div></div></section>
<section class="band tint"><div class="wrap close"><h2>Get it</h2><div class="row"><a class="btn" href="/download">Downloads</a>${facts.web==='open'?'<a class="btn line" href="/app/">Open web app</a>':''}</div></div></section>`;

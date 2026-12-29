export const meta={title:'Notebooks pricing: sync free for life for the first 500',description:'Free without sync. The first 500 signups get sync free for life. After that it is monthly or one payment.'};
export const body=({money,facts,PLACES,WHY})=>`
<section class="sheet pagehead"><div class="wrap"><h1>${PLACES?`First ${PLACES} signups: sync free for life`:'Free without sync'}</h1></div></section>
<section class="band flush"><div class="wrap"><div class="price three">
<div class="a"><h2>Without sync</h2><p class="amount">Free</p><p>Forever.</p></div>
${PLACES?`<div class="b"><p class="tag">First ${PLACES}</p><h2>Sync</h2><p class="amount">Free</p><p>For life. Connect Google Drive to sign up.</p><p class="small">Open until this page says it’s full. <a href="/terms#perpetual">Conditions</a></p></div>
<div class="a"><h2>After that</h2><p class="amount">${money('month')}<small>a month</small></p><p>Or ${money('once')} once. 3 months free first.</p></div>`
:`<div class="b"><h2>Sync, for good</h2><p class="amount">${money('once')}<small>once</small></p><p>The free places are taken.</p><p class="small"><a href="/terms#perpetual">Conditions</a></p></div>
<div class="a"><h2>Sync, monthly</h2><p class="amount">${money('month')}<small>a month</small></p><p>3 months free first.</p></div>`}</div></div></section>
<section class="band"><div class="wrap"><div class="facts">
${PLACES?`<div><h3>Why ${PLACES}?</h3><p>${WHY}</p></div>`:''}
<div><h3>No storage to buy</h3><p>Sync uses your own Google Drive.</p></div>
<div><h3>Always yours</h3><p>Stop paying, keep your notes.</p></div></div></div></section>
<section class="band tint"><div class="wrap close"><h2>Get it</h2><div class="row"><a class="btn" href="/download">Downloads</a>${facts.web==='open'?'<a class="btn line" href="/app/">Open web app</a>':''}</div></div></section>`;

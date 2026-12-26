export const meta={title:'Notebooks pricing: free forever without sync',description:'Free for good without sync. Sync between your devices is free for three months, then monthly or one payment for a perpetual licence.'};
export const body=({money,facts,releases})=>`
<section class="sheet pagehead"><div class="wrap"><h1>Free forever without sync</h1><p class="lede">Sync is free for three months.</p></div></section>
<section class="band flush"><div class="wrap"><div class="price three">
<div class="a"><h2>Without sync</h2><p class="amount">Free</p><p><strong>Free forever without cross-platform sync.</strong> Every feature, no account, no time limit.</p></div>
<div class="b"><p class="tag">Pay once</p><h2>Perpetual licence</h2><p class="amount">${money('once')}<small>one time</small></p><p>Sync on all your devices.</p><p class="small">Lasts for as long as we offer Notebooks, your platform stays practical to support, and Google Drive lets apps like ours connect. <a href="/terms#perpetual">In full</a></p></div>
<div class="a"><h2>Monthly sync</h2><p class="amount">${money('month')}<small>a month</small></p><p>After three free months. Stop any time and keep the free app.</p></div></div>
<p class="gap">Payments aren’t open yet, so nobody is charged.${facts.driveLater?' '+facts.driveLater:''}</p></div></section>
<section class="band"><div class="wrap"><div class="facts">
<div><h3>No storage to buy</h3><p>Sync uses your own Google Drive.</p></div>
<div><h3>No AI bill</h3><p>The models run on your device.</p></div>
<div><h3>Always yours</h3><p>Without paying, everything still opens, edits and exports.</p></div></div></div></section>
<section class="band night"><div class="wrap close"><h2>${facts.android?'Start on Ubuntu or Android':'Start on Ubuntu'+(facts.web==='open'?' or in your browser':'')}</h2><div class="row"><a class="btn" href="/download">Downloads</a>${facts.web==='open'?'<a class="btn line" href="/app/">Open web app</a>':''}</div></div></section>`;

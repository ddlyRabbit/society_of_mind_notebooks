export const meta={title:'Notebooks pricing: free forever without sync',description:'Write, record and export for free, for good. Sync between your devices is free for three months, then monthly or one payment for a perpetual licence.'};
export const body=({money,facts,releases})=>`
<section class="sheet pagehead"><div class="wrap"><h1>Free forever without sync</h1><p class="lede">Pay only if you want your notebooks to follow you between devices. Even that is free for the first three months.</p></div></section>
<section class="band flush"><div class="wrap"><div class="price three">
<div class="a"><h2>Without sync</h2><p class="amount">Free</p><p><strong>Free forever, without cross-platform sync.</strong> Ink, text, PDFs, handwriting to text, meetings, search and export. No account and no time limit.</p></div>
<div class="b"><p class="tag">Pay once, keep it for good</p><h2>Perpetual licence</h2><p class="amount">${money('once')}<small>one time</small></p><p>Sync on all your devices, for good. It costs about the same as fifteen months of paying monthly, and then you never pay again.</p></div>
<div class="a"><h2>Monthly sync</h2><p class="amount">${money('month')}<small>a month</small></p><p>Starts after three free months of sync. Stop whenever you like.</p></div></div>
<p class="gap"><strong>Payments aren’t open yet.</strong> There is nothing to buy today, and nobody is charged.</p></div></section>
<section class="band"><div class="wrap"><div class="facts">
<div><h3>What sync is</h3><p>Your notebooks, PDFs and recordings on every device you use, through your own Google Drive.${facts.driveLater?' '+facts.driveLater:''}</p></div>
<div><h3>No storage to buy</h3><p>Sync uses the space in your own Google account. We don’t sell storage.</p></div>
<div><h3>No AI bill</h3><p>The models run on your device, so there are no credits to run out of and no minutes to count.</p></div>
<div><h3>If you stop paying for sync</h3><p>You keep the free app. Everything still opens, you can still write, and everything still exports.</p></div></div></div></section>
<section class="band night"><div class="wrap close"><h2>${facts.android?'Start on Ubuntu or Android':'Start on Ubuntu'+(facts.web==='open'?' or in your browser':'')}</h2><div class="row"><a class="btn" href="/download">Downloads</a>${facts.web==='open'?'<a class="btn line" href="/app/">Open web app</a>':''}</div></div></section>`;

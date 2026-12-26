export const meta={title:'Notebooks pricing: three months free, then monthly or once',description:'Three months free. Then $0.99 a month, or $29.99 once. In India, ₹49 a month or ₹1,500 once. Your notes always open and export.'};
export const body=({money})=>`
<section class="sheet pagehead"><div class="wrap"><h1>Three months free</h1><p class="lede">Use all of it first. Then pay by the month, or pay once and be done.</p>
<div class="row"><fieldset class="cur"><legend class="vh">Show prices for</legend><label><input type="radio" name="cur" value="us" checked><span>US dollars</span></label><label><input type="radio" name="cur" value="in"><span>India, rupees</span></label></fieldset></div></div></section>
<section class="band flush"><div class="wrap"><div class="price">
<div class="a"><h2>Monthly</h2><p class="amount">${money('$0.99','₹49')}<small>a month</small></p><p>Starts after the free months. Stop whenever you like.</p></div>
<div class="b"><h2>Once</h2><p class="amount">${money('$29.99','₹1,500')}<small>one time</small></p><p>One payment and Notebooks is yours to keep using. It costs the same as about two and a half years of paying monthly.</p></div></div>
<p class="small gap">You can’t pay yet, and you don’t need to. Payments open after the first release.</p></div></section>
<section class="band"><div class="wrap"><div class="facts">
<div><h3>Everything is included</h3><p>Ink, text, PDFs, handwriting to text, meetings, search and sync. Both prices get the same app.</p></div>
<div><h3>No AI bill</h3><p>The models run on your device, so there are no credits to run out of and no minutes to count.</p></div>
<div><h3>If you stop paying</h3><p>The notebook becomes read-only. Everything still opens, and everything still exports.</p></div>
<div><h3>Your Drive is yours</h3><p>Sync uses the space in your own Google account. We don’t sell storage.</p></div></div></div></section>
<section class="band night"><div class="wrap close"><h2>Start on Ubuntu or Android</h2><a class="btn" href="/download">Downloads</a></div></section>`;

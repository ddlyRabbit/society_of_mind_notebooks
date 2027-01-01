import {availability} from '../spots.js';
export const meta={title:'Sign Up for Notebooks',description:'Use Notebooks free forever without sync. Sync is free for the first 500 people who connect Google Drive.'};
export const body=({facts,PLACES})=>`
<section class="sheet pagehead"><div class="wrap"><h1>Sign Up</h1></div></section>
<section class="band flush"><div class="wrap"><div class="signup">
<div><h2>Without sync</h2><p class="free">Free forever</p><p>Keep your notes on this device. No account needed.</p></div>
<div class="sync"><h2>With sync</h2><p class="free">Free forever</p>
<p>Sync is available only to the first ${PLACES} users. <span data-live="invite">${availability(0,PLACES).invite}</span></p>
<p class="live" role="status"><span data-live="spots"></span></p></div>
</div>
<div class="close gap2"><p>Sync uses your own Google Drive and works on up to ten devices per account.</p>
<div class="row"><a class="btn" href="/download">Download Notebooks</a>${facts.web==='open'?'<a class="btn line" href="/app/">Open web app</a>':''}</div></div></div></section>`;

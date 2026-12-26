export const meta={title:'Download Notebooks for Ubuntu, or open it in a browser',description:'Get Notebooks for Ubuntu or use the web app. Android, iPhone, iPad, Mac and reMarkable are coming.'};
export const body=({facts,release,check,file,releases,anyOut,win,esc})=>`
<section class="sheet pagehead"><canvas class="ink" data-ink="nib" aria-hidden="true"></canvas><div class="wrap"><h1>Downloads</h1><p class="lede">Free forever without sync.</p></div></section>
<section class="band"><div class="wrap plat">
<article id="ubuntu"><h2>Ubuntu</h2><div><p>24.04 or later, 64-bit Intel or AMD. Meetings need 5 GB of memory for transcripts and 12 GB for summaries.${facts.drive.ubuntu?'':' Google Drive sync comes in the next update.'}</p>
<pre tabindex="0"><code>sudo apt install ./${esc(file('ubuntu'))}</code></pre>${check('ubuntu')}</div><div>${release('ubuntu')}</div></article>
<article id="android"><h2>Android</h2><div><p>7.0 or later.${!facts.android?'':facts.androidMeetings?` Transcripts need Android 8 and ${facts.androidRecordGB} GB of memory. Summaries and handwriting to text need ${facts.androidMemoryGB} GB.`:` Handwriting to text needs ${facts.androidMemoryGB} GB of memory.`}</p>${check('android')}</div><div>${release('android')}</div></article>
<article id="ios"><h2>iPhone and iPad</h2><div>${releases.ios.note?`<p>${esc(releases.ios.note)}</p>`:'<p>With Apple Pencil.</p>'}</div><div>${release('ios')}</div></article>
<article id="web"><h2>Web app</h2><div><p>Chrome, Edge, Firefox and Safari, with your Google account. Write, paste PDF links and record to your own Drive. ${facts.syncApp?'Transcripts, summaries and handwriting to text are in the installed apps.':'No AI here. The next Ubuntu update writes transcripts and summaries from your Drive.'}</p></div><div>${facts.web==='open'?'<a class="btn" href="/app/">Open web app</a>':'<p class="state">Coming soon</p>'}</div></article>
<article id="mac"><h2>Mac</h2><div><p>With transcripts and summaries on your Mac.</p></div><div><p class="state">Coming soon</p></div></article>
<article id="remarkable"><h2>reMarkable</h2><div><p>The paper tablet.</p></div><div><p class="state">Coming soon</p></div></article>
<article id="windows"><h2>Windows</h2><div><p>${facts.web==='open'?'Use the web app for now.':'After the Mac.'}</p></div><div><p class="state">Coming later</p></div></article>
</div></section>`;

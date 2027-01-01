import {sending} from '../send.mjs';
export const meta={title:'Notebooks: handwritten notes, PDFs and AI meeting notes',share:'Notebooks: one long notebook that stays yours',description:'A private notes app for Windows, Mac, Ubuntu, Android, reMarkable and the web. Write by hand, mark up PDFs and turn meetings into notes, offline on your own device.'};
export const body=({windows,SOURCE,duo,computer,store,facts,releases,pic,win,film,show,remarkableReel,films,money,PLACES,either,later,anyOut})=>`
<section class="hero sheet"><canvas id="pad" aria-hidden="true"></canvas><div class="wrap">
<div class="say"><h1>One long notebook that stays yours</h1>
<p class="lede">Write by hand, type, mark up PDFs and turn meetings into notes. Synced through your own Google Drive.</p>
<div class="row"><a class="btn" href="#inside">See what it does</a><a class="btn line" href="/download">${releases.android.state==='out'?'Download':anyOut?'Download for Ubuntu':'Ubuntu and Android'}</a>${facts.web==='open'?'<a class="btn line" href="/app/">Open web app</a>':''}</div></div>
<div class="art"></div></div>
<div class="pens" role="group" aria-label="Try the pen on this page"><button type="button" data-pen="pen" data-c="ink" class="dot c-ink" aria-label="Dark pen" hidden></button><button type="button" data-pen="pen" data-c="plum" class="dot c-plum" aria-label="Purple pen" hidden></button><button type="button" data-pen="marker" data-c="mark" class="dot c-mark" aria-label="Yellow marker" hidden></button><button type="button" data-pen="undo" hidden>Undo</button><button type="button" data-pen="clear" hidden>Clear</button><button type="button" id="write" aria-pressed="false">Pick up the pen</button></div>
</section>

<section class="long" id="inside"><div class="pin"><div class="wrap two">
<div class="stack"><h2>The page never ends</h2><p class="lede">Every heading joins the Contents at the top.</p>
<ol class="toc" aria-label="Contents of the notebook shown"><li data-n="1" data-at=".085">How it works</li><li data-n="2" data-at=".31">Parts</li><li data-n="3" data-at=".40">This weekend</li><li data-n="4" data-at=".50">First light</li><li data-n="5" data-at=".80">Second night</li></ol></div>
<div class="win"><div class="reel" tabindex="0" role="region" aria-label="A whole notebook you can scroll">${pic('long','A long ruled notebook called Backyard telescope: contents, a hand-drawn diagram of light in a telescope, a table of parts, a to-do list and a sketch of the Moon','(max-width:1000px) 92vw, 760px')}</div></div>
</div></div></section>

<section class="band tint"><div class="wrap"><div class="head"><h2>Ink, type, tables and photos on one page</h2><p class="lede">Three tabs hold every tool.</p></div>
<div class="tabs" role="tablist" aria-label="Tools"><button role="tab" id="t1" aria-controls="p1">Draw</button><button role="tab" id="t2" aria-controls="p2">Insert</button><button role="tab" id="t3" aria-controls="p3">Page</button></div>
<div class="panel" role="tabpanel" id="p1" aria-labelledby="t1"><p>Pen, marker, eraser and lasso.</p>${film('film-write','A sentence and a small Moon being written with the pen in the app')}</div>
<div class="panel" role="tabpanel" id="p2" aria-labelledby="t2"><p>Text, headings, lists, to-dos, tables, pictures, meetings.</p>${film('film-insert','A heading, a to-do list, a table and a picture being added to a page')}</div>
<div class="panel" role="tabpanel" id="p3" aria-labelledby="t3"><p>Plain, ruled, squared or dotted paper. Find, zoom, export.</p>${film('film-page','The paper under a page changing from ruled to squared, dotted and plain, the lines moving apart, and Find jumping to a word')}</div></div></section>

<section class="band"><div class="wrap two flip">
<div class="stack"><h2>Rough hand in, neat text out</h2><p class="lede">Your handwriting becomes text you can edit and search. Undo brings the ink back.</p></div>
<div class="win"><div class="ba">${pic('desk-ink-before','Three lines in hurried handwriting about things to pack','(max-width:1000px) 92vw, 780px')}<div class="after">${pic('desk-ink-after','The same three lines as neat text','(max-width:1000px) 92vw, 780px')}</div><input type="range" min="0" max="100" value="50" aria-label="Compare the handwriting with the text"><span class="bar"></span></div></div></div></section>

<section class="band tint"><div class="wrap"><div class="head"><h2>Press Record. Leave with notes.</h2><p class="lede">Transcript and summary, written on your own ${facts.androidMeetings?'device':'computer'}. No bot joins.</p></div>
${show('film-meeting','The app recording a meeting, then writing its transcript and summary',[[films.meeting.at[1],'Press Record','It starts at once.'],[films.meeting.at[2],'Press Stop','Transcript and summary write themselves.'],[films.meeting.at[3],'Read it on the page','Your own notes above and below.']])}</div></section>

<section class="band" id="paste"><div class="wrap"><div class="head"><h2>Paste a link. Keep the paper.</h2><p class="lede">Any public PDF or web page, saved as a PDF you can write on.</p></div>
${show('film-link','A link to an arXiv paper pasted into the library, saved as a PDF, opened and marked up with a pen',[[films.link.at[0],'Paste the link','A PDF or a web page.'],[films.link.at[1],'Press Import','It lands in your folder.'],[films.link.at[3],'Write on it','The original never changes.']])}</div></section>

<section class="band tint"><div class="wrap"><div class="head"><h2>All your notes and PDFs in one library</h2></div><div class="gallery">
<figure class="big">${win('desk-library','The library open beside a notebook, with folders on the left and notebooks and PDFs on the right','(max-width:1320px) 90vw, 1200px')}<figcaption><h3>A library you can hold in your head</h3><p>Drag to sort. Bring in your Obsidian notes, folders and all.</p></figcaption></figure>
<figure>${win('desk-pdf','A PDF handout about the Moon with a yellow highlight and a handwritten note','(max-width:760px) 90vw, 580px')}<figcaption><h3>Write straight on PDFs</h3><p>The original stays as it was.</p></figcaption></figure>
<figure>${win('desk-search','The word mirror typed in search, with one notebook found and the matching text shown','(max-width:760px) 90vw, 580px')}<figcaption><h3>Find the word, not the file</h3><p>Searches typed notes, tables and PDFs.</p></figcaption></figure>
</div>
${sending({macCopies:facts.macCopies,android:releases.android.state==='out'})}</div></section>

<section class="band" id="screens"><div class="wrap"><div class="head"><h2>The same notebook on every screen</h2><p class="lede">${facts.android?(windows('file')||windows('exe')?'Windows, ':'')+'Ubuntu, Mac, Android phones and tablets, reMarkable and any browser. iPhone and iPad are coming.':'Ubuntu, reMarkable and any browser. Android phones and tablets, iPhone, iPad and Mac are coming.'}</p></div>
${facts.sync?show('film-sync','A line written by hand on a phone appears on a laptop, and a line typed on the laptop appears on the phone',[[films.sync.at[0],'Write on one','Saved there first, even offline.'],[films.sync.at[1],'It goes to your Drive','Not a server of ours.'],[films.sync.at[2],'It’s on the other','Ink, text, PDFs, recordings.']]):''}
<div class="trio gap2"><figure>${win('desk-notebook','The notebook on an Ubuntu computer','(max-width:760px) 90vw, 700px')}<figcaption><h3>Computer</h3><div class="row">${computer()}${facts.web==='open'?'<a class="btn line" href="/app/">Open web app</a>':''}</div></figcaption></figure>
<figure>${duo('tablet-notebook-top','phone-notebook-top','The same notebook on an iPad and an iPhone')}<figcaption><h3>iPhone and iPad</h3><div class="row">${store('ios')}</div></figcaption></figure>
<figure>${duo('tablet-moon-38','phone-notebook-b','The same notebook on an Android tablet and an Android phone')}<figcaption><h3>Android phones and tablets</h3><div class="row">${store('android')}</div></figcaption></figure></div>
<div class="slate" id="remarkable"><div class="head"><h2>Now on reMarkable</h2><p class="lede">For reMarkable 1 and 2, in sync with everything else.</p></div>
${remarkableReel()}</div></div></section>

<section class="band tint"><div class="wrap"><div class="head"><h2>We don’t have your notes</h2><p class="lede">They live on your device${facts.sync?', and in your own Google Drive if you sync':''}. No server of ours.</p></div>
<div class="map"><div class="box"><h3>Your device</h3><ul><li>Handwriting</li><li>Typed notes</li><li>PDFs</li><li>Recordings</li><li>Transcripts</li><li>Search index</li><li>AI models</li></ul></div><div class="lane" aria-hidden="true"></div><div class="box"><h3>Your Google Drive</h3><p>${facts.sync?'Optional.':'Coming later, and optional.'} The app sees only the files it made or you opened with it.</p></div></div>
<div class="row gap"><a class="btn" href="/privacy">What leaves your device, and when</a></div></div></section>

<section class="band" id="source"><div class="wrap close"><h2>Notebooks is open source</h2><p class="lede">${facts.prices?'':'Every feature, sync included. '}Help us improve it, or fork it, change it and run your own.</p><div class="row"><a class="btn" href="${SOURCE}">Source code on GitHub</a><a class="btn line" href="${SOURCE}/blob/main/CONTRIBUTING.md">How to help</a></div><p class="small">Under the <a href="${SOURCE}/blob/main/LICENSE">AGPL</a>. Share your changes under it too.</p></div></section>

${facts.prices?`<section class="band" id="price"><div class="wrap close"><h2>${either(`First ${PLACES} signups: sync free for life`,'Free without sync')}</h2><p class="lede">${either(`Then ${later()}.`,`All ${PLACES} free sync places are taken.`)}</p><!--live--><p class="live"><span data-live="signups">0</span> of ${PLACES} signed up. <span data-live="left">${PLACES}</span> left.</p><!--/live--><div class="row"><a class="btn" href="/pricing">See pricing</a></div></div></section>`:''}


<section class="band tint" id="try"><div class="wrap close"><h2>Try it</h2><p class="lede">Like it? Bring all your Obsidian notes along.</p><div class="row">${facts.web==='open'?'<a class="btn" href="/app/">Open web app</a><a class="btn line" href="/download">Downloads</a>':'<a class="btn" href="/download">Downloads</a>'}</div><!--live--><p class="live">Installs so far: <span data-live="installs">0</span></p><!--/live--></div></section>`;

export const meta={title:'Notebooks: one long notebook that stays yours',description:'Write by hand, type, mark up PDFs and turn meetings into notes. Notebooks works offline and keeps everything on your own device.',
 ld:{'@context':'https://schema.org','@type':'SoftwareApplication',name:'Notebooks',applicationCategory:'ProductivityApplication',operatingSystem:'Ubuntu, Android',url:'https://notebooks.societyofmind.co/',publisher:{'@type':'Organization',name:'Society of Mind',url:'https://societyofmind.co'}}};
export const body=({facts,pic,win,film,meeting,money,anyOut})=>`
<section class="hero sheet"><canvas id="pad" aria-hidden="true"></canvas><div class="wrap">
<div class="say"><h1>One long notebook that stays yours</h1>
<p class="lede">Write by hand, type, mark up PDFs, and record meetings that turn into notes. It works offline, and it all lives on your own device.</p>
<div class="row"><a class="btn" href="/features">See what it does</a><a class="btn line" href="/download">${anyOut?'Download':'Ubuntu and Android'}</a></div></div>
<div class="art"></div></div>
<div class="pens" role="group" aria-label="Try the pen on this page"><button type="button" data-pen="pen" data-c="ink" class="dot c-ink" aria-label="Dark pen" hidden></button><button type="button" data-pen="pen" data-c="plum" class="dot c-plum" aria-label="Purple pen" hidden></button><button type="button" data-pen="marker" data-c="mark" class="dot c-mark" aria-label="Yellow marker" hidden></button><button type="button" data-pen="undo" hidden>Undo</button><button type="button" data-pen="clear" hidden>Clear</button><button type="button" id="write" aria-pressed="false">Pick up the pen</button></div>
</section>

<section class="long"><div class="pin"><div class="wrap two">
<div class="stack"><h2>The page never ends</h2><p class="lede">Keep writing and keep scrolling. Every heading joins the Contents at the top, so a month of notes is still one click deep.</p>
<ol class="toc" aria-label="Contents of the notebook shown"><li data-n="1" data-at=".085">How it works</li><li data-n="2" data-at=".31">Parts</li><li data-n="3" data-at=".40">This weekend</li><li data-n="4" data-at=".50">First light</li><li data-n="5" data-at=".80">Second night</li></ol></div>
<div class="win"><div class="reel" tabindex="0" role="region" aria-label="A whole notebook you can scroll">${pic('long','A long ruled notebook called Backyard telescope: contents, a hand-drawn diagram of light in a telescope, a table of parts, a to-do list and a sketch of the Moon','(max-width:1000px) 92vw, 760px')}</div></div>
</div></div></section>

<section class="band tint"><div class="wrap"><div class="head"><h2>Ink, type, tables and photos on one page</h2><p class="lede">Three tabs hold every tool. Nothing opens a second window.</p></div>
<div class="tabs" role="tablist" aria-label="Tools"><button role="tab" id="t1" aria-controls="p1">Draw</button><button role="tab" id="t2" aria-controls="p2">Insert</button><button role="tab" id="t3" aria-controls="p3">Page</button></div>
<div class="panel" role="tabpanel" id="p1" aria-labelledby="t1"><p>Pen, marker, eraser and lasso, with colours one click away. This film was drawn with the app’s own pen.</p>${film('film-write','A sentence and a small Moon being written with the pen in the app')}</div>
<div class="panel" role="tabpanel" id="p2" aria-labelledby="t2"><p>Click anywhere and type. Add headings, lists, to-dos, tables, pictures and photos, or a meeting.</p>${win('desk-insert','The Insert tab, with text, heading, list, table, picture, camera, font and Add meeting tools','(max-width:1320px) 90vw, 1200px')}</div>
<div class="panel" role="tabpanel" id="p3" aria-labelledby="t3"><p>Plain, ruled, squared or dotted paper, with the line spacing you like. Find words, zoom and export from here.</p>${win('desk-page','The Page tab, with four kinds of paper, a line spacing slider, Find, zoom and Export','(max-width:1320px) 90vw, 1200px')}</div></div></section>

<section class="band"><div class="wrap two flip">
<div class="stack"><h2>Rough hand in, neat text out</h2><p class="lede">Ink to text reads your handwriting on the device and sets it as text you can edit, search and restyle. Undo brings the ink back.</p><p class="small">Drag the handle to compare. This is a real result, slip included: it split “everyone” in two. On Ubuntu it reads English today.</p></div>
<div class="win"><div class="ba">${pic('desk-ink-before','Three lines in hurried handwriting about things to pack','(max-width:1000px) 92vw, 780px')}<div class="after">${pic('desk-ink-after','The same three lines as neat text','(max-width:1000px) 92vw, 780px')}</div><input type="range" min="0" max="100" value="50" aria-label="Compare the handwriting with the text"><span class="bar"></span></div></div></div></section>

<section class="band night"><div class="wrap"><div class="head"><h2>Press Record. Leave with notes.</h2><p class="lede">When you press Stop, your own ${facts.androidMeetings?'device':'computer'} writes the transcript, then the key points, action items and open questions. No meeting bot joins, and no audio is sent to us.</p></div>
${meeting?`${film('film-meeting','The app recording a meeting, then writing its transcript and summary')}<div class="notes-out"><div><h3>What the app wrote</h3>${meeting.summary.map(s=>`<h4>${s[0]}</h4><ul>${s[1].map(x=>`<li>${x}</li>`).join('')}</ul>`).join('')}</div><div><h3>What it heard</h3><div class="talk" tabindex="0" role="region" aria-label="Transcript">${meeting.transcript.map(t=>`<div><b>${t[0]}</b><span>${t[1]}</span></div>`).join('')}</div></div></div><p class="small gap">Real output from the Ubuntu app, unedited. The meeting is made up and read by computer voices. The film is sped up: this one-minute meeting took about six minutes on a test machine with no graphics card.</p>`:''}
<div class="row gap"><a class="btn" href="/how-it-works">How it works</a></div></div></section>

<section class="band"><div class="wrap"><div class="gallery">
<figure class="big">${win('desk-library','The library open beside a notebook, with folders on the left and notebooks and PDFs on the right','(max-width:1320px) 90vw, 1200px')}<figcaption><h3>A library you can hold in your head</h3><p>Folders on the left, notebooks and PDFs on the right. Drag to move them. Bring in your Obsidian notes, or paste a link to keep a web page as a PDF.</p></figcaption></figure>
<figure>${win('desk-pdf','A PDF handout about the Moon with a yellow highlight and a handwritten note','(max-width:760px) 90vw, 580px')}<figcaption><h3>Write straight on PDFs</h3><p>Highlight, circle and scribble. The original file stays as it was.</p></figcaption></figure>
<figure>${win('desk-search','The word mirror typed in search, with one notebook found and the matching text shown','(max-width:760px) 90vw, 580px')}<figcaption><h3>Find the word, not the file</h3><p>Search looks inside typed notes, tables and PDFs. The index stays on your device.</p></figcaption></figure>
</div></div></section>

<section class="band night"><div class="wrap"><div class="head"><h2>We don’t have your notes</h2><p class="lede">There is no Society of Mind server for them. Notes live on your device, and in your own Google Drive if you choose to connect it.</p></div>
<div class="map"><div class="box"><h3>Your device</h3><ul><li>Handwriting</li><li>Typed notes</li><li>PDFs</li><li>Recordings</li><li>Transcripts</li><li>Search index</li><li>AI models</li></ul></div><div class="lane" aria-hidden="true"></div><div class="box"><h3>Your Google Drive</h3><p>Optional. It keeps your devices in step. The app can see only the files it made or you opened with it.</p></div></div>
<div class="row gap"><a class="btn" href="/privacy">What leaves your device, and when</a></div></div></section>

<section class="band"><div class="wrap"><div class="head"><h2>The same notebook on every screen</h2><p class="lede">Ubuntu and Android come first, then iPhone and iPad. Windows and Mac follow later.</p></div>
<div class="trio">${win('desk-notebook','The notebook on an Ubuntu computer','(max-width:760px) 90vw, 700px')}<div class="hand tab">${pic('tablet-notebook-top','The same notebook on a tablet','(max-width:760px) 60vw, 330px')}</div>${film('film-phone','The same notebook being scrolled on a phone','hand')}</div></div></section>

<section class="band tint"><div class="wrap close"><h2>Three months free. Then ${money('$0.99','₹49')} a month, or ${money('$29.99','₹1,500')} once.</h2><p class="lede">If you stop paying, your notes still open and still export.</p><div class="row"><a class="btn" href="/pricing">See pricing</a><a class="btn line" href="/download">Downloads</a></div></div></section>`;

export const meta={title:'Handwriting and notes app for Linux: Notebooks on Ubuntu',description:'Write by hand, type, annotate PDFs and turn meetings into notes on Ubuntu. Works offline, with transcription and summaries on your own computer.',crumb:'Linux',app:'Ubuntu 24.04 or later'};
export const body=({pic,win,film,release,source,check,faq,facts})=>`
<section class="sheet pagehead"><canvas class="ink" data-ink="nib" aria-hidden="true"></canvas><div class="wrap"><h1>A handwriting and notes app for Linux</h1><p class="lede">Ink, typing, PDFs and meeting notes in one long notebook on Ubuntu.</p><div class="row">${release('ubuntu')}</div></div></section>
<section class="band tint"><div class="wrap">${win('desk-notebook','A notebook on Ubuntu with handwriting, a drawing, a table and typed notes on one page','(max-width:1320px) 90vw, 1200px')}</div></section>
<section class="band"><div class="wrap"><div class="head"><h2>Everything on one page</h2></div><div class="facts">
<div><h3>Write by hand</h3><p>Pen, marker, eraser and lasso, with a pen tablet or a mouse. One Undo for ink and text.</p></div>
<div><h3>Annotate PDFs</h3><p>Highlight and write on any PDF, then export a copy. Paste a link to an arXiv paper and it becomes a PDF in your library.</p></div>
<div><h3>Handwriting to text</h3><p>Rough notes become text you can edit and search, read by Gemma on your own computer.</p></div>
<div><h3>Meetings</h3><p>Press Record. The transcript and the summary are written on your computer, with no bot and no cloud.</p></div>
<div><h3>Bring in Obsidian</h3><p>Import a vault with its folders, pictures and tables. Export every notebook and PDF in one zip.</p></div>
<div><h3>Sync if you want it</h3><p>Through your own Google Drive, with Android, Mac, reMarkable and the web.</p></div></div></div></section>
<section class="band tint" id="install"><div class="wrap two"><div class="stack"><h2>Install it on Ubuntu</h2><p class="lede">Add the source once. New versions then come with your usual updates.</p></div><div class="stack">${source('ubuntu')}${check('ubuntu')}</div></div></section>
<section class="band"><div class="wrap"><div class="head"><h2>Questions about Notebooks on Linux</h2></div>${faq([
['Which Linux does it need?','Ubuntu 24.04 or later on a 64-bit Intel or AMD computer. It comes as a .deb. There is also an app for Mac. On any other system, the web app opens in Chrome, Edge, Firefox and Safari.'],
['Does it work without internet?','Yes. Writing, typing, PDFs and search never need it. Transcription, summaries and handwriting to text work offline once their models are downloaded.'],
['Do I need a graphics card?','No. A card makes summaries and handwriting to text faster. Transcripts need 5 GB of memory, summaries 12 GB.'],
['Is it free?',facts.prices?facts.freePlaces?`Yes. The first ${facts.freePlaces} signups get sync free for life too. <a href="/pricing">Pricing</a>`:'Yes, without sync. <a href="/pricing">Pricing</a>':'Yes, every feature, sync between devices included.'],
['Where are my notes kept?','On your computer. If you connect Google Drive, a copy goes to your own Drive. We have no server with notes on it.']])}</div></section>`;

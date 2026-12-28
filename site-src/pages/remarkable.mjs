export const meta={title:'Notebooks for reMarkable 1 and 2, with Google Drive sync',description:'A notes app for reMarkable 1 and 2. Write, mark up and export PDFs, read your meeting notes, and keep it all in sync through your own Google Drive.',
 crumb:'reMarkable',app:'reMarkable OS',film:{name:'film-remarkable',title:'Notebooks on a reMarkable tablet',text:'A tour of Notebooks on reMarkable: connecting Google Drive, highlighting and exporting a PDF, reading a meeting summary, search, drawing with the Marker, and a clean page.'}};
export const body=({usb,remarkableReel,faq,facts})=>`
<section class="sheet pagehead"><div class="wrap"><h1>Notebooks for reMarkable 1 and 2</h1><p class="lede">Your notes and PDFs in one library, in sync with your phone and computer through your own Google Drive.</p></div></section>
<section class="band tint" id="film"><div class="wrap"><div class="head"><h2>A tour in 50 seconds</h2></div><div class="slate">${remarkableReel(true)}</div></div></section>
<section class="band"><div class="wrap"><div class="head"><h2>What it adds to your tablet</h2></div><div class="facts">
<div><h3>Google Drive sync</h3><p>Scan a code with your phone once. Notebooks, ink and marked-up PDFs then go to your own Drive and come back on your other devices.</p></div>
<div><h3>PDFs you can write on</h3><p>Pen and highlighter straight on the page. Export a marked-up copy. The original stays as it was.</p></div>
<div><h3>Meeting notes to read</h3><p>Record on your phone or computer. The summary and the transcript open on the tablet.</p></div>
<div><h3>Folders and search</h3><p>One search over the notebooks in every folder. Sort by name, created or modified.</p></div>
<div><h3>Paper you choose</h3><p>Plain, ruled, squared or dotted. Six ink colours that show in full on your other screens.</p></div>
<div><h3>Works offline</h3><p>Every stroke is saved on the tablet first. It syncs when Wi-Fi is back.</p></div></div></div></section>
<section class="band tint" id="install"><div class="wrap"><div class="head"><h2>Install it over USB</h2><p class="lede">No terminal. No developer mode.</p></div>
<ol class="steps"><li><h3>Open the installer</h3><p>For Mac, Windows or Ubuntu. It opens a page in your browser and walks you through.</p></li><li><h3>Plug in the tablet</h3><p>It finds the tablet, checks the model, the software and the battery, then installs.</p></li><li><h3>Start it with two fingers</h3><p>Open the notebook called Open Notebooks on the tablet and hold two fingers on it for a second.</p></li></ol>
<div class="getit gap">${usb()}</div></div></section>
<section class="band"><div class="wrap"><div class="head"><h2>Questions about Notebooks on reMarkable</h2></div>${faq([
['Which reMarkable tablets does it run on?','reMarkable 1 and reMarkable 2 with software 3.29.1. Setup checks this before it writes anything. Paper Pro, Paper Pro Move and Paper Pure are not supported.'],
['Do I need a reMarkable subscription to sync?','No. Notebooks syncs through your own Google Drive. '+(facts.prices?'Sync is free for three months, then monthly or one payment for good. Without sync it is free forever. <a href="/pricing">See pricing</a>':'It’s free.')],
['Does it replace the reMarkable software?','No. The tablet starts as usual, and your reMarkable notes stay where they are. Leave Notebooks and the built-in software is back. You can remove Notebooks with the same installer.'],
['Can it record meetings on the tablet?','The tablet has no microphone. Record on an Android phone, a Mac or Ubuntu computer, or in the web app, and read the notes on the tablet.'],
['Who makes it?','Society of Mind, not reMarkable AS.']])}</div></section>`;

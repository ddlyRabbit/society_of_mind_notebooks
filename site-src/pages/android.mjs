export const meta={title:'Handwritten and meeting notes on Android: Notebooks',description:'A handwriting app for Android tablets and phones. Write with a pen, mark up PDFs, record meetings and get the transcript on your own device.',crumb:'Android',app:'Android 7.0 or later'};
export const body=({pic,release,check,faq,facts:f})=>`
<section class="sheet pagehead"><canvas class="ink" data-ink="nib" aria-hidden="true"></canvas><div class="wrap"><h1>Handwritten notes on Android</h1><p class="lede">One long notebook for your tablet and your phone. Ink, typing, PDFs and meetings on the same page.</p><div class="row">${release('android')}</div></div></section>
<section class="band tint"><div class="wrap two"><div class="hand tab">${pic('tablet-moon-38','A notebook with a hand-drawn Moon on an Android tablet','(max-width:1000px) 80vw, 560px')}</div><div class="stack"><h2>Made for a pen, and for a thumb</h2><p class="lede">On a tablet, pick up the pen and write. On a phone, tap to type and hold to insert a picture, a table or a meeting.</p></div></div></section>
<section class="band"><div class="wrap"><div class="head"><h2>What you can do</h2></div><div class="facts">
<div><h3>Write and draw</h3><p>Pens, marker, eraser and lasso. The drawing tools appear when your device has a pen.</p></div>
<div><h3>Mark up PDFs</h3><p>Open a PDF, highlight, write on it and share a copy.</p></div>
<div><h3>Record meetings</h3><p>Recording goes on with the screen off. Pause and stop are in the notification.</p></div>
<div><h3>Transcripts on the phone</h3><p>Made on the device itself. Needs Android 8 and ${f.androidRecordGB} GB of memory.</p></div>
<div><h3>Summaries and neat text</h3><p>Gemma 4 writes the meeting notes and reads your handwriting, offline. Needs ${f.androidMemoryGB} GB of memory.</p></div>
<div><h3>Paper you choose</h3><p>Plain, ruled, squared or dotted, with the page as warm or cool as you like.</p></div></div></div></section>
<section class="band tint" id="install"><div class="wrap"><div class="head"><h2>Install it in a minute</h2></div>
<ol class="steps"><li><h3>Download the .apk</h3><p>On the phone or tablet itself, from this page.</p></li><li><h3>Open it</h3><p>Android asks once whether your browser may install apps. Say yes.</p></li><li><h3>Start writing</h3><p>No account needed. Transcription downloads by itself on Wi-Fi.</p></li></ol>
<div class="getit gap">${release('android')}${check('android')}</div></div></section>
<section class="band"><div class="wrap"><div class="head"><h2>Questions about Notebooks on Android</h2></div>${faq([
['Is it on Google Play?','Not yet. Get the .apk here. New versions install over the old one and keep your notes.'],
['Which devices does it run on?',`64-bit phones and tablets with Android 7.0 or later. Transcripts need Android 8 and ${f.androidRecordGB} GB of memory, summaries and handwriting to text ${f.androidMemoryGB} GB.`],
['What if my phone has less memory?','Writing, typing and PDFs work as usual. Copy the transcript into ChatGPT or Claude for a summary, or let your computer write it through the same Google Drive.'],
['Does it need internet?','No. Your notes are on the device. Internet is used for downloads and for sync, if you connect Google Drive.'],
['Is it free?',f.prices?f.freePlaces?`Yes. The first ${f.freePlaces} signups get sync free for life too. <a href="/pricing">Pricing</a>`:'Yes, without sync. <a href="/pricing">Pricing</a>':'Yes, every feature, sync between devices included.']])}</div></section>`;

export const meta={title:'How Notebooks works, from pen stroke to meeting notes',description:'What happens when you write, press Stop on a meeting, or go offline with two devices, and which AI models run on your own hardware.'};
const dev=(n,k)=>`<div class="dev" data-name="${n}"><h3>${n}<span class="net">Online</span></h3><ul></ul><div class="row"><button type="button" class="add">Write a note</button><button type="button" class="flip off">Go offline</button></div></div>`;
export const body=({pic,win,film,facts:f})=>`
<section class="sheet pagehead"><canvas class="ink" data-ink="scope" aria-hidden="true"></canvas><div class="wrap"><h1>It all happens where you are</h1><p class="lede">Saving, reading handwriting, writing meeting notes: your own device does the work. Turn the Wi-Fi off and it carries on.</p></div></section>

<section class="band night"><div class="wrap"><div class="head"><h2>What happens after Stop</h2><p class="lede">Four steps, all on your ${f.androidMeetings?'own device':'computer'}.</p></div>
<ol class="steps"><li><h3>It finds the talking</h3><p>A tiny model marks where people speak and skips the silence.</p></li>
<li><h3>It writes down what was said</h3><p>A speech model turns the audio into a transcript. If the meeting wasn’t in your language, the transcript is translated.</p></li>
<li><h3>It picks the lines that matter</h3><p>A language model reads the transcript and your own notes, then chooses the lines behind each key point, action and question. Working from real lines keeps it close to what people said.</p></li>
<li><h3>You check it</h3><p>Everything is ordinary text on your page. Fix a name, cut a line, or press Resume to add more. You can delete the audio and keep the notes.</p></li></ol></div></section>

<section class="band" id="sync"><div class="wrap"><div class="head"><h2>Two devices, one of them offline</h2><p class="lede">${f.driveLater?f.driveLater+' Here is how it works. ':''}Each device only ever adds small files to your Drive. It never overwrites the other’s. Try it: take one offline, write on both, then bring it back.</p></div>
<div class="lab"><div class="devs">${dev('Laptop')}<div class="drive"><h3>Your Drive</h3><ul></ul></div>${dev('Phone')}</div><p role="status" class="small">Both devices are online.</p></div>
<p class="small gap">This is a drawing of the idea, not the app itself. In the app, each stroke and edit is its own entry.</p></div></section>

<section class="band tint"><div class="wrap"><div class="head"><h2>The models on your device</h2><p class="lede">The transcription model downloads by itself after you install, on Wi-Fi. The others belong to local AI and wait until you press Download. Each device can switch local AI off, which deletes them. Every file is checked before it is used, and drawing, typing, PDFs and search need none of them.</p></div>
<table class="fold"><thead><tr><th scope="col">Job</th><th scope="col">Model</th><th scope="col">Download</th><th scope="col">Needs</th></tr></thead><tbody>
<tr><th scope="row">Meeting speech, Ubuntu</th><td data-l="Model">Whisper large v3 turbo, compact</td><td data-l="Download">0.6 GB</td><td data-l="Needs">5 GB of memory</td></tr>
<tr><th scope="row">Meeting notes, Ubuntu</th><td data-l="Model">Gemma 4 E4B</td><td data-l="Download">4.6 GB</td><td data-l="Needs">12 GB of memory. A graphics card makes it faster but isn’t required.</td></tr>
<tr><th scope="row">Meeting notes, smaller Ubuntu computers</th><td data-l="Model">Qwen3.5 2B</td><td data-l="Download">1.4 GB</td><td data-l="Needs">5 GB of memory. Expect to wait several minutes for the notes of a short meeting.</td></tr>
<tr><th scope="row">Handwriting, Ubuntu</th><td data-l="Model">TrOCR small, English</td><td data-l="Download">0.3 GB</td><td data-l="Needs">Nothing special</td></tr>${f.ubuntuGemmaHandwriting?`
<tr><th scope="row">Handwriting, Ubuntu with a graphics card</th><td data-l="Model">Gemma 4 E4B, shared with the notes</td><td data-l="Download">0.6 GB more</td><td data-l="Needs">12 GB of memory and a separate graphics card with about 6 GB</td></tr>`:''}
${f.androidMeetings?`<tr><th scope="row">Meeting speech, Android</th><td data-l="Model">Whisper large v3 turbo, compact</td><td data-l="Download">0.6 GB</td><td data-l="Needs">Android 8 and ${f.androidRecordGB} GB of memory</td></tr>
`:''}<tr><th scope="row">${f.androidMeetings?'Meeting summary and handwriting':'Handwriting'}, Android</th><td data-l="Model">Gemma 4 E4B</td><td data-l="Download">${f.androidModelGB} GB</td><td data-l="Needs">A phone with ${f.androidMemoryGB} GB of memory.${f.androidTested?'':' <strong>Still in testing.</strong>'}</td></tr></tbody></table></div></section>

<section class="band night"><div class="wrap"><div class="head"><h2>If your device can’t run it, or you’d rather not</h2><p class="lede">Gemma 4 needs a lot of memory. A device without enough, or with local AI switched off, can still record and write the transcript. For the summary there are two ways on. Everything else in the notebook works as usual.</p></div>
<ol class="steps"><li><h3>Let your computer do it</h3><p>Record on the phone and connect Google Drive on both. Open the notebook on your computer and press Create notes. They come back to the phone.</p></li>
<li><h3>Use ChatGPT or Claude</h3><p>Press Copy transcript and paste. The instructions for the notes are copied with it, so there is nothing to type. Copy the answer and press Paste summary. This sends the transcript to the service you paste it into, under its terms.</p></li></ol></div></section>

<section class="band"><div class="wrap two"><div class="stack"><h2>Ink to text asks first</h2><p class="lede">The first time you use it, the app tells you what it needs to download and how big it is, then waits for you.</p></div>${win('desk-reader-consent','The app asking before it downloads the handwriting reader, with its size and a Download button','(max-width:1000px) 92vw, 780px')}</div></section>

<section class="band night"><div class="wrap close"><h2>And who can see any of it?</h2><a class="btn" href="/privacy">Your data</a></div></section>`;

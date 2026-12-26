export const meta={title:'Features of Notebooks: ink, text, PDFs and meetings',description:'Pen, marker and lasso, typed text and tables, handwriting to text, PDF notes, on-device meeting notes, search, folders and full export.'};
export const body=({pic,win,film,show,films,facts})=>`
<section class="sheet pagehead"><canvas class="ink" data-ink="nib" aria-hidden="true"></canvas><div class="wrap"><h1>Everything a page can hold</h1><p class="lede">Notebooks is a paper notebook with the good parts of a computer added. Here is all of it.</p></div></section>

<section class="band tint"><div class="wrap two flip"><div class="stack"><h2>Draw</h2><p class="lede">The line follows your pressure if you use a stylus. A mouse or a finger works too.</p></div>${win('desk-diagram','A hand-drawn diagram of light bouncing through a telescope, with labels in purple and orange','(max-width:1000px) 92vw, 780px')}</div>
<div class="wrap gap2"><div class="facts">
<div><h3>Pen and marker</h3><p>Five colours on the bar, and any other colour behind the last one. Marker sits under your words like a real one.</p></div>
<div><h3>Lasso</h3><p>Circle a sketch or a line of writing, then move it, resize it or delete it.</p></div>
<div><h3>Undo that goes far back</h3><p>Every stroke is its own step. Rubbed out the wrong thing? Undo it.</p></div>
<div><h3>Ink to text</h3><p>Turns the handwriting on a page into text, on the device. Drawings and equations stay as ink.</p></div></div></div></section>

<section class="band"><div class="wrap two"><div class="stack"><h2>Type and insert</h2><p class="lede">Text goes where you click, right beside the ink.</p><p>Three heading sizes, bullet and numbered lists, to-dos you can tick, tables, pictures and photos from the camera. There are 14 fonts, including a handwritten one.</p></div>${win('desk-parts','A table of telescope parts with costs, above a to-do list with two items ticked','(max-width:1000px) 92vw, 780px')}</div></section>

<section class="band night"><div class="wrap"><div class="head"><h2>Meetings</h2><p class="lede">Add a meeting to any page and press Record. It becomes part of the notebook, next to what you wrote.</p></div>
${film('film-meeting','The app recording a meeting, then writing its transcript and summary')}
<div class="facts gap2"><div><h3>Three useful lists</h3><p>Key points, action items, and open questions with anything that is blocked. Every line can be edited.</p></div>
<div><h3>Your notes steer it</h3><p>What you write or type under the meeting guides the summary, so your own words count.</p></div>
<div><h3>15 languages</h3><p>English, Hindi, Spanish, French, German, Portuguese, Italian, Dutch, Russian, Arabic, Turkish, Indonesian, Japanese, Korean and Chinese. Speech in another language is translated into yours.</p></div>
<div><h3>Or use ChatGPT or Claude</h3><p>Copy transcript adds the instructions for you. Paste it there, copy the answer, press Paste summary, and the lists fill themselves.</p></div>${facts.web==='open'?`<div><h3>Record in a browser too</h3><p>The web app records in your browser and saves the sound to your Drive as you go. ${facts.syncApp?'An installed app on the same Drive writes the notes.':'The next Ubuntu update opens it from there and writes the notes.'}</p></div>`:''}</div>
<p class="small gap">${facts.androidMeetings?`On Android, recording and the transcript need ${facts.androidRecordGB} GB of memory, and the summary needs ${facts.androidMemoryGB} GB.`:'On Ubuntu, meetings need 5 GB of memory, and 12 GB for the better summaries.'}</p></div></section>

${facts.aiSwitch?`<section class="band"><div class="wrap"><div class="head"><h2>AI only on the devices you choose</h2><p class="lede">Every device has its own switch for local AI, right beside sign-in. Turn it on for the big computer and leave the phone light, or go without it everywhere.</p></div>
<div class="facts"><div><h3>On</h3><p>The device writes meeting summaries and reads handwriting by itself. It asks before it downloads the big models.</p></div><div><h3>Off</h3><p>The downloaded models are deleted from that device and the space comes back. Your notes aren’t touched.</p></div><div><h3>Transcription always stays</h3><p>Its model downloads by itself after you install the app, about 0.6 GB, and waits for Wi-Fi if you’re on mobile data. Speech is turned into text on the device either way.</p></div></div></div></section>`:''}

${facts.sync?`<section class="band tint"><div class="wrap"><div class="head"><h2>Sync through your own Drive</h2><p class="lede">Sign in with Google Drive and your notebooks, PDFs and recordings appear on your other devices. There is no storage to buy from us.${facts.driveLater?' '+facts.driveLater:''}</p></div>
<div class="trio">${win('desk-diagram','A hand-drawn telescope diagram on an Ubuntu computer','(max-width:760px) 90vw, 700px')}<div class="hand tab">${pic('tablet-moon-38','A Moon sketch from the same notebook on a tablet','(max-width:760px) 60vw, 330px')}</div><div class="hand">${pic('phone-notebook-b','The same notebook on a phone','(max-width:760px) 26vw, 190px')}</div></div>
<div class="facts gap2"><div><h3>Works offline</h3><p>Write anywhere. Changes wait on the device and go up when you’re back online.</p></div><div><h3>Both sides are kept</h3><p>Wrote on two devices at once? Every stroke and edit is its own entry, so neither overwrites the other.</p></div><div><h3>Only its own files</h3><p>The app sees the files it made or you opened with it, and nothing else in your Drive.</p></div><div><h3>Your choice</h3><p>Stay signed out and everything stays on the one device.</p></div></div></div></section>

`:''}<section class="band"><div class="wrap two flip"><div class="stack"><h2>PDFs you can write on</h2><p class="lede">Open a handout, a paper or a form and use the same pens. Your marks are kept apart from the file, so the original never changes.</p><p>Export a copy with your notes on it when you want to share it.</p></div>${win('desk-pdf','A PDF about observing the Moon with a highlight, a red circle and handwritten notes','(max-width:1000px) 92vw, 780px')}</div></section>

<section class="band tint"><div class="wrap"><div class="gallery"><figure class="big">${win('desk-library','The library with folders for astronomy, kitchen, reading and workshop','(max-width:1320px) 90vw, 1200px')}<figcaption><h3>Library</h3><p>Folders, sorting by name or date, and drag to move.</p></figcaption></figure></div>
<div class="facts gap2"><div><h3>Search inside</h3><p>Titles, folders, typed notes, tables and the text in PDFs.</p></div>
<div><h3>Folder passwords</h3><p>Keep a folder shut while others use your screen. It is a door, not encryption, and the app tells you so.</p></div>
<div><h3>Paste a link</h3><p>A PDF is saved as it is, and a web page becomes one. <a href="/#paste">Watch it happen</a></p></div>
<div><h3>Bring in Obsidian</h3><p>Import your notes, links and folders as notebooks.</p></div>
<div><h3>Trash</h3><p>Deleted notebooks wait there until you restore them or remove them for good.</p></div>
<div><h3>Export all</h3><p>Every notebook and PDF in one zip, whenever you like.</p></div></div></div></section>

<section class="band"><div class="wrap two"><div class="stack"><h2>Easy on the eyes at night</h2><p class="lede">The app follows your device into dark mode. The paper stays light, so your ink keeps its colours.</p></div>${win('dark-parts','The app in dark mode with the paper still light','(max-width:1000px) 92vw, 780px')}</div></section>

<section class="band night"><div class="wrap close"><h2>Curious what happens after you press Stop?</h2><a class="btn" href="/how-it-works">How it works</a></div></section>`;

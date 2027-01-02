export const meta={title:'How Notebooks works: offline AI notes on your own device',crumb:'How it works',description:'What happens when you press Stop on a meeting or go offline with two devices, and which AI models run on your own hardware.'};
const dev=(n,k)=>`<div class="dev" data-name="${n}"><h3>${n}<span class="net">Online</span></h3><ul></ul><div class="row"><button type="button" class="add">Write a note</button><button type="button" class="flip off">Go offline</button></div></div>`;
const row=(job,model,size,needs)=>`<tr><th scope="row">${job}</th><td data-l="Model">${model}</td><td data-l="Download">${size}</td><td data-l="Needs">${needs}</td></tr>`;
export const body=({pic,win,film,show,films,faq,facts:f})=>`
<section class="sheet pagehead"><canvas class="ink" data-ink="scope" aria-hidden="true"></canvas><div class="wrap"><h1>It all happens where you are</h1><p class="lede">Your own device does the work, with or without internet.</p></div></section>

<section class="band tint"><div class="wrap"><div class="head"><h2>Meetings recorded right in your notebook</h2></div>
${show('film-meeting','The app recording a meeting, then writing its transcript and summary',[[films.meeting.at[1],'You talk','Nothing else joins.'],[films.meeting.at[2],'You press Stop','Silence is skipped, speech becomes text, in English whatever was spoken.'],[films.meeting.at[3],'The notes are on the page','Picked from real lines of the transcript. Edit anything.']],true)}</div></section>

<section class="band" id="sync"><div class="wrap"><div class="head"><h2>One notebook, two devices</h2><p class="lede">Each device adds small files to your Drive and never overwrites the other’s.</p></div>
${show('film-sync','A line written by hand on a phone appears on a laptop, and a line typed on the laptop appears on the phone',[[films.sync.at[0],'Write on the phone','Saved there first.'],[films.sync.at[1],'Up to your Drive','As one small file.'],[films.sync.at[2],'Down to the laptop','On the same page.']])}
<h3 class="gap2">Now take one offline</h3>
<div class="lab gap"><div class="devs">${dev('Laptop')}<div class="drive"><h3>Your Drive</h3><ul></ul></div>${dev('Phone')}</div><p role="status" class="small">Both devices are online.</p></div></div></section>

<section class="band tint"><div class="wrap"><div class="head"><h2>The models on your device</h2><p class="lede">${f.aiSwitch?'Transcription downloads by itself. Gemma waits for you.':'Downloaded once, then yours.'} Writing, typing, PDFs and search need none.</p></div>
<table class="fold"><thead><tr><th scope="col">Job</th><th scope="col">Model</th><th scope="col">Download</th><th scope="col">Needs</th></tr></thead><tbody>
${row('Meeting transcript','Whisper large v3 turbo','0.6 GB','5 GB of memory'+(f.androidMeetings?`, or Android 8 with ${f.androidRecordGB} GB`:''))}
${row('Meeting summary','Gemma 4 E4B','4.6 GB'+(f.android?`, ${f.androidModelGB} GB on Android`:''),'12 GB of memory, or 8 GB on a Mac. A graphics card makes it faster.')}
${row('Handwriting to text','Gemma 4 E4B, the same one','0.6 GB more','12 GB of memory, or 8 GB on a Mac')}</tbody></table></div></section>

${(x=>x&&`<section class="band" id="chat"><div class="wrap"><div class="head"><h2>Rather use ChatGPT or Claude?</h2></div>
${x}</div></section>`)(show('film-copy','A transcript copied in the app, pasted into a chat window, and the answer pasted back as the summary',[[films.copy.at[0],'Copy transcript','One press in the meeting.'],[films.copy.at[1],'Paste it there','Into ChatGPT or Claude.'],[films.copy.at[3],'Paste summary','It sorts itself into the lists.']]))}

<section class="band"><div class="wrap"><div class="head"><h2>Using Notebooks offline and online</h2></div>
${faq([
['Do I need an account to take notes?','No. In the installed apps you can write, draw, search and mark up PDFs offline for free. The web app requires a Google account and uses your Google Drive.'],
['Can I use the AI without an internet connection?','Yes. Download the models once on a <a href="/download">supported Windows, Mac, Ubuntu or Android device</a>. The installed app can then transcribe and summarise meetings offline. The web app can record meetings, but the installed app runs the AI.'],
['How do I sync between devices?','Connect the same Google Drive account on each device. Sync is free for the first ${f.freePlaces} users, with up to ten devices per account. <a href="/sign-up">Check availability</a>.'],
['Can I bring my old notes?','Yes. Use <a href="/import-notes">Import notes</a> to move notes from Obsidian, OneNote, Apple Notes or Samsung Notes.']
])}</div></section>

<section class="band tint"><div class="wrap close"><h2>Who can see any of it?</h2><a class="btn" href="/privacy">Your data</a></div></section>`;

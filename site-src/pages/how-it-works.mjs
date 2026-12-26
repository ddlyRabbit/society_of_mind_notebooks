export const meta={title:'How Notebooks works, from pen stroke to meeting notes',description:'What happens when you press Stop on a meeting or go offline with two devices, and which AI models run on your own hardware.'};
const dev=(n,k)=>`<div class="dev" data-name="${n}"><h3>${n}<span class="net">Online</span></h3><ul></ul><div class="row"><button type="button" class="add">Write a note</button><button type="button" class="flip off">Go offline</button></div></div>`;
const row=(job,model,size,needs)=>`<tr><th scope="row">${job}</th><td data-l="Model">${model}</td><td data-l="Download">${size}</td><td data-l="Needs">${needs}</td></tr>`;
export const body=({pic,win,film,show,films,facts:f})=>`
<section class="sheet pagehead"><canvas class="ink" data-ink="scope" aria-hidden="true"></canvas><div class="wrap"><h1>It all happens where you are</h1><p class="lede">Your own device does the work, with or without internet.</p></div></section>

<section class="band night"><div class="wrap"><div class="head"><h2>Meetings recorded right in your notebook</h2></div>
${show('film-meeting','The app recording a meeting, then writing its transcript and summary',[[films.meeting.at[0],'Add it to a page','Insert, then Add meeting.'],[films.meeting.at[1],'You talk','Nothing else joins.'],[films.meeting.at[2],'You press Stop','Silence is skipped, speech becomes text, other languages are translated.'],[films.meeting.at[3],'The notes are on the page','Picked from real lines of the transcript. Edit anything.']],'Ubuntu 1.0.1, sped up.',true)}</div></section>

<section class="band" id="sync"><div class="wrap"><div class="head"><h2>One notebook, two devices</h2><p class="lede">Each device adds small files to your Drive and never overwrites the other’s.${f.driveLater?' '+f.driveLater:''}</p></div>
${show('film-sync','A line written by hand on a phone appears on a laptop, and a line typed on the laptop appears on the phone',[[films.sync.at[0],'Write on the phone','Saved there first.'],[films.sync.at[1],'Up to your Drive','As one small file.'],[films.sync.at[2],'Down to the laptop','On the same page.'],[films.sync.at[3],'And the other way','About a minute each way.']],'The real web app with a practice Drive. The wait is cut.')}
<h3 class="gap2">Now take one offline</h3>
<div class="lab gap"><div class="devs">${dev('Laptop')}<div class="drive"><h3>Your Drive</h3><ul></ul></div>${dev('Phone')}</div><p role="status" class="small">Both devices are online.</p></div></div></section>

<section class="band tint"><div class="wrap"><div class="head"><h2>The models on your device</h2><p class="lede">${f.aiSwitch?'Transcription downloads by itself. Gemma waits for you.':'Downloaded once, then yours.'} Writing, typing, PDFs and search need none.</p></div>
<table class="fold"><thead><tr><th scope="col">Job</th><th scope="col">Model</th><th scope="col">Download</th><th scope="col">Needs</th></tr></thead><tbody>
${row('Meeting transcript','Whisper large v3 turbo','0.6 GB','5 GB of memory'+(f.androidMeetings?`, or Android 8 with ${f.androidRecordGB} GB`:''))}
${row('Meeting summary','Gemma 4 E4B','4.6 GB'+(f.android?`, ${f.androidModelGB} GB on Android`:''),'12 GB of memory. A graphics card makes it faster.')}
${row('Handwriting to text'+(f.ubuntuGemmaHandwriting?'':'<span class="soon">From Ubuntu 1.0.2</span>'),'Gemma 4 E4B, the same one','0.6 GB more','12 GB of memory')}</tbody></table></div></section>

${(x=>x&&`<section class="band night" id="chat"><div class="wrap"><div class="head"><h2>Rather use ChatGPT or Claude?</h2></div>
${x}</div></section>`)(show('film-copy','A transcript copied in the app, pasted into a chat window, and the answer pasted back as the summary',[[films.copy.at[0],'Copy transcript','One press in the meeting.'],[films.copy.at[1],'Paste it there','Into ChatGPT or Claude.'],[films.copy.at[2],'Copy the answer','When it has finished.'],[films.copy.at[3],'Paste summary','It sorts itself into the lists.']],'The chat window is a stand-in with a made-up answer.'))}

<section class="band"><div class="wrap close"><h2>Who can see any of it?</h2><a class="btn" href="/privacy">Your data</a></div></section>`;

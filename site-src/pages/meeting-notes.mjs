export const meta={title:'Private AI meeting notes and offline transcripts | Notebooks',description:'Record a meeting and get the transcript, key points, action items and open questions. Transcribe locally on Windows, Mac, Ubuntu or Android.',crumb:'Meeting notes'};
const row=(job,model,size,needs)=>`<tr><th scope="row">${job}</th><td data-l="Model">${model}</td><td data-l="Download">${size}</td><td data-l="Needs">${needs}</td></tr>`;
export const body=({show,films,faq,facts:f})=>`
<section class="sheet pagehead"><canvas class="ink" data-ink="scope" aria-hidden="true"></canvas><div class="wrap"><h1>Meeting notes made on your own device</h1><p class="lede">Press Record. Your own phone or computer writes the transcript and the summary. No bot joins the call. Copies go to your own Google Drive only if you connect it.</p><div class="row"><a class="btn" href="/download">Download</a></div></div></section>
<section class="band tint"><div class="wrap"><div class="head"><h2>From Record to notes</h2></div>${show('film-meeting','The app recording a meeting, then writing its transcript and summary',[[films.meeting.at[1],'Press Record','It starts at once.'],[films.meeting.at[2],'Press Stop','Transcript and summary write themselves.'],[films.meeting.at[3],'Read it on the page','Your own notes above and below.']],true)}</div></section>
<section class="band"><div class="wrap"><div class="head"><h2>What you get after a meeting</h2></div><div class="facts">
<div><h3>Key points</h3><p>Decisions, numbers and dates as they were said.</p></div>
<div><h3>Action items</h3><p>What has to be done, with a name only where somebody took it on.</p></div>
<div><h3>Open questions</h3><p>What nobody answered, and what is in the way.</p></div>
<div><h3>A full transcript</h3><p>With times. Press one to hear that moment. Whatever is spoken, it is written in English.</p></div>
<div><h3>A title and the names</h3><p>Filled in from the conversation when you leave them empty.</p></div>
<div><h3>Notes you can change</h3><p>Edit any line, add your own, move them around. Your edits stay.</p></div></div></div></section>
<section class="band tint"><div class="wrap"><div class="head"><h2>The AI runs on your hardware</h2><p class="lede">Downloaded once. Then it works offline.</p></div>
<table class="fold"><thead><tr><th scope="col">Job</th><th scope="col">Model</th><th scope="col">Download</th><th scope="col">Needs</th></tr></thead><tbody>
${row('Transcript','Whisper large v3 turbo','0.6 GB',`5 GB of memory on a computer, or Android 8 with ${f.androidRecordGB} GB`)}
${row('Summary','Gemma 4 E4B',`4.6 GB, ${f.androidModelGB} GB on Android`,'12 GB of memory, or 8 GB on a Mac')}</tbody></table></div></section>
<section class="band" id="chat"><div class="wrap"><div class="head"><h2>Rather use ChatGPT or Claude?</h2><p class="lede">Copy the transcript with the instructions in it, and paste the answer back.</p></div>
${show('film-copy','A transcript copied in the app, pasted into a chat window, and the answer pasted back as the summary',[[films.copy.at[0],'Copy transcript','One press in the meeting.'],[films.copy.at[1],'Paste it there','Into ChatGPT or Claude.'],[films.copy.at[3],'Paste summary','It sorts itself into the lists.']])}</div></section>
<section class="band tint"><div class="wrap"><div class="head"><h2>Questions about private meeting notes</h2></div>${faq([
['Where does the recording go?','It stays on the device that made it. If you connect Google Drive, a copy goes to your own Drive. It never comes to us.'],
['Does a bot join my call?','No. The app records on your own device, so nobody new appears in the meeting.'],
['Does it work without internet?','Yes, on supported Windows, Mac, Ubuntu and Android devices once the models are downloaded. See the <a href="/download">system requirements</a>.'],
['Can I record in the browser?','Yes. The web app records to your own Google Drive, and the Windows, Mac, Ubuntu or Android app writes the transcript and the summary.'],
['What does it cost?','Nothing. Meetings are part of the free app.']])}</div></section>`;

export const meta={title:'Your data in Notebooks: where it lives and who can see it',description:'Notes stay on your device, with no server of ours. See exactly what leaves the device, when, and where it goes.'};
const row=(a,b,c)=>`<tr><th scope="row">${a}</th><td data-l="When">${b}</td><td data-l="Where it goes">${c}</td></tr>`;
export const body=({facts})=>`
<section class="sheet pagehead"><canvas class="ink" data-ink="home" aria-hidden="true"></canvas><div class="wrap"><h1>Your notes stay home</h1><p class="lede">The apps you install need no account to write, record, read or export. We run no server for your notes, so there is no copy for us to read, sell or lose.</p></div></section>

<section class="band night"><div class="wrap"><div class="head"><h2>The short version</h2></div><div class="facts">
<div><h3>On your device</h3><p>Notes, ink, PDFs, recordings, transcripts and the search index are saved there first, and work with no internet.</p></div>
<div><h3>No tracking</h3><p>The app has no ads and no usage analytics. It doesn’t report to us what you write or how often you open it.</p></div>
<div><h3>AI you control</h3><p>${facts.aiSwitch?'Transcription always runs on the device. Local AI for summaries and handwriting has an off switch on each one.':'Transcripts, summaries and handwriting to text are all made on your own computer, by models you choose to download.'}</p></div>
<div><h3>Yours to take</h3><p>Export all puts every notebook and PDF in one zip. That works whether or not you ever pay.</p></div></div></div></section>

<section class="band"><div class="wrap"><div class="head"><h2>What leaves the device</h2><p class="lede">This is the whole list. Each one starts with something you do${facts.aiSwitch?', apart from the transcription model download'+(facts.android?' and the Android update check':''):''}.</p></div>
<table class="fold"><thead><tr><th scope="col">What</th><th scope="col">When</th><th scope="col">Where it goes</th></tr></thead><tbody>
${row('Your notes, PDFs and recordings','Only after you sign in with Google Drive. From then on they sync by themselves'+(facts.meetingAudio==='choice'?'. Meeting audio stays on the device unless you switch its sync on.':', <strong>meeting audio included</strong>. Signed out, everything stays on the device.')+(facts.driveLater?' '+facts.driveLater:''),'<strong>Your own Drive.</strong> Google stores them under its terms and could technically read them.')}
${row('A request for an AI model',facts.aiSwitch?'For transcription, by itself after you install. On mobile data it waits for Wi-Fi or your tap. For local AI, when you press Download.':'When you press Download for meetings or handwriting.','Hugging Face, which hosts the model files. One small helper file comes from jsDelivr. They see your internet address, as any download site does. None of your notes or speech are sent.')}
${row('A web address','When you paste a link to save it.','That website. It is opened in a separate window with no sign-ins of yours.')}
${row('A transcript','When you press Copy transcript and paste it into ChatGPT, Claude or another service yourself.','The service you paste it into, under its terms.')}
${!facts.android?'':row('A version check','When the Android app from our own download opens.','GitHub, which is asked for the newest version number.')}
${!facts.android?'':row('Your sign-in','Only on phones, and only if you choose a Society of Mind account.','Our account service. It knows who you are, never what you wrote.')}
${!facts.android?'':row('A scanned page','When you use Scan document on a phone.','The scan is processed on the phone. Google’s scanner may send Google technical data about how it ran.')}
</tbody></table></div></section>

${facts.aiSwitch?`<section class="band night"><div class="wrap"><div class="head"><h2>Local AI is yours to switch off</h2><p class="lede">Each device has its own switch, right beside sign-in.</p></div><div class="facts">
<div><h3>Off means gone</h3><p>Turning it off deletes the downloaded AI models from that device. Only transcription stays.</p></div>
<div><h3>Speech is never sent for transcription</h3><p>The transcription model always runs on the device. It downloads by itself after you install, so it is there before your first meeting.</p></div>
<div><h3>Use it on one device only</h3><p>Keep it on the big computer and off on the phone. The summary syncs back if you connect Drive.</p></div>
<div><h3>Or choose another AI</h3><p>Copy a transcript into ChatGPT or Claude yourself. That sends the transcript to that service. The app never does it for you.</p></div></div></div></section>`:`<section class="band night"><div class="wrap"><div class="head"><h2>The AI works where you are</h2><p class="lede">Every model runs on your own computer.</p></div><div class="facts">
<div><h3>Speech is never sent for transcription</h3><p>The recording is turned into text on the computer that made it.</p></div>
<div><h3>Nothing downloads behind your back</h3><p>The app says how big each model is and waits until you press Download.</p></div>
<div><h3>Or choose another AI</h3><p>Copy a transcript into ChatGPT or Claude yourself. That sends the transcript to that service. The app never does it for you.</p></div></div></div></section>`}

<section class="band tint"><div class="wrap two"><div class="stack"><h2>If you connect Drive</h2><p class="lede">${facts.driveLater?facts.driveLater+' ':''}It keeps your devices in step, and in the installed apps it is off until you turn it on.</p></div>
<div class="facts"><div><h3>It sees only its own files</h3><p>Google gives the app access to the files it made, or that you opened with it. The rest of your Drive stays closed to it.</p></div>
<div><h3>You sign in with your browser</h3><p>The app never sees your Google password.${facts.drive.ubuntu?' On Ubuntu, the pass Google gives it is kept locked by your system’s keyring.':''}</p></div>
<div><h3>Recordings go too</h3><p>${facts.importsSync?'Meeting audio, recorded or imported, is saved to your Drive by default. Recordings made before you connected stay on the device.':'What you record in a meeting is saved to your Drive by default. Audio files you import are not.'} You can delete a recording and keep its transcript.</p></div>
<div><h3>Files are not scrambled</h3><p>They sit in Drive as normal private files, not end-to-end encrypted. If that isn’t right for a notebook, stay signed out.</p></div>
<div><h3>Signed out means here only</h3><p>You never have to connect it. Without it, notes and recordings stay on the device.</p></div>
<div><h3>You can stop</h3><p>Disconnect in the app, or remove its access in your Google account. The files stay in your Drive until you delete them.</p></div></div></div></section>

<section class="band" id="web"><div class="wrap"><div class="head"><h2>In the web app</h2><p class="lede">${facts.web==='open'?'':'The web app is coming soon. '}It is the same notebook on a page of this website, so a few things work differently.</p></div><div class="facts">
<div><h3>You sign in first</h3><p>Nothing opens until you sign in with Google. We never see your password, and no copy of your notes comes to us.</p></div>
<div><h3>Your Drive is its home</h3><p>Notes and recordings are saved in your own Google Drive. The browser keeps a copy so they open quickly.</p></div>
<div><h3>Recordings go to your Drive</h3><p>The sound is kept in the browser as you record and copied to your own Google Drive piece by piece. It isn’t sent anywhere else.</p></div>
<div><h3>The sign-in isn’t saved</h3><p>After a reload, or after an hour, one tap signs you in again. The browser remembers only your name and address for that.</p></div>
<div><h3>Signing out closes everything</h3><p>The next person to sign in there sees only their own notebooks. On a shared computer, clear this site’s data as well.</p></div>
<div><h3>No AI at all</h3><p>The web app downloads no models and reads nothing you say or write. The <a href="/download">installed apps</a> do transcripts, summaries and handwriting to text, on your own device.</p></div></div></div></section>

<section class="band"><div class="wrap"><div class="head"><h2>Three honest limits</h2></div><ol class="steps">
<li><h3>A folder password is a door, not a safe</h3><p>It keeps a folder shut inside the app. It doesn’t encrypt the files, so use your device’s own disk encryption and screen lock for that.</p></li>
<li><h3>Deleting has two parts when you use Drive</h3><p>Removing a notebook for good clears it from your devices. Older history files can stay in your Drive until you delete them there.</p></li>
<li><h3>If you don’t use Drive, you hold the only copy</h3><p>That is the point, and also the risk.${facts.android?' On Android the app keeps its data out of the phone’s cloud backup.':''} Use Export all now and then and keep the zip somewhere safe.</p></li></ol></div></section>

<section class="band night"><div class="wrap"><div class="head"><h2>What it asks your device for</h2></div><div class="facts">
<div><h3>Microphone</h3><p>When you press Record. Deny it and the rest of the app works as before.</p></div>
<div><h3>Camera</h3><p>When you take a photo for a page.</p></div>
${facts.android?'<div><h3>Notifications, on Android</h3><p>To show that a recording is running while you are in another app.</p></div>':''}
<div><h3>Not location or contacts</h3><p>The app never asks for either.</p></div></div>
<p class="small gap">The formal version is in our <a href="https://learn.societyofmind.co/privacy/">privacy notice</a>. This website looks at which country a visit comes from to show the right price, and doesn’t keep it.</p></div></section>`;

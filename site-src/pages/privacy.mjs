export const meta={title:'Your data in Notebooks: where it lives and who can see it',description:'Notes are on your device, and in your own Google Drive if you connect it. See exactly what leaves the device, when, and where it goes.'};
const row=(a,b,c)=>`<tr><th scope="row">${a}</th><td data-l="When">${b}</td><td data-l="Where it goes">${c}</td></tr>`;
const f3=l=>`<div class="facts">${l.filter(Boolean).map(([h,t])=>`<div><h3>${h}</h3><p>${t}</p></div>`).join('')}</div>`;
export const body=({facts})=>`
<section class="sheet pagehead"><canvas class="ink" data-ink="home" aria-hidden="true"></canvas><div class="wrap"><h1>On your device. In your own Drive if you connect it.</h1><p class="lede">Connect Google Drive, and copies of your notes, PDFs and meeting audio go there. We run no server for your notes. No ads.</p></div></section>

<section class="band"><div class="wrap"><div class="head"><h2>What leaves the device</h2><p class="lede">The whole list.</p></div>
<table class="fold"><thead><tr><th scope="col">What</th><th scope="col">When</th><th scope="col">Where it goes</th></tr></thead><tbody>
${row('Notes, PDFs and recordings','While you’re signed in to Google Drive'+(facts.meetingAudio==='choice'?'. Audio only if you switch it on.':', <strong>meeting audio included</strong>.'),'<strong>Your own Drive</strong>, as normal private files, not end-to-end encrypted.')}
${row('Your Google name and email','When you sync and agree to the privacy policy. Once a day after that, that this device is in use.','Our list of users, which only the owner can open. Nothing from your notes goes with it.')}
${row('One more install','The first time an installed app starts.','Our counter. Only the name of the system, such as Android.')}
${row('A request for an AI model',facts.aiSwitch?'Transcription: after install. Gemma: when you download it.':'When you download it.','Hugging Face, and jsDelivr for one small file. They see your internet address, never your notes or speech.')}
${row('A web address','When you paste a link.','That website, with none of your sign-ins.')}
${facts.web!=='open'?'':row('A link pasted in the web app','When you press Import.','Our server fetches the PDF and passes it to you, after checking your sign-in with Google. It keeps neither.')}
${row('A transcript','When you paste it into ChatGPT or Claude yourself.','That service, under its terms.')}
${!facts.community?'':row('What you post in the community','When you post.','Our database at Cloudflare. Anyone can read it.')}
${!facts.android?'':row('A version check','When the Android app from our own download opens.','GitHub.')}
${!facts.mac?'':row('A version check on a Mac','Once a day while the Mac app is open.','This website. Nothing about you goes with it.')}
${!facts.android?'':row('Your sign-in','Only if you choose a Society of Mind account on a phone.','Our account service. It knows who you are, never what you wrote.')}
${!facts.android?'':row('A scanned page','When you scan a document on a phone.','Processed on the phone. Google’s scanner may send Google technical data about how it ran.')}
</tbody></table></div></section>

<section class="band tint"><div class="wrap"><div class="head"><h2>AI runs on your device</h2></div>${f3([['Speech','Never sent anywhere to be transcribed.'],facts.aiSwitch&&['Off switch','Per device. Off deletes the models. Transcription stays.'],['Web app','No AI at all.']])}</div></section>

<section class="band"><div class="wrap"><div class="head"><h2>If you connect Drive</h2></div>${f3([['It sees only its own files','The ones it made, or you opened with it.'],['Your password stays with Google','You sign in on Google’s own page.'+(facts.drive.ubuntu?' Ubuntu keeps the pass in your system keyring, a Mac in its Keychain.':'')],['Stop any time','Disconnect, or remove access in your Google account. The files stay in your Drive until you delete them.']])}</div></section>

<section class="band tint" id="web"><div class="wrap"><div class="head"><h2>In the web app</h2></div>${f3([['Your Drive is its home','The browser keeps a copy to open quickly.'],['You stay signed in','Until you log out. Our server renews Google’s pass each hour and doesn’t keep it.'],['Shared computer?','Log out, and clear this site’s data.']])}</div></section>

<section class="band"><div class="wrap"><div class="head"><h2>Three limits</h2></div>${f3([['A folder password is a door','It doesn’t encrypt the files.'],['Deleting with Drive','Older history files can stay in your Drive until you delete them there.'],['Without Drive, yours is the only copy','Export all makes a zip.'+(facts.android?' Android leaves the app’s data out of its cloud backup.':'')]])}
<p class="small gap2">The app asks for the microphone when you record and the camera when you take a photo${facts.android?', and on Android for notifications while recording':''}. Never location or contacts.${facts.prices?' This site reads the country of a visit to show the price, and doesn’t keep it.':''}</p><p>${facts.terms?'<a href="/privacy-policy">The full privacy policy</a>':'<a href="https://learn.societyofmind.co/privacy/">Privacy notice</a>'}</p></div></section>`;

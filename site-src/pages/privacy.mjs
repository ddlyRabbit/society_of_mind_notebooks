export const meta={title:'Your data in Notebooks: where it lives and who can see it',description:'Notes stay on your device, with no server of ours. See exactly what leaves the device, when, and where it goes.'};
const row=(a,b,c)=>`<tr><th scope="row">${a}</th><td data-l="When">${b}</td><td data-l="Where it goes">${c}</td></tr>`;
const f3=l=>`<div class="facts">${l.filter(Boolean).map(([h,t])=>`<div><h3>${h}</h3><p>${t}</p></div>`).join('')}</div>`;
export const body=({facts,fill:g,legal})=>`
<section class="sheet pagehead"><canvas class="ink" data-ink="home" aria-hidden="true"></canvas><div class="wrap"><h1>Your notes stay home</h1><p class="lede">We run no server for your notes. No ads, no tracking.</p></div></section>

<section class="band"><div class="wrap"><div class="head"><h2>What leaves the device</h2><p class="lede">The whole list.</p></div>
<table class="fold"><thead><tr><th scope="col">What</th><th scope="col">When</th><th scope="col">Where it goes</th></tr></thead><tbody>
${row('Notes, PDFs and recordings','While you’re signed in to Google Drive'+(facts.meetingAudio==='choice'?'. Audio only if you switch it on.':', <strong>meeting audio included</strong>.')+(facts.driveLater?' '+facts.driveLater:''),'<strong>Your own Drive</strong>, as normal private files, not end-to-end encrypted.')}
${row('A request for an AI model',facts.aiSwitch?'Transcription: after install. Gemma: when you download it.':'When you download it.','Hugging Face, and jsDelivr for one small file. They see your internet address, never your notes or speech.')}
${row('A web address','When you paste a link.','That website, with none of your sign-ins.')}
${facts.web!=='open'?'':row('A link pasted in the web app','When you press Import.','Our server fetches the PDF and passes it to you, after checking your sign-in with Google. It keeps neither.')}
${row('A transcript','When you paste it into ChatGPT or Claude yourself.','That service, under its terms.')}
${!facts.community?'':row('What you post in the community','When you post.','Our database at Cloudflare. Anyone can read it.')}
${!facts.android?'':row('A version check','When the Android app from our own download opens.','GitHub.')}
${!facts.android?'':row('Your sign-in','Only if you choose a Society of Mind account on a phone.','Our account service. It knows who you are, never what you wrote.')}
${!facts.android?'':row('A scanned page','When you scan a document on a phone.','Processed on the phone. Google’s scanner may send Google technical data about how it ran.')}
</tbody></table></div></section>

<section class="band night"><div class="wrap"><div class="head"><h2>AI runs on your device</h2></div>${f3([['Speech','Never sent anywhere to be transcribed.'],facts.aiSwitch&&['Off switch','Per device. Off deletes the models. Transcription stays.'],['Web app','No AI at all.']])}</div></section>

<section class="band tint"><div class="wrap"><div class="head"><h2>If you connect Drive</h2></div>${f3([['It sees only its own files','The ones it made, or you opened with it.'],['Your password stays with Google','You sign in on Google’s own page.'+(facts.drive.ubuntu?' Ubuntu keeps the pass in your system keyring.':'')],['Stop any time','Disconnect, or remove access in your Google account. The files stay in your Drive until you delete them.']])}</div></section>

<section class="band" id="web"><div class="wrap"><div class="head"><h2>In the web app</h2></div>${f3([['Your Drive is its home','The browser keeps a copy to open quickly.'],['The sign-in isn’t saved','One tap after a reload or an hour. Only your name and address are remembered.'],['Shared computer?','Sign out, and clear this site’s data.']])}</div></section>

<section class="band night"><div class="wrap"><div class="head"><h2>Three limits</h2></div>${f3([['A folder password is a door','It doesn’t encrypt the files.'],['Deleting with Drive','Older history files can stay in your Drive until you delete them there.'],['Without Drive, yours is the only copy','Export all makes a zip.'+(facts.android?' Android leaves the app’s data out of its cloud backup.':'')]])}
<p class="small gap2">The app asks for the microphone when you record and the camera when you take a photo${facts.android?', and on Android for notifications while recording':''}. Never location or contacts. This site reads the country of a visit to show the price, and doesn’t keep it.${facts.terms?'':' <a href="https://learn.societyofmind.co/privacy/">Privacy notice</a>'}</p></div></section>
${!facts.terms?'':`
<section class="band" id="policy"><div class="wrap legal"><h2>Privacy policy</h2>${legal.ready?'':'<p><mark>Draft, not in force. The marked gaps need the owner’s facts.</mark></p>'}
<p>${g('name','legal name of the person or company')}, ${g('address','postal address')}, is responsible for this policy. Everything above on this page is part of it.</p>
<h3>What we keep</h3><p>Nothing about your notes, recordings or use of the apps. A PDF link pasted in the web app passes through our server and isn’t kept. To stop misuse, a scrambled count of links lasts up to a day. Your yes to the terms, with its version and date, is saved in your own Google Drive and in your browser.</p>
${facts.community?`<p>For the community, we keep the name you choose, a scrambled number made from your Google account, your posts and comments with their times, and the version and date of the terms you accepted. Google also tells us your email address at sign-in. We don’t keep it. One cookie keeps you signed in for 30 days.</p>
<h3>Why, and for how long</h3><p>To show the community and keep it fair. It stays until you delete it. “Delete my account” on the community page removes your name, posts and comments at once, and Cloudflare’s own backups of the database expire within 30 days. If you were blocked, the scrambled number stays.</p>`:''}
<h3>Who else is involved</h3><p>Cloudflare delivers this website${facts.community?' and stores the community':''}, and sees internet addresses to do so. Google handles sign-in and your Drive. GitHub delivers the downloads. We sell nothing and share nothing for ads.</p>
<h3>Your rights</h3><p>You can ask what we hold about you, correct it or have it deleted: ${g('email','contact address')}. If you’re not happy with the answer, write to ${g('officer','name and contact of the grievance officer')} or to your data protection authority. Notebooks is not for people under ${g('age','minimum age')}.</p></div></section>`}`;

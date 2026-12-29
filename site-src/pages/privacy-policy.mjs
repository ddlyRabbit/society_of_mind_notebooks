import {page,list,mail,chat} from './legal.mjs';
export const meta={title:'Notebooks privacy policy',description:'What personal data Notebooks handles, why, for how long, who is involved, and how to withdraw consent, get a copy, correct or erase it.'};
const row=(a,b,c,d)=>`<tr><th scope="row">${a}</th><td data-l="What">${b}</td><td data-l="Why">${c}</td><td data-l="How long">${d}</td></tr>`;
export const body=({legal:l,facts,PLACES})=>page({title:'Privacy policy',from:l.from,
short:[
'Your notes, recordings, transcripts and summaries never come to us.',
facts.community?'We keep data about you only if you use the community, write to us, or for a day when you sign up for sync or import links in the web app.':'We keep data about you only if you write to us, or for a day when you sign up for sync or import links in the web app.',
'No ads, no sale of data, no profiles of you.',
'You can take back your consent as easily as you gave it, and ask for a copy, a correction or erasure at any time.'],
parts:[
['who','Who is responsible',
`${l.name}, ${l.address}, decides why and how personal data is handled in Notebooks, and is the “Data Fiduciary” under India’s Digital Personal Data Protection Act, 2023 (the DPDP Act). For any question about your data: ${mail(l)} or ${chat(l)}.`,
'This policy is also the notice that the Act asks for before you consent. It covers the Notebooks apps, the web app, this website and its community.'],
['data','What we handle, why, and for how long',
`<table class="fold four"><thead><tr><th scope="col">When</th><th scope="col">What</th><th scope="col">Why</th><th scope="col">How long</th></tr></thead><tbody>
${row('You visit this website','Your internet address and basic technical data of the request'+(facts.prices?', and the country it comes from':''),'To deliver and protect the site'+(facts.prices?', and to show the price for your country':''),'We don’t keep it. Cloudflare handles it for us under its own periods')}
${row('You connect Google Drive, in an app or the web app','Your Google name, photo, email address, account number, and a pass for the files Notebooks made in your Drive or you opened with it','To sync your notebooks with your own Drive and show who is signed in','On your device, not with us, until you disconnect. In the web app they stay in your browser until you log out. The pass runs out after an hour, and our server gets a new one from Google with a sealed key that your browser keeps. The server keeps neither')}
${row('You agree to the terms and this policy','Which text, its version, and the date','To show that you agreed, and not to ask again','For the web app, in your own Drive and your browser until you withdraw'+(facts.community?'. For the community, with your account':''))}
${row('You import a link in the web app','The link, the PDF, your sign-in pass, and a scrambled form of your account number with a count','To fetch the PDF for you, check that you’re signed in, and stop misuse','The link, PDF and pass are only passed through. The scrambled count lasts up to a day')}
${!facts.prices?'':row('You sign up for sync','Nothing about who you are: one is added to a number. Your internet address, scrambled','To stop at '+PLACES+' signups, and to stop misuse','The number stays. The scrambled address lasts up to a day')}
${!facts.community?'':row('You use the community','A scrambled form of your Google account number, the name you choose, your posts and comments with their times, and whether you were blocked','To show the community, know which posts are yours, and keep it fair','Until you delete them. See “When you delete something” below')}
${!facts.community?'':row('You sign in to the community','Your email address and first name, sent by Google','To suggest a name and to recognise the owner of the site','Looked at once, not kept')}
${!facts.community?'':row('You stay signed in to the community','One cookie, and the matching scrambled entry with us','To keep you signed in. It does nothing else','30 days, or until you sign out')}
${!facts.community?'':row('You post or edit often','The times of your recent posts and edits','To stop floods of posts','About two days')}
${row('You write to us','Your address or number and what you tell us','To answer, and to deal with complaints','As long as that needs, and as long as the law asks us to be able to show it')}
</tbody></table>`,
'We ask for nothing else. We don’t need your real name, your birthday, your location or any identity number. Please don’t send us health, financial or identity details, or put them in a public post.'],
['never','What stays with you',
'Your notes, handwriting, PDFs, photos, recordings, transcripts, translations, summaries and searches are handled on your device. We have no server for them and can’t see them. If you connect Google Drive, your device sends them straight to your own Drive. They are normal private files there, not end-to-end encrypted, and Google handles them under your agreement with Google. The one exception is a PDF that you import by link in the web app: it passes through our server on its way to you, and isn’t kept.',
'Recordings and notes can hold personal data of other people. You decide about that data, so it’s for you to have their permission where the law asks for it.',
facts.aiSwitch?'The installed apps download AI models from Hugging Face and one small file from jsDelivr. Those companies see your internet address, never what you write or say.':'When you choose to download the AI models, Hugging Face and jsDelivr see your internet address, never what you write or say.',
...(facts.mac?['The Mac app asks this website once a day whether there is a newer version. Nothing about you or your notes goes with it.']:[]),
...(facts.android?['On Android, the app from our own download asks GitHub whether there is a newer version. When you scan a page, Google’s scanner works on the phone and may send Google technical data about how it ran.']:[])],
['basis','On what basis',
'We handle personal data because you consented to it with a clear action, such as ticking the box for this policy and signing in, or because you gave it to us yourself for a purpose you chose, such as writing to us. In a few cases the law requires or allows it, for example to follow a court order, to keep records it asks for, or to defend a legal claim.',
'You are free to say no. The installed apps work without any account. Only the web app'+(facts.community?', posting in the community':'')+' and sync need a sign-in.'],
['withdraw','Withdrawing your consent',
'You can withdraw at any time, as easily as you agreed:',
list(['<strong>Web app:</strong> open <a href="/app/#withdraw">Withdraw consent</a> and sign in once. That removes the record that you agreed and signs you out. To also end Notebooks’ access to Drive, remove it in your Google account, under third-party apps.',facts.community&&'<strong>Community:</strong> sign in on the <a href="/community">community page</a> and press Delete my account.',`<strong>Anything else:</strong> write to ${mail(l)} or ${chat(l)}.`]),
'After that we stop, and so do the companies that work for us, unless the law makes us keep something. What was done before stays lawful. The part that needs the data stops working for you.'],
...(facts.community?[['delete','When you delete something',
'A post or comment that you delete leaves the site and our database at once. Deleting your account also takes your name, all your posts with the comments under them, and your comments elsewhere off the site at once.',
'Indian law makes us keep two things for 180 days, out of sight: the record of a closed account (the scrambled number, the public name, its dates and what you agreed to), and posts or comments that were removed for breaking the rules. They are used only if an authority or a legal claim needs them, and erased after that. If a law, a court or an authority asks for longer, we follow it. Cloudflare’s automatic backups of the database run out within 30 days. If you were blocked, the scrambled number stays so that the block keeps working.']]:[]),
['others','Who else is involved',
list(['<strong>Cloudflare</strong> delivers this website, fetches pasted links, renews the web app’s sign-in'+(facts.community?' and stores the community’s database':'')+', on our behalf.','<strong>Google</strong> runs the sign-in and your Drive, under its own policy.','<strong>GitHub</strong> delivers the downloads and sees your internet address then.',facts.community&&'<strong>Everyone</strong> can read what you post in the community.','<strong>WhatsApp and Gmail</strong> carry the messages you send us, under their own policies.','<strong>Authorities and courts</strong>, if the law requires it.']),
'We don’t sell or rent personal data or share it for advertising. If Notebooks is ever handed to someone else, the data goes with it under this policy, and you will be told here first.',
'What Notebooks gets from Google is used only for what this policy says. Its use follows the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.',
'These companies can handle data outside India. That is allowed unless the Government of India restricts a country, and we would follow such a restriction.'],
['rights','Your rights',
'You can ask us:',
list(['for a summary of the personal data we hold about you, what we do with it, and who we shared it with,','to correct, complete or update it,','to erase it,','to name another person who may use these rights for you if you die or can’t act yourself (nomination),','to look into a complaint.']),
`Write to ${mail(l)} or ${chat(l)}. Tell us what you want and, for the community, your public name there. We may ask you to show that the account is yours, for example by adding a word we give you to one of your posts. It costs nothing. We answer within 30 days. Please give true information and don’t make requests in someone else’s name.`,
'If the law of your own country gives you more rights, you have those too, including the right to complain to your own data protection authority.'],
['complain','Complaints',
`Grievance Officer: ${l.officer}, ${chat(l)}, ${mail(l)}. If you are not happy with the answer, or get none in time, you can complain to the Data Protection Board of India. The Act asks you to come to us first.`],
['safe','Keeping data safe',
'We keep little, because what we don’t have can’t leak. Connections are encrypted. The community stores a scrambled number instead of your Google account, no email address and no password, and only the owner can manage it. No system is perfectly safe, so we can’t promise that nothing ever happens.',
'If personal data is ever breached, we tell the Data Protection Board and the people affected without delay: what happened, what it can mean, what we’re doing, and what you can do. Because we don’t keep your address, that notice appears on this website'+(facts.community?' and in the community':'')+'. Other authorities are told where the law asks for it.'],
['children','Children',
`Notebooks is for people of ${l.age} and older. We don’t knowingly handle a child’s data and don’t track anyone’s behaviour. If you think a child has posted here, tell us and we’ll remove it.`],
['browser','Cookies and storage in your browser',
'There are no advertising or tracking cookies. The web app keeps a copy of your notebooks, your settings, your sign-in (name, photo, address, account number, Google’s pass, and one cookie with the sealed key that renews it) and your two yeses in your browser. Log out and clear this site’s data on a shared computer.'+(facts.community?' The community uses its own sign-in cookie, described above.':'')],
['changes','Changes',
'When this policy changes, the new version appears here with its date. If it changes what happens to your data, the web app'+(facts.community?' and the community ask':' asks')+' for your consent again before you go on. Before payments open, this policy will say what is needed for them.']
]});

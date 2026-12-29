// Builds the static site: node site-src/build.mjs
// Pages are plain HTML in site-src/pages. Nothing is loaded from another site.
import {PLACES} from './community/settings.js';import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)),out=process.env.SITE_OUT||path.join(here,'../site'),read=f=>fs.readFileSync(path.join(here,f),'utf8'),HOST='https://notebooks.societyofmind.co';
const releases=JSON.parse(process.env.RELEASES?fs.readFileSync(process.env.RELEASES):read('releases.json')),sizes=JSON.parse(read('media.json'));
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,10),esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const css=read('style.css').replace(/\n+/g,'\n'),js=read('site.js'),cssName='style.'+hash(css)+'.css',jsName='site.'+hash(js)+'.js';
for(const f of fs.readdirSync(out))if(/^(style|site|community)\.[0-9a-f]{10}\.(css|js)$|\.html$/.test(f))fs.rmSync(path.join(out,f));
// The community page's own script, with its settings written in.
const comm=read('community/page.js').replace(/^import .*settings\.js';\n/m,()=>read('community/settings.js').replace(/^export /gm,'')),commName='community.'+hash(comm)+'.js';
fs.writeFileSync(path.join(out,commName),comm);
fs.writeFileSync(path.join(out,cssName),css);fs.writeFileSync(path.join(out,jsName),js);

/** A screen of the app. Dark pictures are shown to people who use dark mode. */
function pic(name,alt,sizesAttr='100vw',{eager=false}={}){
 const set=n=>sizes[n].widths.map(w=>`/img/${n==='dark-parts'?'desk-parts-dark':n}-${w}.webp ${w}w`).join(', '),light=sizes[name+'-light']?name+'-light':name,dark=sizes[name+'-dark']?name+'-dark':null,m=sizes[light];
 if(!m)throw Error('No picture '+name);
 return `<picture>${dark?`<source media="(prefers-color-scheme:dark)" srcset="${set(dark)}" sizes="${sizesAttr}">`:''}<img src="/img/${light==='dark-parts'?'desk-parts-dark':light}-${m.widths[0]}.webp" srcset="${set(light)}" sizes="${sizesAttr}" width="${m.w}" height="${m.h}" alt="${esc(alt)}" ${eager?'fetchpriority="high"':'loading="lazy"'} decoding="async"></picture>`;
}
const win=(name,alt,s='(max-width:1000px) 92vw, 800px')=>`<div class="win">${pic(name,alt,s)}</div>`;
const film=(name,alt,cls='win',first=false)=>{const m=sizes[name];if(!m){console.warn('No film yet: '+name);return '';}const t=sizes[name+'-tall'],q=' media="(max-width:600px)"';return `<div class="${cls} film${t?' has-tall':''}"><div class="scr"><picture>${t?`<source media="(max-width:600px)" srcset="/img/${name}-tall.webp" width="${t.w}" height="${t.h}">`:''}<img src="/img/${name}.webp" width="${m.w}" height="${m.h}" alt="" ${first?'fetchpriority="high"':'loading="lazy"'} decoding="async"></picture><video data-film="${name}" muted loop playsinline preload="none" width="${m.w}" height="${m.h}" aria-label="${esc(alt)}">${t?`<source${q} src="/film/${name}-tall.mp4" type="video/mp4"><source${q} src="/film/${name}-tall.webm" type="video/webm">`:''}<source src="/film/${name}.mp4" type="video/mp4"><source src="/film/${name}.webm" type="video/webm"></video></div><button class="play" type="button">Play</button></div>`;};
/** The addresses that always give the newest release. Version, size and checksum are filled in by the page's script, so they are never old. */
const newest=u=>u.startsWith('https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/notebooks-downloads/');
/** download: false in releases.json: the page says everything about the app, and only its button waits for the file. */
const ready=r=>r.state==='out'&&r.download!==false;
function release(key){const r=releases[key];
 if(r.state!=='out')return '<p class="state">Coming soon</p>';if(!ready(r))return get('Download .'+esc(r.file.split('.').pop()),'');
 if(!/^https:\/\/(github\.com\/ddlyRabbit|apps\.apple\.com|testflight\.apple\.com|play\.google\.com)\//.test(r.url)||/github/.test(r.url)&&!newest(r.url))throw Error('Not a fixed download address: '+key);
 return `<a class="btn" href="${esc(r.url)}">${/apple\.com|play\.google/.test(r.url)?esc(r.label||'Get the app'):'Download .'+esc(r.file.split('.').pop())}</a>${newest(r.url)?`<p class="small" data-newest="${key} ${esc(r.file)}" hidden></p>`:''}`;}
/** One button that becomes the right download for the computer it is seen on. Without an address it says Soon. */
const ours=u=>{if(u&&!/^https:\/\/(github\.com\/ddlyRabbit\/|apps\.apple\.com\/|play\.google\.com\/)/.test(u))throw Error('Not one of our download addresses: '+u);return u||'';};
/** The Mac's button opens its card: there are steps to read before the file is of use. */
const get=(label,url,cls='btn',data='')=>url?`<a class="${cls}" href="${esc(url)}"${data}>${label}</a>`:`<span class="${cls} soon"${data}>${label}</span>`;
const auto=(list,cls='btn')=>get(...list[0].slice(1),cls,` data-os="${esc(JSON.stringify(Object.fromEntries(list.map(([os,...x])=>[os,x]))))}"`);
const link=k=>ready(releases[k])?ours(releases[k].url):'';
/** Microsoft's installer for our app and its page in the Microsoft Store, or our own installer until the Store has the app. */
const windows=k=>{const r=releases.windows;if(!/^https:\/\/get\.microsoft\.com\/installer\/download\/([A-Z0-9]{12})$/.test(r.file)||r.store!=='https://apps.microsoft.com/detail/'+r.file.slice(-12))throw Error('Not our app in the Microsoft Store');if(!newest(r.exe))throw Error('Not a fixed download address: windows');return r.state!=='out'||(k==='exe')===r.inStore?'':r[k];};
const computer=()=>auto([['linux','Download for Ubuntu',link('ubuntu')],['mac','Download for Mac',link('mac')&&'/download#mac'],['windows','Download for Windows',windows('file')||windows('exe')&&'/download#windows']]);
const store=k=>k==='ios'?get('App Store',link('ios'),'btn line'):get(/github/.test(link('android'))?'Download .apk':'Google Play',link('android'),'btn line');
const usb=()=>{const r=releases.remarkable,on=r.state==='out',l=[['linux','Ubuntu','linux'],['mac','Mac','macArm'],['macIntel','Intel Mac','macIntel'],['windows','Windows','windows']].map(([os,n,k])=>{if(on&&!newest(r[k]||''))throw Error('No fixed reMarkable installer for '+n);return [os,n,on?ours(r[k]):''];});return auto(l.map(([os,n,u])=>[os,'Installer for '+n,u]))+(on?`<p class="small others">Other computer? ${l.map(([,n,u])=>`<a href="${esc(u)}">${n}</a>`).join(' ')}</p>`:'');};
const SUM={mac:f=>'shasum -a 256 '+f,windows:f=>'certutil -hashfile '+f+' SHA256'};
const check=key=>{const r=key==='windows'?{...releases.windows,url:windows('exe'),file:'Notebooks-windows.exe'}:releases[key];if(!ready(r)||!newest(r.url))return '';return `<details class="check" data-sum="${key} ${esc(r.file)}" hidden><summary>Check the file</summary><pre tabindex="0"><code>${SUM[key]?SUM[key](esc(r.file)):'sha256sum '+esc(r.file)}</code></pre></details>`;};
/** The signed source. Say only what the signature does: apt checks it, a file opened by hand is not checked. */
const source=key=>releases[key].source!==true?'':`<pre tabindex="0"><code>sudo wget -qO /etc/apt/sources.list.d/notebooks.sources ${HOST}/apt/notebooks.sources\nsudo apt update && sudo apt install som-notebooks</code></pre><p>Ubuntu checks our signature, and new versions come with your usual updates. If you open the downloaded .deb instead, Ubuntu may warn that it isn't from a trusted source.</p>`;
// Pictures and films are kept by browsers and by Cloudflare for a day. A mark made from the file's own bytes brings a new one at once.
const marks=new Map(),stamp=h=>h.replace(/\/(?:img|film)\/[\w.-]+\.(?:webp|png|jpg|mp4|webm)/g,u=>{if(!marks.has(u))marks.set(u,hash(fs.readFileSync(path.join(here,'../site',u))));return u+'?'+marks.get(u);});
const file=key=>releases[key].file||(key==='ubuntu'?'Notebooks-ubuntu-amd64.deb':'Notebooks.apk');
/** A film with its steps beside it. The steps light up as it plays, and a press jumps there. */
const show=(name,alt,steps,first=false)=>{const f=film(name,alt,'win',first);if(!f)return '';return `<div class="show">${f}<ol class="cue">${steps.map(([at,h,t])=>`<li data-at="${at}"><h3>${h}</h3><p>${t}</p></li>`).join('')}</ol></div>`;};
/** A film with one large point at a time beside it. The words move on with the film. */
const reel=(name,alt,at,points,under='',first=false)=>{const f=film(name,alt,'win',first);if(!f)return '';if(at.length!==points.length)throw Error('Every point of '+name+' needs a time');const n=i=>String(i+1).padStart(2,'0');return `<div class="reelshow"><div class="points"><ol>${points.map(([k,h,t],i)=>`<li data-at="${at[i]}"${i?'':' class="on"'}><p class="key">${n(i)} / ${k}</p><h3>${h}</h3><p>${t}</p></li>`).join('')}</ol><div class="marks">${points.map(([k],i)=>`<button type="button" aria-label="${n(i)} ${k}"><i></i></button>`).join('')}</div>${under}</div>${f}</div>`;};
const films=JSON.parse(read('films.json'));
/** The reMarkable tour, on the home page and on its own page. */
const remarkableReel=(first=false)=>reel('film-remarkable','Notebooks on a reMarkable tablet, shown through six points: sync, PDFs, meetings, folders and search, writing and focus',films.remarkable.at,[
['Cross-platform sync','One library.<br>Every screen.','Scan a code with your phone to connect Google Drive. Notebooks and PDFs stay in step.'],
['PDF annotation','Read. Mark.<br>Export.','Highlight right on the page, leaf through it, and save a marked‑up copy.'],
['Meetings','Keep the<br>conversation.','Read the summary and the transcript of what you recorded on your phone or computer.'],
['Organise','Name it. File it.<br>Find it.','Folders beside your notes, and results as you type.'],
['Write','Made for the<br>Marker.','Draw, erase, undo. Six ink colours show in full on your other screens.'],
['Focus','Just you<br>and the page.','Hide the toolbar for a clean canvas. Swipe sideways to turn pages.']],`<div class="getit">${usb()}${first?'':'<p class="small"><a href="/remarkable">More about Notebooks on reMarkable</a></p>'}</div>`,first);
/** Questions and answers, on the page and in the page's own data for search engines. */
let asked=[];const plain=t=>t.replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim(),faq=list=>{asked=list;return `<div class="qa">${list.map(([q,a])=>`<div><h3>${q}</h3><p>${a}</p></div>`).join('')}</div>`;};
// "preview" shows a part on the preview only: node site-src/build.mjs --live leaves it out.
const facts=releases.facts;for(const k of ['terms','community'])facts[k]=facts[k]===true||facts[k]==='preview'&&!process.argv.includes('--live');
const nav=[['how-it-works','How it works'],['privacy','Your data'],...(facts.prices?[['pricing','Pricing']]:[]),['source-code','Source code']];
// The code is public. LICENSE says what may be done with it.
const SOURCE='https://github.com/ddlyRabbit/society_of_mind_notebooks';
// Pages for people who look for one thing. They are linked from the foot of every page.
const apps=[['remarkable','reMarkable'],['android','Android'],['linux','Linux'],['meeting-notes','Private meeting notes']];
const open=facts.community?[['community','Community']]:[];
delete releases.facts;const web=facts.web==='open',android=releases.android.state==='out';facts.android=android;
// What syncs today, in one sentence, from what the released apps really do.
facts.syncApp=facts.drive.ubuntu||android&&facts.drive.android;facts.sync=facts.syncApp||web;
facts.driveLater=facts.drive.ubuntu?'':web?'Drive sync works in the web app today and comes to Ubuntu in its next update.':'Google Drive sync comes in the next update.';
if(!android)facts.androidMeetings=false;
const mac=facts.mac=releases.mac.state==='out';
const anyOut=Object.values(releases).some(r=>r.state==='out');
// What only the owner can fill in. A gap shows as a gap, and never goes live unnoticed.
const legal=JSON.parse(read('legal.json')),fill=(k,what)=>{if(legal[k])return esc(legal[k]);if(legal.ready)throw Error('legal.json says ready, but this is empty: '+k);return `<mark>[${esc(what)}]</mark>`;};
const ORG={'@type':'Organization','@id':HOST+'/#org',name:'Society of Mind',url:'https://societyofmind.co',logo:HOST+'/icon-512.png'};
/** What the page is, for search engines. Only what the page itself says. */
function data(p,url){
 const page={'@type':'WebPage','@id':url,url,name:p.title,description:p.description,isPartOf:{'@id':HOST+'/#site'},inLanguage:'en'},g=[page];
 const app=(os,more={})=>({'@type':'SoftwareApplication','@id':HOST+'/#app',name:'Notebooks',alternateName:'Society of Mind Notebooks',applicationCategory:'ProductivityApplication',operatingSystem:os,url:HOST+'/',image:HOST+'/icon-512.png',screenshot:HOST+'/share.jpg',publisher:{'@id':HOST+'/#org'},offers:{'@type':'Offer',price:'0',priceCurrency:'USD'},license:SOURCE+'/blob/main/LICENSE',...more});
 if(p.id==='home')g.push(ORG,{'@type':'WebSite','@id':HOST+'/#site',url:HOST+'/',name:'Notebooks',alternateName:'Notebooks by Society of Mind',publisher:{'@id':HOST+'/#org'}},app([releases.windows.state==='out'?'Windows':'','Ubuntu',releases.mac.state==='out'?'macOS':'',android?'Android':'','reMarkable OS','Web'].filter(Boolean).join(', '),{downloadUrl:HOST+'/download',featureList:['Handwriting and typed notes on one page','PDF annotation','Meeting recording, transcripts and summaries on the device','Handwriting to text','Folders and search','Sync through your own Google Drive']}));
 else{g.push({'@type':'BreadcrumbList',itemListElement:[['Notebooks',HOST+'/'],[p.crumb||p.title.split(':')[0],url]].map(([name,item],i)=>({'@type':'ListItem',position:i+1,name,item}))});if(p.app)g.push(ORG,app(p.app));}
 if(p.film){const f=films[p.film.name.replace('film-','')];g.push({'@type':'VideoObject',name:p.film.title,description:p.film.text,thumbnailUrl:[`${HOST}/img/${p.film.name}.webp`],uploadDate:f.date+'T00:00:00Z',duration:`PT${Math.round(f.seconds)}S`,contentUrl:`${HOST}/film/${p.film.name}.mp4`,publisher:{'@id':HOST+'/#org'}});}
 if(p.asked.length)g.push({'@type':'FAQPage',mainEntity:p.asked.map(([q,a])=>({'@type':'Question',name:q,acceptedAnswer:{'@type':'Answer',text:plain(a)}}))});
 return JSON.stringify({'@context':'https://schema.org','@graph':g}).replace(/</g,'\\u003c');
}
function layout(p,body){
 const url=HOST+(p.path==='/'?'/':p.path),bodyId=p.id,share=`${HOST}/share.jpg`;
 return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}">
${p.id==='404'?'<meta name="robots" content="noindex">':`<link rel="canonical" href="${url}">`}
<meta name="theme-color" content="#F1DAC3" media="(prefers-color-scheme:light)"><meta name="theme-color" content="#131419" media="(prefers-color-scheme:dark)">
<meta property="og:type" content="website"><meta property="og:site_name" content="Notebooks by Society of Mind"><meta property="og:title" content="${esc(p.share||p.title)}"><meta property="og:description" content="${esc(p.description)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${share}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Notebooks: one long notebook that stays yours, beside a hand-drawn Moon"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="icon" href="/icon-64.png" sizes="64x64" type="image/png"><link rel="apple-touch-icon" href="/icon-180.png">
<link rel="preload" href="/fonts/familjen-grotesk.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/fonts/instrument-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/${cssName}">
${p.id==='404'?'':`<script type="application/ld+json">${data(p,url)}</script>`}
</head>
<body class="p-${bodyId}">
<a class="skip" href="#main">Skip to the page</a>
<header class="top"><div class="wrap"><a class="brand" href="/"${p.id==='home'?' aria-current="page"':''}><img src="/icon.svg" width="32" height="32" alt="">Notebooks</a>
<button id="menu" type="button" aria-expanded="false" aria-controls="nav">Menu</button>
<nav id="nav" aria-label="Main">${nav.map(([h,t])=>`<a href="/${h}"${p.id===h?' aria-current="page"':''}>${t}</a>`).join('')}${open.map(([h,t])=>`<a class="btn line" href="/${h}"${p.id===h?' aria-current="page"':''}>${t}</a>`).join('')}<a class="btn" href="/download"${p.id==='download'?' aria-current="page"':''}>Download</a></nav></div></header>
<main id="main" tabindex="-1">
${body.trim()}
</main>
<footer class="end"><div class="wrap"><div><a class="brand" href="/"><img src="/icon.svg" width="32" height="32" alt="">Notebooks</a><p class="small">Made by <a href="https://societyofmind.co">Society of Mind</a>. No tracking.</p></div>
<ul aria-label="Pages">${[...nav,...open,['download','Download']].map(([h,t])=>`<li><a href="/${h}">${t}</a></li>`).join('')}</ul>
<ul aria-label="Notebooks for">${apps.map(([h,t])=>`<li><a href="/${h}">${t}</a></li>`).join('')}</ul>
<ul aria-label="Help"><li><a href="mailto:${esc(legal.email)}">Support</a></li>${facts.terms?'<li><a href="/terms">Terms</a></li><li><a href="/privacy-policy">Privacy policy</a></li>':'<li><a href="https://learn.societyofmind.co/privacy/">Privacy notice</a></li>'}<li><a href="https://learn.societyofmind.co">Learn, our course app</a></li><li><a href="/licences.txt">Credits and licences</a></li></ul></div></footer>
<script src="/${jsName}" defer data-root></script>${p.script==='community'?`<script type="module" src="/${commName}"></script>`:''}
</body>
</html>
`;}
// Dollars here; functions/_middleware.js puts rupees in their place for visits from India.
const PRICE={month:'$0.99',once:'$14.99',full:'$29.99'},money=k=>`<span data-price="${k}">${PRICE[k]}</span>`;
// The first people to sign up keep sync for free. functions/_middleware.js sends the second text once the places are taken.
const either=(open,full)=>{if(/--/.test(full.replace(/<[^>]*>/g,''))||/<!--/.test(open+full))throw Error('The offer’s texts can’t hold a comment');return `<!--open-->${open}<!--full ${full}-->`;};
const WHY=`Google Drive limits free developer accounts. ${PLACES} keeps us within the limit.`;
if(!(Number.isSafeInteger(PLACES)&&PLACES>0))throw Error('settings.js: PLACES has to be a number');facts.freePlaces=PLACES;
const later=()=>`${money('month')} a month or ${money('once')} once`;
/** A tablet with a phone standing in front of it. */
const duo=(tablet,phone,alt)=>`<div class="duo"><div class="hand tab">${pic(tablet,alt,'(max-width:1000px) 40vw, 300px')}</div><div class="hand">${pic(phone,'','(max-width:1000px) 18vw, 130px')}</div></div>`;
const T={SOURCE,either,PLACES,WHY,later,remarkableReel,faq,source,duo,computer,windows,store,usb,legal,reel,fill,show,films,facts,pic,win,film,release,check,file,releases,anyOut,money,esc,sizes};
const pages=[];
sizes['dark-parts']=sizes['desk-parts-dark'];
for(const f of ['home','how-it-works','privacy','download',...(facts.prices?['pricing']:[]),'source-code',...apps.map(a=>a[0]),...(facts.community?['community']:[]),...(facts.terms?['terms','privacy-policy']:[]),'404']){const mod=await import(path.join(here,'pages',f+'.mjs')),p={id:f,path:f==='home'?'/':'/'+f,...mod.meta};asked=[];const body=mod.body(T);p.asked=asked;const html=stamp(layout(p,body));
 if(/[\u2014\u2013]/.test(html.replace(/<script[\s\S]*?<\/script>/g,'')))throw Error('Dash in '+f);
 fs.writeFileSync(path.join(out,(f==='home'?'index':f)+'.html'),html);pages.push({...p,html});}
// The day a page last changed in what it says. dates.json remembers it, so search engines are told the truth.
const datesFile=path.join(here,'dates.json'),dates=fs.existsSync(datesFile)?JSON.parse(fs.readFileSync(datesFile,'utf8')):{},today=new Date().toISOString().slice(0,10);
for(const p of pages){const says=hash(p.title+p.description+plain((/<main[\s\S]*<\/main>/.exec(p.html)||[''])[0])+(p.film?JSON.stringify(films[p.film.name.replace('film-','')]):''));if(dates[p.id]?.says!==says)dates[p.id]={says,date:today};}
if(!process.env.SITE_OUT)fs.writeFileSync(datesFile,JSON.stringify(dates,null,1)+'\n');
fs.writeFileSync(path.join(out,'sitemap.xml'),`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n${pages.filter(p=>p.id!=='404').map(p=>{const f=p.film&&films[p.film.name.replace('film-','')];return `<url><loc>${HOST}${p.path}</loc><lastmod>${dates[p.id].date}</lastmod>${f?`<video:video><video:thumbnail_loc>${HOST}${stamp(`/img/${p.film.name}.webp`)}</video:thumbnail_loc><video:title>${esc(p.film.title)}</video:title><video:description>${esc(p.film.text)}</video:description><video:content_loc>${HOST}${stamp(`/film/${p.film.name}.mp4`)}</video:content_loc><video:duration>${Math.round(f.seconds)}</video:duration><video:publication_date>${f.date}</video:publication_date></video:video>`:''}</url>`;}).join('\n')}\n</urlset>\n`);
// Bing, Yandex and others take a list of changed pages from whoever holds this key: site-src/tell-search.mjs.
const KEY=read('indexnow.txt').trim();fs.writeFileSync(path.join(out,KEY+'.txt'),KEY);
fs.writeFileSync(path.join(out,'_routes.json'),JSON.stringify({version:1,include:[...pages.filter(p=>/data-price=/.test(p.html)).map(p=>p.path),'/api/*'],exclude:[]})+'\n');
// The features page became part of the home page.
// Ubuntu's updates ask this site, and the files are on GitHub: scripts/ubuntu-source.sh.
const GH='https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download',APT=[...['notebooks.sources','notebooks.asc'].map(f=>[f,f]),['dists/stable/InRelease','InRelease'],['dists/stable/main/binary-amd64/Packages','Packages'],['dists/stable/main/binary-amd64/by-hash/SHA256/:hash','Packages-:hash']];
fs.writeFileSync(path.join(out,'_redirects'),['/features / 301','/features/ / 301',/* for now: the page may come back */...(facts.prices?[]:['/pricing / 302','/pricing/ / 302']),...APT.map(([a,b])=>`/apt/${a} ${GH}/notebooks-apt/${b} 302`),`/apt/pool/:release/:file ${GH}/:release/:file 302`,''].join('\n'));
fs.writeFileSync(path.join(out,'robots.txt'),`User-agent: *\nAllow: /\nSitemap: ${HOST}/sitemap.xml\n`);
fs.writeFileSync(path.join(out,'licences.txt'),`The paper shown on the home page\n\n${films.link.paper.title}\n${films.link.paper.authors.join(', ')}\nhttps://arxiv.org/abs/${films.link.paper.id}\nShown under ${films.link.paper.licence}, marked up and shortened.\n\nFonts on this site\n\n`+fs.readdirSync(path.join(out,'fonts')).filter(f=>/licen[cs]e|OFL/i.test(f)).map(f=>f+'\n\n'+fs.readFileSync(path.join(out,'fonts',f),'utf8')).join('\n\n----\n\n'));
// The web app lives at /app with rules of its own: Google's sign-in window and Drive, and the one
// place the speech model comes from. Notes and speech have nowhere else to go.
const APP_CSP=["default-src 'self'","script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client","style-src 'self' 'unsafe-inline'","img-src 'self' data: blob: https://lh3.googleusercontent.com","font-src 'self' data:","media-src 'self' blob: data:","connect-src 'self' blob: data: https://www.googleapis.com https://accounts.google.com/gsi/","frame-src 'self' blob: https://accounts.google.com/gsi/","worker-src 'self' blob:","object-src 'none'","base-uri 'self'","form-action 'none'","frame-ancestors 'none'"].join('; ');
// The community page also needs Google's sign-in button, and nothing else.
const COMM_CSP="default-src 'none'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; img-src 'self' data:; font-src 'self'; connect-src 'self' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests";
// no-transform keeps Cloudflare from adding its visitor counter to our pages. The two priced pages get it in functions/_middleware.js.
fs.writeFileSync(path.join(out,'_headers'),`/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()
/fonts/*
  Cache-Control: public, max-age=31536000, immutable
/${cssName}
  Cache-Control: public, max-age=31536000, immutable
/${jsName}
  Cache-Control: public, max-age=31536000, immutable
/img/*
  Cache-Control: public, max-age=86400
/film/*
  Cache-Control: public, max-age=86400
/app/*
  ! Content-Security-Policy
  ! Referrer-Policy
  ! Permissions-Policy
  ! X-Frame-Options
  Content-Security-Policy: ${APP_CSP}
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(self), microphone=(self), geolocation=(), interest-cohort=()
  X-Frame-Options: DENY
  Cross-Origin-Opener-Policy: same-origin-allow-popups
  Cache-Control: public, max-age=0, must-revalidate
${[...(/data-price=/.test(pages[0].html)?[]:['/']),'/app/','/how-it-works','/privacy','/download','/source-code',...pages.filter(p=>apps.some(a=>a[0]===p.id)&&!/data-price=/.test(p.html)).map(p=>p.path),...(facts.terms?['/terms','/privacy-policy']:[])].map(p=>`${p}
  Cache-Control: ${p==='/app/'?'':'public, max-age=0, must-revalidate, '}no-transform
`).join('')}${facts.community?`/${commName}
  Cache-Control: public, max-age=31536000, immutable
/community
  Cache-Control: public, max-age=0, must-revalidate, no-transform
  ! Content-Security-Policy
  ! Referrer-Policy
  Content-Security-Policy: ${COMM_CSP}
  Referrer-Policy: strict-origin-when-cross-origin
  Cross-Origin-Opener-Policy: same-origin-allow-popups
`:''}https://:project.pages.dev/*
  X-Robots-Tag: noindex
https://:version.:project.pages.dev/*
  X-Robots-Tag: noindex
`);
console.log('built',pages.length,'pages');

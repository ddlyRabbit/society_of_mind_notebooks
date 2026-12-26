// Puts the web app at site/app from the apps' own shared code.
//   node site-src/app/build.mjs [folder that holds the app's web/]
// The shared code stays as it is in the repository. This build adds the sign-in
// screen, fills in the public web settings and makes the few changes in EDITS;
// each must match exactly once, so a change in the app is noticed here.
import fs from 'node:fs';import path from 'node:path';import {execFileSync} from 'node:child_process';import {createHash} from 'node:crypto';
const here=path.dirname(new URL(import.meta.url).pathname),root=path.resolve(here,'../..'),out=path.join(root,'site/app');
const S=JSON.parse(fs.readFileSync(path.join(here,'settings.json'),'utf8')),from=process.argv[2]||root,web=path.join(from,'web');
fs.rmSync(out,{recursive:true,force:true});fs.cpSync(web,out,{recursive:true});
// Not used on the web: phone and Microsoft parts, and the handwriting reader's pages.
for(const f of ['_headers','trocr-assets.mjs','meeting-runtime-notices','vendor/google-signin-ios.png','vendor/google-signin-ios-dark.png','microsoft-auth-redirect.html','native-pencil-host.js','trocr-worker.mjs','vendor/ocr','vendor/msal-browser-5.32.0.mjs','vendor/msal-redirect-bridge-5.32.0.mjs','vendor/msal-browser-LICENSE.md','vendor/msal-common-LICENSE.md','vendor/apple-signin.png','vendor/apple-signin-white.png'])fs.rmSync(path.join(out,f),{recursive:true,force:true});
const rel=JSON.parse(fs.readFileSync(path.join(root,'site-src/releases.json'),'utf8'));for(const k of ['terms','community'])rel.facts[k]=rel.facts[k]===true||rel.facts[k]==='preview'&&!process.argv.includes('--live');
const apps={mac:'soon',...Object.fromEntries(['ubuntu','android','ios','mac','windows'].filter(k=>rel[k]).map(k=>[k,rel[k].state!=='out'?'soon':rel.facts.drive[k]?'out':'next']))};
const read=f=>fs.readFileSync(path.join(out,f),'utf8'),write=(f,s)=>fs.writeFileSync(path.join(out,f),s);
const edit=(f,pairs)=>{let s=read(f);for(const [a,b] of pairs){if(a instanceof RegExp){a.lastIndex=0;if(!a.test(s))throw Error(f+' changed, look at this edit again: '+a);a.lastIndex=0;s=s.replace(a,b);continue;}if(s.split(a).length!==2)throw Error(f+' changed, look at this edit again: '+a.slice(0,90));s=s.replace(a,()=>b);}write(f,s);};
const EDITS={
 'src/app.js':[
  // No first-run questions or tour. The language only matters to the app that writes transcripts.
  ["if(!hasPrimaryLanguage())languageDialog();",""],
  ["if(!embedded&&!tour.open&&!tour.seen()&&current","if(false&&current"],
  ["window.confirm('Move this meeting and the notes on its pages to Trash?')","true"],
  ["button('×',()=>modal('Move page to Trash?',el('p','You can restore this page and all its marks from Trash.'),actions(button('Cancel',reopen),button('Move to Trash',async()=>{","button('×',async()=>{"],
  ["await showPage();reopen();scheduleSync();},'danger'))));del.disabled","await showPage();reopen();scheduleSync();toast('Moved to Trash.');});del.disabled"],
  ["el('p','Your original stays as it is. Recordings are not included.',{class:'muted small'}),actions(button('Cancel',close),button('Prepare PDF'","actions(button('Cancel',close),button('Save PDF'"],
  ["'Your PDF is ready. Choose Save to download it, or Share to choose an installed email, messaging or files app.'","'Ready.'"],
  ["  showPreparedPdf();\n }catch(e){if(signal.aborted)toast('Export cancelled. Original unchanged.')","  await deliver('save');\n }catch(e){if(signal.aborted)toast('Export cancelled.')"],
  ["el('p',selectedInk.length+' strokes selected. Drag inside the selection to move it, or resize here.'),field('Scale (%)',amount)","field('Scale (%)',amount)"],
  ["el('p','Saved in '+active.name),el('p','Meeting recordings are copied there too.',{class:'muted small'})","el('p','Saved in '+active.name)"],
  ["'Hides this folder in Notebooks on all your devices. It does not encrypt the files in your Drive. A forgotten password cannot be recovered.'","'Hides the folder. Doesn’t encrypt it. A forgotten password can’t be recovered.'"],
  ["'Protected. It locks when you close Notebooks, or with the lock button.'","'Protected.'"],
  ["'Private PDF imported. Original unchanged.'","'Imported.'"],
  // The floating recording bar must come back once the meeting is out of sight.
  ["continuous.setInset('section:'+key,null,null);}\n}","continuous.setInset('section:'+key,null,null);}\n if(!document.querySelector('.meeting-bar .meeting-live'))document.body.classList.remove('meeting-in-view');\n}"],
  ['const notebookLock=new NotebookLock(','globalThis.somWebReady=()=>globalThis.somWeb.attach({library,cloud,changed:id=>{if(current?.id===id)void refreshCurrentFromSync();scheduleSync(true);},authority:async id=>{const live=await library.get(id);if(!live||live.deleted||live.trashed||!await notebookLock.canRead(id))throw Error("Not readable now");const auth=await reliability.authority(live);return {doc:live,binding:auth.local?null:auth,lockTokens:[...(live.lockTokens||[])]};}});\nconst notebookLock=new NotebookLock('],['const webDrive=standaloneWeb?','const webDrive=globalThis.somWeb?.drive??(standaloneWeb?'],['config:webCloudConfig.google}):null;','config:webCloudConfig.google}):null);'],
  [' if(!pencilReady||!currentPage()||busy)return;\n const doc=current,page=currentPage(),d=doc.id,pg=page.id,language=cleanupLanguage;',' if(!currentPage())return;return toast(globalThis.somWeb.noInkText);\n const doc=current,page=currentPage(),d=doc.id,pg=page.id,language=cleanupLanguage;'],
  [" if(!canEditWorkspace()){blockedEdit();return;}\n if(!currentPage())return;const d=current.id"," return toast(globalThis.somWeb.noInkText);const d=current.id"]],
 // Recording stays; everything a model would do is pointed at the installed apps.
 'src/meeting-section.js':[
  // One bar for the whole meeting (web-player.js). The browser's own bar has no length to show.
  [/^import /m,"import {createPlayer} from './web-player.js';\nimport "],
  ["function resetPlayback(){playEpoch++;const node=body.querySelector('audio');if(node){node.pause();node.remove();}if(playURL){URL.revokeObjectURL(playURL);playURL=null;}}","let player=null;function resetPlayback(){playEpoch++;player?.close();player=null;body.querySelector('.meeting-recording')?.classList.remove('playing');}"],
  [/  resetPlayback\(\);const epoch=playEpoch,node=el\('audio'\);[\s\S]*?\n \}\n async function eraseAudio/,"  resetPlayback();if(!list.length)return;const epoch=playEpoch,mine=player=createPlayer({list,report,read:async(id,c)=>{const bytes=await getBytes(id,c);if(disposed||playEpoch!==epoch)throw Error('Stopped.');return bytes;}});host.append(mine.box);host.classList.add('playing');\n  const i=from?Math.max(0,list.findIndex(x=>x.id===from.id&&x.c.startMs+x.c.durationMs>from.ms)):0;await mine.start(i,from?Math.max(0,from.ms-list[i].c.startMs):0);\n }\n async function eraseAudio"],
  ["status.textContent=String(e?.message||e).slice(0,220);};","status.textContent=globalThis.somWeb.plain(e).slice(0,220);};"],
  ["processing:{state:'queued',pack:auto.pack,language:'auto',includeNotes:true,origin:installation}};\n   await save(RECORDINGS,id,meta);captureJournal","};\n   await save(RECORDINGS,id,meta);captureJournal"],
  [/\.\.\.\(localSpeechAllowed&&auto\.enabled\?/g,'...(localSpeechAllowed&&auto.enabled&&!aiStatus.recordsOnly?'],
  [/if\(ctx\.createProcessingJournal\)await enqueueMeetingProcessing\(await ctx\.createProcessingJournal\(id\)\);else scheduleAutomatic\(\);/g,''],
  ['if(retry.length&&aiStatus.ready&&ctx.canWrite())','if(retry.length&&aiStatus.ready&&!aiStatus.recordsOnly&&ctx.canWrite())'],
  ["summaryHelp=()=>{","summaryHelp=()=>{if(aiStatus.recordsOnly)return globalThis.somWeb.whatNext({recorded:finished().some(s=>s.elapsedMs>0),transcript:transcriptLines().length>0});"],
  ["sessionList().length?'The transcript appears here when your notes are ready.':'Record a meeting to get a transcript.'","''"],
  ['Delete this meeting’s audio everywhere? The transcript and summary stay.','Delete the audio for good?'],
  ['Copied, with the instructions. Paste it into ChatGPT or Claude, copy the answer, then press Paste summary.','Copied, instructions included.'],
  ['Nothing is copied yet. Copy the summary first, then click Paste summary.','Copy the summary first.'],
  [/Imported private recording\. Original stays unchanged\./g,'Imported.'],
  // A meeting that never got the microphone has nothing to resume and nothing saved.
  ['const more=finished().length>0;','const more=finished().some(s=>s.elapsedMs>0);'],
  ["state:'interrupted',reason:normalizeText(e.message,160)});}catch{}throw e;}\n }\n // An imported","state:'interrupted',reason:normalizeText(globalThis.somWeb.plain(e),160)});}catch{}throw e;}\n }\n // An imported"],
  ["button('Stop',()=>act(()=>control('stop')),{disabled:busy,primary:true}));","button('Stop',()=>act(()=>control('stop')),{disabled:busy,primary:true}),globalThis.somWeb.meter());"],
  // One sender (web-record.js) copies each finished piece to Drive as it is made.
  ["if(!journal)return onChunk(rec);await journal.putChunk(rec);","if(!journal)return onChunk(rec);await journal.putChunk(rec);if(get(RECORDINGS,id)?.syncAudio)void syncAudio(id);"],
  [/for\(const chunk of chunks\)\{if\(disposed\|\|signal\?\.aborted\)return;await assert\(\);await audioContext\(id\);const bytes=.*?return;\}\}\n.*?status\.textContent='Audio saved in your selected private cloud\.';/s,"const got=await globalThis.somWeb.sentSoFar(audioScope,id);if(!disposed)status.textContent=!got.ms?'The recording is saved in this browser and goes to your Google Drive once you’re signed in and online.':got.left?'Saved in your Google Drive up to '+fmt(got.ms)+'.':'Saved in your Google Drive.';"],
  ["'Audio remains on this device. '+String(e.message||e).slice(0,140)","'The recording is saved in this browser and goes to your Google Drive once you’re signed in and online.'"],
  ["disposed||busy||get(DELETED,meta.id)||meta.deviceKey!==installation","disposed||busy||await globalThis.somWeb.recordingElsewhere(meta.id)||get(DELETED,meta.id)||meta.deviceKey!==installation"],
  ["const stored=await storage.list(audioScope,meta.id);for(const rec of stored)await onChunk(rec);","await globalThis.somWeb.rescue(storage,audioScope,meta.id);const stored=await storage.list(audioScope,meta.id);for(const rec of stored)await onChunk(rec);"],
  ["'Browser recording ended or reloaded. Completed chunks are retained; any unfinished audio is a gap.'","globalThis.somWeb.CLOSED"]],
 'src/meeting-capture.js':[
  // Where the browser can't write AAC, plain MP4 means Opus inside MP4, which
  // fewer players read than WebM. MP4 without a named sound format comes last.
  ["'audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'","'audio/mp4;codecs=mp4a.40.2','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus','audio/mp4'"],
  // The next piece starts before the last one ends, so no word is lost between
  // them, and every second is drafted (web-record.js) in case the tab closes.
  [/ begin\(\)\{\n[\s\S]*?\n stopTracks\(\)\{/,()=>fs.readFileSync(path.join(here,'recorder.txt'),'utf8').trimEnd()+'\n stopTracks(){'],
  ['const {scope,id,consent,docId,sectionId,journal}=options;','const {scope,id,consent,docId,sectionId,journal}=options;let over;globalThis.somWeb?.holdRecording(id,new Promise(r=>over=r));options={...options,onState:s=>{if(!["starting","recording","paused"].includes(s.state))over();return hooks.onState?.(s);},onChunk:c=>hooks.onChunk?.(c)};'],
  ['export async function beginCapture(options){','export async function beginCapture(options){const hooks=options;']],
 // Only Chromium browsers can share a tab's sound.
 'src/meeting-online-capture.js':[["return !mobile&&typeof","return !mobile&&navigator.userAgentData&&typeof"]],
 // Short text and no steps in between: things that can be undone just happen.
 'src/reliability-ui.js':[
  ["async function moveDocument(doc){const authorize=await guard(doc);modal('Move to Trash?',el('p','You can restore this document and all its annotations from Trash.'),actions(button('Cancel',close),button('Move to Trash',async()=>{await authorize();await library.trashDocument(doc.id);if(getCurrent()?.id===doc.id)await clearCurrent();close();await refreshLibrary();scheduleSync();toast('Moved to Trash.');},'danger')));}","async function moveDocument(doc){const authorize=await guard(doc);await authorize();await library.trashDocument(doc.id);if(getCurrent()?.id===doc.id)await clearCurrent();await refreshLibrary();scheduleSync();toast('Moved to Trash.');}"],
  ["body.append(el('p','Recover notebooks, notebook pages and source references. Original PDFs and private cloud history are never deleted here. Permanent removal hides the item on all compatible synced devices.',{class:'muted'}));",""],
  ["'Trash is empty for your accessible storage accounts.'","'Trash is empty.'"],
  ["button('Remove permanently…',async()=>{const authorize=await guard(doc),confirm=input('');modal('Remove permanently',el('p','Type DELETE PERMANENTLY to remove this item from the app. This cannot be undone here. Immutable private storage history is retained; no original source file is erased.'),confirm,actions(button('Cancel',showTrash),button('Remove permanently',async()=>{await authorize();await library.purgeTrash(doc.id,scope,id,confirm.value);await refreshLibrary();scheduleSync();await showTrash();},'danger')));})","button('Delete for good',async()=>{const authorize=await guard(doc);if(!globalThis.confirm('Delete for good?'))return;await authorize();await library.purgeTrash(doc.id,scope,id,'DELETE PERMANENTLY');await refreshLibrary();scheduleSync();await showTrash();})"],
  ["button('Export recovery copy…'","button('Export'"]],
 'src/link-import.js':[
  // Browsers may not read most other sites, so our own server fetches the PDF (functions/api/link.js).
  ["const FALLBACK='Open the page in your browser, use Print > Save as PDF (or Share > Print on mobile), then choose Import PDF here.';","const FALLBACK='Download it yourself, then press Import PDF.';"],
  ["let u;try{u=new URL(String(raw).trim());}catch{throw Error('Enter a valid public HTTPS link.');}","let u;try{u=new URL(String(raw).trim());if(u.protocol==='http:')u=new URL(u.href.replace(/^http:/,'https:'));}catch{throw Error('That isn’t a web address.');}"],
  ["'Only public HTTPS links without credentials, IP addresses, private hosts or unusual ports are supported.'","'Only public web links work.'"],
  ["try{r=await fetch(u.href,{signal:ctl.signal,credentials:'omit',mode:'cors',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',headers:{Accept:'application/pdf, text/html, application/xhtml+xml'}});}catch(error){if(signal?.aborted)throw error;if(ctl.signal.aborted)throw fallback('Link capture timed out.');let e=fallback('The page does not allow a private cross-origin download here.');e.webBlocked=true;throw e;}","try{r=await globalThis.somWeb.link(u.href,ctl.signal);}catch(error){if(signal?.aborted)throw error;if(ctl.signal.aborted)throw fallback('That took too long.');throw error;}"],
  ["total=Number(r.headers.get('content-length'))||0;","total=Number(r.headers.get('x-size'))||0;"]],
 'src/web-google-drive.js':[
  ["needsAuthorization:()=>!active()","pass:()=>active()?grant.accessToken:null,needsAuthorization:()=>!active()"],
  ['fields=user(permissionId,displayName)','fields=user(permissionId,displayName,emailAddress)'],
  ['makeId=()=>crypto.randomUUID()}={}){','makeId=()=>crypto.randomUUID(),hint=()=>null,onIdentity=()=>{}}={}){'],
  ['return {accountId:u.permissionId,displayName:cleanName(u.displayName)};','onIdentity({email:typeof u.emailAddress===\'string\'?u.emailAddress.slice(0,254):null});return {accountId:u.permissionId,displayName:cleanName(u.displayName)};'],
  // Someone who signed in here before is not asked to choose an account again.
  ["client.requestAccessToken({prompt:mode==='full'?'select_account consent':'select_account',","const known=hint();client.requestAccessToken({prompt:mode==='full'?'select_account consent':known?'':'select_account',...(known?{login_hint:known}:{}),"]],
 'notebooks-sw.js':[["new URL('index.html',base)","new URL('./',base)"]],
 'notebooks.webmanifest':[['"start_url":"./index.html"','"start_url":"./"']],
 'index.html':[
  ['<div class="asidehead"><h1>Notebooks</h1>','<div class="asidehead"><img class="mark" src="./notebooks-192.png" width="30" height="30" alt=""><h1>Notebooks</h1>'],
  ['placeholder="Paste a link to save as PDF"','placeholder="Paste a link to a PDF"'],
  ['<button id="languageOpen" class="link">','<button id="languageOpen" class="link" hidden>'],
  ['<button id="tourOpen" class="link">','<button id="tourOpen" class="link" hidden>'],
  ...(rel.facts.community?[['<button id="trashOpen" class="link">Trash</button>','<button id="trashOpen" class="link">Trash</button><a class="link" href="../community" target="_blank">Community</a>']]:[]),
  ['<title>SoM Notebooks</title>','<title>Notebooks on the web</title><meta name="robots" content="noindex"><meta name="description" content="Open your Notebooks in the browser. Sign in with Google.">'],
  ['<link rel="stylesheet" href="./style.css">','<link rel="stylesheet" href="./style.css"><link rel="stylesheet" href="./gate.css">'],
  ['</head><body>','</head><body class="at-door">'+fs.readFileSync(path.join(here,'door.html'),'utf8').trim()+'<div id="appBody" hidden>'],
  ['<script type="module" src="./src/app.js"></script>','</div><script type="module" src="./src/web-gate.js"></script>']]
};
for(const f of fs.readdirSync(path.join(here,'without-ai')))fs.copyFileSync(path.join(here,'without-ai',f),path.join(out,f==='trocr.mjs'?f:'src/'+f));
for(const [f,p] of Object.entries(EDITS))edit(f,p);
// One mark everywhere: the web app wears the site's own icon.
for(const [a,b] of [['icon.png','notebooks-192.png'],['icon-512.png','notebooks-512.png']])fs.copyFileSync(path.join(root,'site',a),path.join(out,b));
fs.copyFileSync(path.join(here,'gate.css'),path.join(out,'gate.css'));fs.copyFileSync(path.join(here,'gate.js'),path.join(out,'src/web-gate.js'));for(const f of ['web-record.js','web-player.js'])fs.copyFileSync(path.join(here,f),path.join(out,'src',f));
write('src/web-cloud-config.js',`// Public identifiers only. Written by site-src/app/build.mjs.\nexport const webCloudConfig=Object.freeze({google:Object.freeze({enabled:${S.signIn},origin:${JSON.stringify(S.origin)},clientId:${JSON.stringify(S.clientId)}}),membership:Object.freeze({enabled:false}),microsoft:Object.freeze({enabled:false})});\nexport const webApps=Object.freeze(${JSON.stringify(apps)});\n/** The version of the terms to accept, or nothing while there are none. */\nexport const TERMS=${JSON.stringify(rel.facts.terms?/TERMS = '([\d.a-z-]+)'/.exec(fs.readFileSync(path.join(root,'site-src/community/settings.js'),'utf8'))[1]:'')};\nexport const PRIVACY=${JSON.stringify(rel.facts.terms?/PRIVACY = '([\d.a-z-]+)'/.exec(fs.readFileSync(path.join(root,'site-src/community/settings.js'),'utf8'))[1]:'')};\n`);
// Leave out every script the web app can't reach, the AI engines above all.
const seen=new Set(),walk=f=>{f=path.normalize(f);if(seen.has(f)||!fs.existsSync(path.join(out,f)))return;seen.add(f);if(!/\.(js|mjs)$/.test(f))return;for(const m of read(f).matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]|new URL\(\s*['"](\.{1,2}\/[^'"]+\.m?js)['"]/g))walk(path.join(path.dirname(f),m[1]||m[2]));};
walk('src/web-gate.js');walk('src/notebooks-home.js');
for(const f of fs.readdirSync(out,{recursive:true}).map(String))if(/^(src|vendor)\/.*\.m?js$|^[^/]+\.mjs$/.test(f)&&!seen.has(path.normalize(f)))fs.rmSync(path.join(out,f));
for(const f of fs.readdirSync(path.join(out,'src')))if(/ggml|qwen|asr|trocr|vad|native-inference/.test(f))throw Error('An AI part is still in the web app: '+f);
// The files kept for opening quickly next time: everything small and public.
const list=fs.readdirSync(out,{recursive:true}).map(String).filter(f=>fs.statSync(path.join(out,f)).isFile()&&!/^notebooks-sw/.test(f)).sort(),lazy=[],h=createHash('sha256');
for(const f of ['notebooks-sw.js',...list,...lazy]){h.update(f+'\0');h.update(fs.readFileSync(path.join(out,f)));}
write('notebooks-sw-assets.js',`// Written by site-src/app/build.mjs. Public files only.\nconst SHELL_VERSION=${JSON.stringify(h.digest('hex').slice(0,20))};\nconst SHELL_FILES=${JSON.stringify(list.map(f=>f==='index.html'?'./':f),null,1)};\nconst LAZY_SHELL_FILES=${JSON.stringify(lazy)};\n`);
console.log('web app:',list.length,'files',Math.round(list.reduce((n,f)=>n+fs.statSync(path.join(out,f)).size,0)/1024),'KB');

// Puts the web app at site/app from the apps' own shared code.
//   node site-src/app/build.mjs [folder that holds the app's web/]
// The shared code stays as it is in the repository. This build adds the sign-in
// screen, fills in the public web settings and makes the few changes in EDITS;
// each must match exactly once, so a change in the app is noticed here.
import fs from 'node:fs';import path from 'node:path';import {execFileSync} from 'node:child_process';import {createHash} from 'node:crypto';
const here=path.dirname(new URL(import.meta.url).pathname),root=path.resolve(here,'../..'),out=path.join(root,'site/app');
const S=JSON.parse(fs.readFileSync(path.join(here,'settings.json'),'utf8')),from=process.argv[2]||root,web=path.join(from,'web');
fs.rmSync(out,{recursive:true,force:true});fs.cpSync(web,out,{recursive:true,filter:f=>!/[\\/]vendor[\\/]meeting-/.test(f)}); // the installed apps' speech files, made on a developer's disk
// Not used on the web: phone and Microsoft parts, and the handwriting reader's pages.
for(const f of ['_headers','meeting-runtime-notices','vendor/google-signin-ios.png','vendor/google-signin-ios-dark.png','microsoft-auth-redirect.html','native-pencil-host.js','vendor/msal-browser-5.32.0.mjs','vendor/msal-redirect-bridge-5.32.0.mjs','vendor/msal-browser-LICENSE.md','vendor/msal-common-LICENSE.md','vendor/apple-signin.png','vendor/apple-signin-white.png'])fs.rmSync(path.join(out,f),{recursive:true,force:true});
const rel=JSON.parse(fs.readFileSync(path.join(root,'site-src/releases.json'),'utf8'));for(const k of ['terms','community'])rel.facts[k]=rel.facts[k]===true||rel.facts[k]==='preview'&&!process.argv.includes('--live');
const apps={mac:'soon',...Object.fromEntries(['ubuntu','android','ios','mac','windows'].filter(k=>rel[k]).map(k=>[k,rel[k].state!=='out'?'soon':rel.facts.drive[k]?'out':'next']))};
const read=f=>fs.readFileSync(path.join(out,f),'utf8'),write=(f,s)=>fs.writeFileSync(path.join(out,f),s);
const edit=(f,pairs)=>{let s=read(f);for(const [a,b] of pairs){if(a instanceof RegExp){a.lastIndex=0;if(!a.test(s))throw Error(f+' changed, look at this edit again: '+a);a.lastIndex=0;s=s.replace(a,b);continue;}if(s.split(a).length!==2)throw Error(f+' changed, look at this edit again: '+a.slice(0,90));s=s.replace(a,()=>b);}write(f,s);};
const EDITS={
 'src/app.js':[
  // No engine here, so no graphics chip to try.
  ["import {installSpeechChipTrial} from './speech-chip.js';\n",""],[/installSpeechChipTrial\(\{busy:.*?\}\);scheduleSync\(\);/s,"scheduleSync();"],
  ["async function autoCleanup(){\n","async function autoCleanup(){\n if(currentPage())toast(globalThis.somWeb.noInkText);return;\n"],
  // The welcome is the same as in the apps; the tour does not start by itself.
  ["if(!embedded&&!tour.open&&!tour.seen()&&current","if(false&&current"],
  ["'Your PDF is ready. Choose Save to download it, or Share to choose an installed email, messaging or files app.'","'Ready.'"],
  ["else await deliver('save');\n }catch(e){if(signal.aborted)toast('Export cancelled. Original unchanged.')","else await deliver('save');\n }catch(e){if(signal.aborted)toast('Export cancelled.')"],
  ["el('p',selectedInk.length+' strokes selected. Drag inside the selection to move it, or resize here.'),field('Scale (%)',amount)","field('Scale (%)',amount)"],
  ["'Hides this folder in Notebooks on all your devices. It does not encrypt the files in your Drive. A forgotten password cannot be recovered.'","'Hides the folder. Doesn’t encrypt it. A forgotten password can’t be recovered.'"],
  ["'Protected. It locks when you close Notebooks, or with the lock button.'","'Protected.'"],
  ["'Private PDF imported. Original unchanged.'","'Imported.'"],
  // The floating recording bar must come back once the meeting is out of sight.
  ['const notebookLock=new NotebookLock(','globalThis.somWebReady=()=>globalThis.somWeb.attach({library,cloud,changed:id=>{if(current?.id===id)void refreshCurrentFromSync();scheduleSync(true);},authority:async id=>{const live=await library.get(id);if(!live||live.deleted||live.trashed||!await notebookLock.canRead(id))throw Error("Not readable now");const auth=await reliability.authority(live);return {doc:live,binding:auth.local?null:auth,lockTokens:[...(live.lockTokens||[])]};}});\nconst notebookLock=new NotebookLock('],['const webDrive=standaloneWeb?','const webDrive=globalThis.somWeb?.drive??(standaloneWeb?'],['config:webCloudConfig.google}):null;','config:webCloudConfig.google}):null);'],
  [" if(!canEditWorkspace()){blockedEdit();return;}\n if(!currentPage())return;const d=current.id"," return toast(globalThis.somWeb.noInkText);const d=current.id"]],
 // Recording stays; everything a model would do is pointed at the installed apps.
 'src/meeting-section.js':[
  [/const plainMic=e=>.*?;\n/,"const plainMic=e=>globalThis.somWeb.plain(e);\n"],
  ["status.textContent=String(e?.message||e).slice(0,220);};","status.textContent=globalThis.somWeb.plain(e).slice(0,220);};"],
  [/\.\.\.\((?:notes|localSpeechAllowed&&auto\.enabled)\?\{processing:\{[^}]*\}\}:\{awaitsNotes:true\}\)/g,'...({})'],
  [/if\(ctx\.createProcessingJournal\)await enqueueMeetingProcessing\(await ctx\.createProcessingJournal\(id\)\);else scheduleAutomatic\(\);/g,''],
  ['if(retry.length&&aiStatus.ready&&ctx.canWrite())','if(retry.length&&aiStatus.ready&&!aiStatus.recordsOnly&&ctx.canWrite())'],
  ["summaryHelp=()=>{","summaryHelp=()=>{if(aiStatus.recordsOnly)return globalThis.somWeb.whatNext({recorded:finished().some(s=>s.elapsedMs>0),transcript:transcriptLines().length>0});"],
  ["sessionList().length?'The transcript appears here when your notes are ready.':'Record a meeting to get a transcript.'","''"],
  // A meeting that never got the microphone has nothing to resume and nothing saved.
  ['const more=finished().length>0;','const more=finished().some(s=>s.elapsedMs>0);'],
  ["if(!disposed)render();});},{disabled:busy,primary:true}));","if(!disposed)render();});},{disabled:busy,primary:true}),globalThis.somWeb.meter());"],
  // One sender (web-record.js) copies each finished piece to Drive as it is made.
  ["if(!journal)return onChunk(rec);await journal.putChunk(rec);","if(!journal)return onChunk(rec);await journal.putChunk(rec);if(get(RECORDINGS,id)?.syncAudio)void syncAudio(id);"],
  [/async function moveSound\(id,session,audio,cloud\)\{\n.*?\n \}\n/s,"async function moveSound(id,session,audio,cloud){\n  if(await cloud.checkDeleted(id)){await purgeNative(audio.scope,id);if(!get(DELETED,id)&&ctx.canWrite())await save(DELETED,id,{recordingId:id,deletedAt:Date.now(),permanent:true});return;}\n  if(!(await storage.have(audio.scope,id)).size)return;const got=await globalThis.somWeb.sentSoFar(audio.scope,id);if(!disposed)status.textContent=!got.ms?'The recording is saved in this browser and goes to your Google Drive once you’re signed in and online.':got.left?'Saved in your Google Drive up to '+fmt(got.ms)+'.':'Saved in your Google Drive.';\n }\n"],
  ["'Audio sync incomplete. '+String(e.message||e).slice(0,140)","'The recording is saved in this browser and goes to your Google Drive once you’re signed in and online.'"],
  ["disposed||busy||get(DELETED,meta.id)||meta.deviceKey!==installation","disposed||busy||await globalThis.somWeb.recordingElsewhere(meta.id)||get(DELETED,meta.id)||meta.deviceKey!==installation"],
  ["const stored=await storage.list(audioScope,meta.id);for(const rec of stored)await onChunk(rec);","await globalThis.somWeb.rescue(storage,audioScope,meta.id);const stored=await storage.list(audioScope,meta.id);for(const rec of stored)await onChunk(rec);"],
  ["'The import did not finish. What was imported is kept.':'Notebooks closed while this was being recorded. Everything up to then is saved.'}","'The import did not finish. What was imported is kept.':globalThis.somWeb.CLOSED}"]],
 'src/meeting-capture.js':[
  // Every second is drafted (web-record.js) in case the tab closes.
  ["bytesSoFar+=event.data.size;parts.push(event.data);","bytesSoFar+=event.data.size;parts.push(event.data);globalThis.somWeb?.part({id:this.id,index,startMs:start,mime,...(this.source?{source:this.source}:{})},event.data);"],
  ["await this.store.put(this.scope,this.id,row,bytes);await this.onChunk?.(row);","await this.store.put(this.scope,this.id,row,bytes);await this.onChunk?.(row);globalThis.somWeb?.partDone(this.id,index);"],
  // Firefox: no recording, and no timer, before sound comes in.
  ["async start(){if(this.closed)throw Error('Recording closed');this.begin();}","async start(){if(this.closed)throw Error('Recording closed');await globalThis.somWeb?.ready(this.stream);if(!this.closed)this.begin();}"],
  ["{once:true});this.begin();}\n async stop(","{once:true});await globalThis.somWeb?.ready(this.stream);if(!this.closed)this.begin();}\n async stop("],
  ['const {scope,id,consent,docId,sectionId,journal}=options;','const {scope,id,consent,docId,sectionId,journal}=options;let over;globalThis.somWeb?.holdRecording(id,new Promise(r=>over=r));options={...options,onState:s=>{if(!["starting","recording","paused"].includes(s.state))over();return hooks.onState?.(s);},onChunk:c=>hooks.onChunk?.(c)};'],
  ['export async function beginCapture(options){','export async function beginCapture(options){const hooks=options;']],
 // Only Chromium browsers can share a tab's sound.
 'src/meeting-online-capture.js':[["return !mobile&&typeof","return !mobile&&navigator.userAgentData&&typeof"]],
 // Short text and no steps in between: things that can be undone just happen.
 // No model of any kind in a browser.
 'src/handwriting.js':[["const onComputer=async()=>(await import('./meeting-native-inference.js')).probeComputerGemma();","const onComputer=async()=>({available:false});"]],
 'src/reliability-ui.js':[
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
  // The sign-in is kept by web-gate.js. Coming back without a pass that still runs is the same as one that
  // ran out while the app was open: the account is known, and nothing can be sent until the next sign-in.
  ["needsAuthorization:()=>!active()","known,resume,take,verify,pass:()=>active()?grant.accessToken:null,needsAuthorization:()=>!active()"],
  [" const onlyGoogle=p=>{",` const known=v=>accountPattern.test(v?.id||'')&&idPattern.test(v?.folder||'');
 const runs=v=>typeof v?.token==='string'&&!!v.token&&v.token.length<=8192&&!dead.has(v.token)&&v.until>now()&&v.until<=now()+3600000;
 // With expiresAt 0 the provider asks Google whose pass it is before it uses it.
 const hold=v=>{grant={accessToken:v.token,grantedScopes:[SCOPE],expiresAt:v.until,accountId:record.accountId,displayName:record.displayName,mode:'selected'};record={...record,accessToken:null,expiresAt:0};};
 function resume(v){if(record||grant||auth||connecting||!known(v))throw Error('Sign in again.');record={provider:'google',mode:'selected',learnOwner:context,learnEpoch:epoch,accountId:v.id,displayName:cleanName(v.name),folderId:v.folder,accessToken:null,expiresAt:0};if(runs(v))hold(v);}
 /** A newer pass for the same account, from another tab. */
 const take=v=>{if(!record||record.accountId!==v?.id||active()||auth||connecting||!runs(v))return false;hold(v);return true;};
 /** Drops a pass that Google no longer accepts, or that is someone else's. */
 async function verify(){const g=grant;if(!g)return;try{const r=await fetcher(ABOUT,{headers:apiHeaders(g.accessToken),credentials:'omit',redirect:'error',cache:'no-store'});if(!r.ok&&r.status!==401)return;const id=r.ok?(await r.json())?.user?.permissionId:null;if(grant===g&&id!==g.accountId)invalidate();}catch{/* offline: Drive is asked again before anything is sent */}}
 const onlyGoogle=p=>{`],
  // Our server renews the pass where it can (functions/api/pass.js). The first sign-in then brings a code for it, not a pass.
  ["const client=windowObj.google.accounts.oauth2.initTokenClient({","const coded=mode==='selected'&&codes(),client=windowObj.google.accounts.oauth2[coded?'initCodeClient':'initTokenClient']({...(coded?{ux_mode:'popup',...(hint()?{login_hint:hint()}:{select_account:true})}:{}),"],
  ["const candidate=checkGrant(response,","const candidate=checkGrant(coded?await trade(response,state):response,"],
  ["   if(!active(mode)){\n    if(!interactive)throw errorReconnect();","   if(!active(mode)&&!interactive&&mode==='selected'&&record){const v=await renew();if(v&&record?.accountId===v.id&&!active(mode)&&runs(v))hold(v);}\n   if(!active(mode)){\n    if(!interactive)throw errorReconnect();"],
  [" const invalidate=()=>{grant=null;"," const dead=new Set();\n const invalidate=()=>{if(grant){dead.add(grant.accessToken);onLost(grant.accessToken);}grant=null;"],
  ["expiresAt:Math.min(c.expiresAt||0,grant.expiresAt)};\n","expiresAt:Math.min(c.expiresAt||0,grant.expiresAt)};\n   onKeep({id:record.accountId,name:record.displayName,folder:record.folderId,token:grant.accessToken,until:grant.expiresAt});\n"],
  ['fields=user(permissionId,displayName)','fields=user(permissionId,displayName,emailAddress)'],
  ['makeId=()=>crypto.randomUUID()}={}){','makeId=()=>crypto.randomUUID(),hint=()=>null,onIdentity=()=>{},onKeep=()=>{},onLost=()=>{},renew=async()=>null,codes=()=>false,trade=async r=>r}={}){'],
  ['return {accountId:u.permissionId,displayName:cleanName(u.displayName)};','onIdentity({email:typeof u.emailAddress===\'string\'?u.emailAddress.slice(0,254):null});return {accountId:u.permissionId,displayName:cleanName(u.displayName)};'],
  // Someone who signed in here before is not asked to choose an account again.
  ["client.requestAccessToken({prompt:mode==='full'?'select_account consent':'select_account',","const known=hint();if(coded)client.requestCode();else client.requestAccessToken({prompt:mode==='full'?'select_account consent':known?'':'select_account',...(known?{login_hint:known}:{}),"]],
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
for(const f of fs.readdirSync(path.join(here,'without-ai')))fs.copyFileSync(path.join(here,'without-ai',f),path.join(out,'src/'+f));
for(const [f,p] of Object.entries(EDITS))edit(f,p);
// An edit may match once and still land in the wrong place.
for(const f of Object.keys(EDITS).filter(f=>f.endsWith('.js')))try{execFileSync(process.execPath,['--input-type=module','--check','-'],{input:read(f),stdio:['pipe','ignore','pipe']});}catch(e){throw Error(f+' is broken by an edit: '+String(e.stderr).slice(0,500));}
// One mark everywhere: the web app wears the site's own icon.
for(const [a,b] of [['icon.png','notebooks-192.png'],['icon-512.png','notebooks-512.png']])fs.copyFileSync(path.join(root,'site',a),path.join(out,b));
fs.copyFileSync(path.join(here,'gate.css'),path.join(out,'gate.css'));fs.copyFileSync(path.join(here,'gate.js'),path.join(out,'src/web-gate.js'));for(const f of ['web-record.js'])fs.copyFileSync(path.join(here,f),path.join(out,'src',f));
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

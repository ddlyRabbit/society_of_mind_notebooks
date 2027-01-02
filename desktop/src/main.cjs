'use strict';
const {spawn}=require('node:child_process');
const electron=require('electron'),{app,BrowserWindow,protocol,session,ipcMain,dialog,shell,safeStorage,Menu,clipboard,ClipboardItem}=electron;
const path=require('node:path'),fs=require('node:fs/promises'),fss=require('node:fs'),{Readable}=require('node:stream');
const {Workspace}=require('./workspace.cjs'),{CopiedFile}=require('./copied-file.cjs'),{LocalModels}=require('./model-runtime.cjs'),{WindowPlace}=require('./window-place.cjs'),{SiteUpdates}=require('./updates.cjs'),{signupPlaces,siteServer}=require('./places.cjs'),{WebCapture}=require('./web-capture.cjs'),{GoogleDrive,SecretStore}=require('./google-drive.cjs');
const SCHEME='som-app',ORIGIN='som-app://notebooks',URL=ORIGIN+'/index.html';
protocol.registerSchemesAsPrivileged([{scheme:SCHEME,privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:false,allowServiceWorkers:false,stream:true}}]);
const root=path.resolve(__dirname,'../../web');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.wasm':'application/wasm','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.txt':'text/plain','.webmanifest':'application/manifest+json','.pcm':'application/octet-stream','.bin':'application/octet-stream'};
const CSP="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob: data:; connect-src 'self'; frame-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none'";
let win=null,workspace=null,models=null,updates=null,capture=null,drive=null,driveReady=false;
// Explicit private diagnostic profile, chosen by the process owner. This is
// evaluated before any Chromium/profile storage or single-instance lock.
const profileArg=process.argv.find(x=>x.startsWith("--som-private-test-profile="));
if(profileArg){const dir=profileArg.slice("--som-private-test-profile=".length);if(!path.isAbsolute(dir)||dir===path.parse(dir).root)throw Error("Invalid private test profile");fss.mkdirSync(dir,{recursive:true,mode:0o700});app.setPath("userData",dir);}
// On Linux the red lines under words need a spelling list, which Chromium fetches from Google by itself as it starts. Not before
// the person has signed in to Google, unless the list is here already; after signing in it comes with the next start.
let noSpelling=false;
if(process.platform==='linux'&&!app.commandLine.hasSwitch('host-resolver-rules')){
 const dir=app.getPath('userData');try{noSpelling=!fss.existsSync(path.join(dir,'secrets','google-refresh.bin'))&&!(fss.existsSync(path.join(dir,'Dictionaries'))&&fss.readdirSync(path.join(dir,'Dictionaries')).some(n=>n.endsWith('.bdic')));}catch{}
 if(noSpelling)app.commandLine.appendSwitch('host-resolver-rules','MAP redirector.gvt1.com ~NOTFOUND');
}
// The engines that listen and write.
const nativeRoot=app.isPackaged?path.join(process.resourcesPath,'native-bin'):path.resolve(__dirname,'..',process.platform==='win32'?'native-win/'+process.arch:'native-bin');
// Everything that only Windows has, before anything is stored.
const windows=process.platform==='win32'?new (require('./windows.cjs').Windows)({electron,binDir:nativeRoot,test:Boolean(profileArg)}):null;
// Everything that only a Mac has. Nothing of it runs elsewhere.
const mac=process.platform==='darwin'?new (require('./mac.cjs').Mac)({electron,dir:app.getPath('userData')}):null;
const awake=mac?null:new (require('./awake.cjs').Awake)({powerSaveBlocker:electron.powerSaveBlocker,jobs:()=>models?.jobs.size||0});
function trusted(u){try{const x=new globalThis.URL(u);return x.protocol===SCHEME+':'&&x.host==='notebooks'&&x.pathname==='/index.html';}catch{return false;}}
function check(event){if(!win||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||!trusted(event.senderFrame.url))throw Error('Untrusted desktop request');}
function openExternal(raw){const u=new globalThis.URL(raw);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.href.length>8192)throw Error('Only ordinary web links can open in your browser');return shell.openExternal(u.href);}
function ipc(prefix,allowed,target){for(const method of allowed)ipcMain.handle('som:'+prefix+':'+method,async(event,args)=>{check(event);if(!args||typeof args!=='object'||Array.isArray(args))throw Error('Invalid desktop request');try{return await target()[method](args);}catch(e){throw Error(typeof e?.message==='string'&&/^[A-Za-z0-9 .,():'-]{1,200}$/.test(e.message)?e.message:'Desktop operation failed. Your work is retained.');}});}
async function fileHandler(request){try{const u=new globalThis.URL(request.url);if(u.host!=='notebooks'||request.method!=='GET'||u.username||u.password||u.port)return new Response('',{status:404});const given=mac?.take(u.pathname);if(given)return new Response(Readable.toWeb(fss.createReadStream(given)),{headers:{'Content-Type':'application/pdf','Cache-Control':'no-store'}});const parts=decodeURIComponent(u.pathname).split('/').filter(Boolean);if(parts.some(p=>p==='.'||p==='..'||p.includes('\\')||p.includes('\0')))return new Response('',{status:404});const p=path.resolve(root,...(parts.length?parts:['index.html']));if(!p.startsWith(root+path.sep))return new Response('',{status:404});const st=await fs.lstat(p);if(!st.isFile()||st.isSymbolicLink())return new Response('',{status:404});if(!app.isPackaged&&!(await fs.realpath(p)).startsWith((await fs.realpath(root))+path.sep))return new Response('',{status:404});const mime=MIME[path.extname(p).toLowerCase()]||'application/octet-stream';return new Response(Readable.toWeb(fss.createReadStream(p)),{headers:{'Content-Type':mime,'Content-Security-Policy':CSP,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cache-Control':'no-store','Content-Length':String(st.size)}});}catch{return new Response('',{status:404});}}
async function start(){
 await app.whenReady();if(noSpelling)session.defaultSession.setSpellCheckerLanguages([]);if(!mac)Menu.setApplicationMenu(null);protocol.handle(SCHEME,fileHandler);const ses=session.defaultSession;
 ses.setPermissionCheckHandler((contents,permission,origin,details)=>contents===win?.webContents&&permission==='media'&&origin.replace(/\/$/,'')===ORIGIN);
 // Pressing Record, or opening the camera, is the person's yes. Ubuntu has no question of its
 // own for it; macOS asks by itself, once, in its own words. Windows has a switch for all apps.
 ses.setPermissionRequestHandler(async(contents,permission,callback,details)=>{
  const kinds=Array.isArray(details.mediaTypes)?details.mediaTypes:[];if(contents!==win?.webContents||permission!=='media'||!trusted(contents.getURL())||kinds.length!==1||!['audio','video'].includes(kinds[0]))return callback(false);
  try{callback(mac&&!profileArg?await mac.media(kinds[0]):windows&&!profileArg?await windows.media(kinds[0]):true);}catch{callback(false);}});
 // No public web content, authentication in a remote webview, screen capture,
 // arbitrary IPC, or automatic file downloads in this local renderer.
 ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,callback)=>callback({cancel:true}));
 ses.on('will-download',(_event,item)=>{item.cancel();});
 const dir=app.getPath('userData');
 workspace=new Workspace({dir:path.join(dir,'workspace-native'),dialog,shell,window:()=>win});await workspace.init();
 // Ubuntu's own Firefox may not look into hidden folders, so there the copy waits beside other downloads.
 workspace.copied=new CopiedFile({dir:process.platform==='linux'&&!profileArg?path.join(app.getPath('downloads'),'Notebooks copy'):path.join(dir,'copied'),note:path.join(dir,'copied-file.json'),write:items=>clipboard.write([new ClipboardItem(items)])});workspace.copied.clear();
 // What Ubuntu holds for an app that has closed cannot be pasted any more. A Mac keeps it.
 if(process.platform==='linux')app.on('will-quit',()=>workspace.copied.clear());
 // Explicit private diagnostic package may enable candidate UI, not installed
 // readiness. Production remains unset pending signed admission.
 let admission=false;try{const cfg=JSON.parse(await fs.readFile(path.join(nativeRoot,'build-admission.json'),'utf8'));admission=cfg?.privateTester===true&&cfg?.platform===process.platform&&cfg?.nativeCPUCompiled===true;}catch{}
 models=new LocalModels({dir:windows?.models||path.join(dir,'meeting-models-v1'),binDir:nativeRoot,fixtures:app.isPackaged?path.join(process.resourcesPath,'fixtures'):path.resolve(__dirname,'../../android/app/src/main/speechNotices'),admission,...(profileArg&&process.env.SOM_TEST_MEMORY?{memory:Number(process.env.SOM_TEST_MEMORY),processorToo:process.env.SOM_TEST_GEMMA_PROCESSOR==='1'}:{}),...(profileArg&&process.env.SOM_TEST_NEURAL==='1'?{neural:true,neuralAnyway:true,quiet:3000}:{}),emit:e=>{(mac||awake).progress(e);if(win&&!win.isDestroyed())win.webContents.send('som:modelProgress',e);}});
 if(mac)mac.models=models;void models.retire();
 updates=new SiteUpdates({shell,version:app.getVersion(),app:mac?'mac':windows?'windows':'ubuntu',store:process.windowsStore===true,source:!mac&&!windows&&fss.existsSync('/etc/apt/sources.list.d/notebooks.sources')});
 capture=new WebCapture({electron,emit:e=>{if(win&&!win.isDestroyed())win.webContents.send('som:captureProgress',e);}});
 // The client file can ship inside the app, or be added once by the user.
 const secrets=new SecretStore({dir:path.join(dir,'secrets'),safeStorage});drive=new GoogleDrive({secrets,openExternal,clientFiles:[path.join(dir,'google-client.json'),...(app.isPackaged?[path.join(process.resourcesPath,'google-client.json')]:[path.resolve(__dirname,'../google-client.json')])]});driveReady=await drive.configured();
 ipcMain.on('som:cloud-ready',event=>{try{check(event);event.returnValue=driveReady;}catch{event.returnValue=false;}});
 workspace.getSecret=async({key})=>({value:await secrets.get(key)});workspace.setSecret=async({key,value})=>{await secrets.set(key,value);return {ok:true};};workspace.deleteSecret=async({key})=>{await secrets.delete(key);return {ok:true};};
 // Text only, and only when the person clicks Paste summary in this window.
 workspace.readClipboard=async()=>({text:String(await clipboard.readText()||'').slice(0,200000)});
 workspace.googleAuthorize=a=>drive.googleAuthorize(a);workspace.googleDisconnect=()=>drive.googleDisconnect();workspace.googleCancel=()=>drive.googleCancel();workspace.googleStatus=()=>drive.googleStatus();workspace.googlePhoto=a=>drive.googlePhoto(a);
 workspace.addGoogleClient=async()=>{const r=await dialog.showOpenDialog(win,{title:'Choose the client file from Google Cloud',properties:['openFile'],filters:[{name:'Google client file',extensions:['json']}]});if(r.canceled||!r.filePaths[0])return {ok:false};await drive.importClient(r.filePaths[0]);driveReady=true;return {ok:true};};
 // Is there a place for one more person who syncs? The answer is yes or no; nothing about this person is sent.
 workspace.signupPlaces=()=>signupPlaces(false);workspace.siteServer=a=>siteServer(a);
 workspace.openExternalLink=({url})=>openExternal(url);
 workspace.releasePolicyInfo=async()=>({app:'notebooks',platform:({win32:'windows',darwin:'macos'})[process.platform]||'linux',channel:'development',build:1});
 ipc('workspace',['pickFolder','listFolder','readFolder','writeFolder','openFolderFile','createTransfer','readChunk','writeChunk','commitFolderFile','releaseTransfer','resolveFolderIdentity','deletePrivateAudioSession','prepareTransferExport','presentTransferExport','discardTransferExport','beginBulkExport','appendBulkExport','finishBulkExport','presentBulkExport','abortBulkExport','openExternalLink','releasePolicyInfo','getSecret','setSecret','deleteSecret','googleAuthorize','googleCancel','googleDisconnect','googleStatus','googlePhoto','addGoogleClient','readClipboard','signupPlaces','siteServer'],()=>workspace);
 ipc('capture',['capture','cancel'],()=>capture);ipc('cloud',['request'],()=>drive);
 ipc('inference',['probe','summaryCapability','modelStatus','summaryStatus','installModel','installSummary','transcribePCM','probeLanguagePCM','selectSummary','generate','readPicture','handwritingStatus','installHandwriting','removeModels','cancel','releaseEngine','releaseSummary'],()=>models);
 ipc('update',['check','open'],()=>updates);
 // Import notes: only a Mac has an Apple Notes library. It is read from a copy, which goes away at the end.
 if(mac){const {AppleNotes}=require('./apple-notes.cjs'),notes=new AppleNotes({dir,dialog,window:()=>win,...(profileArg&&process.env.SOM_TEST_NOTES?{folder:process.env.SOM_TEST_NOTES,dialog:{showOpenDialog:async(_w,o)=>({canceled:false,filePaths:[o.defaultPath]})}}:{})});notes.clear();app.on('will-quit',()=>notes.clear());ipc('notes',['open','note','thing','file','close'],()=>notes);}
 const place=mac?null:new WindowPlace({screen:electron.screen,dir});
 win=new BrowserWindow({icon:path.join(__dirname,'icon.png'),width:1250,height:850,minWidth:320,minHeight:480,show:false,...(mac||place).options(),webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false,backgroundThrottling:false,devTools:!app.isPackaged}});
 (mac||place).attach(win);awake?.attach(win);if(windows)windows.win=win;
 win.webContents.on('will-navigate',(e,url)=>{if(!trusted(url)){e.preventDefault();if(/^https?:/.test(url))void openExternal(url).catch(()=>{});}});
 win.webContents.on('will-redirect',(e,url)=>{if(!trusted(url))e.preventDefault();});
 win.webContents.setWindowOpenHandler(({url})=>{if(/^https?:/.test(url))void openExternal(url).catch(()=>{});return {action:'deny'};});
 win.webContents.on('will-attach-webview',e=>e.preventDefault());
 let asking=false;
 win.on('close',e=>{if(app.__closing)return;
  // Quit, a restart or logging out of a Mac with nothing under way: no wait, or macOS takes it for a no.
  if(mac?.free()){app.__closing=true;models.shutdown();capture.shutdown();drive.shutdown();void workspace.close().catch(()=>{});letGo();return;}
  e.preventDefault();if(mac?.hides()||asking)return;asking=true;const finish=async()=>{app.__closing=true;models.shutdown();capture.shutdown();drive.shutdown();await workspace.close().catch(()=>{});win.close();letGo();};
  // Only interrupt when closing would actually lose work. A page that no longer answers can be closed too.
  const busy=Promise.race([win.webContents.executeJavaScript('window.notebooksBusy?.()!==false').catch(()=>false),new Promise(r=>setTimeout(()=>r('silent'),4000))]);
  const word=mac?'Quit':'Close';
  void busy.then(b=>{if(!b)return {response:1};mac?.show();return dialog.showMessageBox(win,{type:'question',title:word+' Notebooks?',message:b==='silent'?'Notebooks is not answering. '+word+' anyway?':'A recording or meeting notes are still in progress. '+word+' anyway?',buttons:['Keep open',word],defaultId:0,cancelId:0});}).then(r=>r.response===1?finish():void(mac&&(mac.quitting=false))).finally(()=>{asking=false;});});
 await win.loadURL(URL);if(mac)await mac.begin();else win.show();
}
if(!app.requestSingleInstanceLock())app.quit();else{app.on('second-instance',()=>{if(mac)mac.show();else if(win){if(win.isMinimized())win.restore();win.focus();}});start().catch(e=>{app.__closing=true;/* Never close without a word. */dialog.showErrorBox('Notebooks could not open','Your notes are still on this computer. Restart it and try again.\n\n'+String(e?.message||e).slice(0,300));app.quit();});}
app.on('window-all-closed',()=>app.quit());
// Everything is saved by now. If a page, a driver or a download keeps the process from ending,
// a second start would find it still there and show nothing, so it is ended from outside.
// The start time tells this process from a later one with the same number, on Ubuntu and macOS.
const endLater=seconds=>{if(windows)windows.endLater(seconds);else spawn('/bin/sh',['-c','born() { LC_ALL=C ps -o lstart= -p "$0" 2>/dev/null; }; was=$(born); n=0; while [ -n "$was" ] && [ "$(born)" = "$was" ]; do [ $n -ge "$1" ] && kill -9 "$0"; n=$((n+1)); sleep 1; done',String(process.pid),String(seconds)],{detached:true,stdio:'ignore'}).unref();};
// A window that does not go when asked is taken away.
const letGo=()=>{const w=win;setTimeout(()=>{if(w&&!w.isDestroyed())w.destroy();},5000).unref();};
app.on('will-quit',()=>endLater(8));
app.on('before-quit',()=>{/* A Mac asks to quit before the question about a recording. */if(mac)mac.quitting=true;if(!mac||app.__closing)models?.shutdown();if(app.__closing){letGo();endLater(20);}});

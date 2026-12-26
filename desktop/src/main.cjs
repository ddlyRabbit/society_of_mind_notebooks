'use strict';
const {spawn}=require('node:child_process');
const electron=require('electron'),{app,BrowserWindow,protocol,session,ipcMain,dialog,shell,safeStorage,Menu,clipboard,systemPreferences}=electron;
const path=require('node:path'),fs=require('node:fs/promises'),fss=require('node:fs'),{Readable}=require('node:stream');
const {Workspace}=require('./workspace.cjs'),{LocalModels}=require('./model-runtime.cjs'),{DesktopUpdates}=require('./updates.cjs'),{WebCapture}=require('./web-capture.cjs'),{GoogleDrive,SecretStore}=require('./google-drive.cjs');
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
function trusted(u){try{const x=new globalThis.URL(u);return x.protocol===SCHEME+':'&&x.host==='notebooks'&&x.pathname==='/index.html';}catch{return false;}}
function check(event){if(!win||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||!trusted(event.senderFrame.url))throw Error('Untrusted desktop request');}
function openExternal(raw){const u=new globalThis.URL(raw);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.href.length>8192)throw Error('Only ordinary web links can open in your browser');return shell.openExternal(u.href);}
function ipc(prefix,allowed,target){for(const method of allowed)ipcMain.handle('som:'+prefix+':'+method,async(event,args)=>{check(event);if(!args||typeof args!=='object'||Array.isArray(args))throw Error('Invalid desktop request');try{return await target()[method](args);}catch(e){throw Error(typeof e?.message==='string'&&/^[A-Za-z0-9 .,():'-]{1,200}$/.test(e.message)?e.message:'Desktop operation failed. Your work is retained.');}});}
async function fileHandler(request){try{const u=new globalThis.URL(request.url);if(u.host!=='notebooks'||request.method!=='GET'||u.username||u.password||u.port)return new Response('',{status:404});const parts=decodeURIComponent(u.pathname).split('/').filter(Boolean);if(parts.some(p=>p==='.'||p==='..'||p.includes('\\')||p.includes('\0')))return new Response('',{status:404});const p=path.resolve(root,...(parts.length?parts:['index.html']));if(!p.startsWith(root+path.sep))return new Response('',{status:404});const st=await fs.lstat(p);if(!st.isFile()||st.isSymbolicLink())return new Response('',{status:404});if(!app.isPackaged&&!(await fs.realpath(p)).startsWith((await fs.realpath(root))+path.sep))return new Response('',{status:404});const mime=MIME[path.extname(p).toLowerCase()]||'application/octet-stream';return new Response(Readable.toWeb(fss.createReadStream(p)),{headers:{'Content-Type':mime,'Content-Security-Policy':CSP,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cache-Control':'no-store','Content-Length':String(st.size)}});}catch{return new Response('',{status:404});}}
// The microphone and the camera are each asked for once, and never together.
const CONSENT=Object.freeze({__proto__:null,
 audio:{file:'microphone-allowed',title:'Microphone access',message:'Allow Notebooks to record microphone audio for your private meeting?',detail:'Audio stays on this computer. If you connect Google Drive, recordings are copied to your own Drive too. Notebooks only records after you press Record.',allow:'Allow microphone'},
 video:{file:'camera-allowed',title:'Camera access',message:'Allow Notebooks to use the camera to take photos for your notes?',detail:'Photos stay on this device and your own storage. The camera is only on while the camera panel is open.',allow:'Allow camera'}});
async function start(){
 await app.whenReady();if(process.platform!=='darwin')Menu.setApplicationMenu(null);protocol.handle(SCHEME,fileHandler);const ses=session.defaultSession;
 ses.setPermissionCheckHandler((contents,permission,origin,details)=>contents===win?.webContents&&permission==='media'&&origin.replace(/\/$/,'')===ORIGIN);
 ses.setPermissionRequestHandler(async(contents,permission,callback,details)=>{if(contents!==win?.webContents||permission!=='media'||!trusted(contents.getURL())||!Array.isArray(details.mediaTypes)||details.mediaTypes.length!==1||!CONSENT[details.mediaTypes[0]])return callback(false);
 try{const c=CONSENT[details.mediaTypes[0]],granted=path.join(app.getPath('userData'),c.file);
 // macOS asks by itself, once, in its own words.
 if(process.platform==='darwin'&&!profileArg)return callback(await systemPreferences.askForMediaAccess(details.mediaTypes[0]==='audio'?'microphone':'camera'));
 if(await fs.access(granted).then(()=>true,()=>false))return callback(true);const r=await dialog.showMessageBox(win,{type:'question',title:c.title,message:c.message,detail:c.detail+' You will not be asked again.',buttons:['Cancel',c.allow],defaultId:0,cancelId:0});if(r.response===1)await fs.writeFile(granted,'1',{mode:0o600});callback(r.response===1);}catch{callback(false);}});
 // No public web content, authentication in a remote webview, screen capture,
 // arbitrary IPC, or automatic file downloads in this local renderer.
 ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,callback)=>callback({cancel:true}));
 ses.on('will-download',(_event,item)=>{item.cancel();});
 const dir=app.getPath('userData'),nativeRoot=app.isPackaged?path.join(process.resourcesPath,'native-bin'):path.resolve(__dirname,'../native-bin');
 workspace=new Workspace({dir:path.join(dir,'workspace-native'),dialog,shell,window:()=>win});await workspace.init();
 // Explicit private diagnostic package may enable candidate UI, not installed
 // readiness. Production remains unset pending signed admission.
 let admission=false;try{const cfg=JSON.parse(await fs.readFile(path.join(nativeRoot,'build-admission.json'),'utf8'));admission=cfg?.privateTester===true&&cfg?.platform===process.platform&&cfg?.nativeCPUCompiled===true;}catch{}
 models=new LocalModels({dir:path.join(dir,'meeting-models-v1'),binDir:nativeRoot,fixtures:app.isPackaged?path.join(process.resourcesPath,'fixtures'):path.resolve(__dirname,'../../android/app/src/main/speechNotices'),admission,/* a test profile can try a Mac's way of reading handwriting on another computer */...(profileArg&&process.env.SOM_TEST_READER==='gemma'?{text:'gemma',pictures:true}:{}),emit:e=>{if(win&&!win.isDestroyed())win.webContents.send('som:modelProgress',e);}});
 const reader=models.chooseReader().catch(()=>false);/* the page asks for it as it opens */
 updates=new DesktopUpdates({dir:path.join(dir,'updates'),shell,dialog,window:()=>win,version:app.getVersion()});
 capture=new WebCapture({electron,emit:e=>{if(win&&!win.isDestroyed())win.webContents.send('som:captureProgress',e);}});
 // The client file can ship inside the app, or be added once by the user.
 const secrets=new SecretStore({dir:path.join(dir,'secrets'),safeStorage});drive=new GoogleDrive({secrets,openExternal,clientFiles:[path.join(dir,'google-client.json'),...(app.isPackaged?[path.join(process.resourcesPath,'google-client.json')]:[path.resolve(__dirname,'../google-client.json')])]});driveReady=await drive.configured();
 ipcMain.on('som:handwriting-reader',event=>{try{check(event);event.returnValue=models.pictures===true?'gemma':'trocr';}catch{event.returnValue='trocr';}});
 ipcMain.on('som:cloud-ready',event=>{try{check(event);event.returnValue=driveReady;}catch{event.returnValue=false;}});
 workspace.getSecret=async({key})=>({value:await secrets.get(key)});workspace.setSecret=async({key,value})=>{await secrets.set(key,value);return {ok:true};};workspace.deleteSecret=async({key})=>{await secrets.delete(key);return {ok:true};};
 // Text only, and only when the person clicks Paste summary in this window.
 workspace.readClipboard=async()=>({text:String(await clipboard.readText()||'').slice(0,200000)});
 workspace.googleAuthorize=a=>drive.googleAuthorize(a);workspace.googleDisconnect=()=>drive.googleDisconnect();workspace.googleStatus=()=>drive.googleStatus();
 workspace.addGoogleClient=async()=>{const r=await dialog.showOpenDialog(win,{title:'Choose the client file from Google Cloud',properties:['openFile'],filters:[{name:'Google client file',extensions:['json']}]});if(r.canceled||!r.filePaths[0])return {ok:false};await drive.importClient(r.filePaths[0]);driveReady=true;return {ok:true};};
 workspace.openExternalLink=({url})=>openExternal(url);
 workspace.releasePolicyInfo=async()=>({app:'notebooks',platform:({win32:'windows',darwin:'macos'})[process.platform]||'linux',channel:'development',build:1});
 ipc('workspace',['pickFolder','listFolder','readFolder','writeFolder','openFolderFile','createTransfer','readChunk','writeChunk','commitFolderFile','releaseTransfer','resolveFolderIdentity','deletePrivateAudioSession','prepareTransferExport','presentTransferExport','discardTransferExport','beginBulkExport','appendBulkExport','finishBulkExport','presentBulkExport','abortBulkExport','openExternalLink','releasePolicyInfo','getSecret','setSecret','deleteSecret','googleAuthorize','googleDisconnect','googleStatus','addGoogleClient','readClipboard'],()=>workspace);
 ipc('capture',['capture','cancel'],()=>capture);ipc('cloud',['request'],()=>drive);
 ipc('inference',['probe','summaryCapability','modelStatus','summaryStatus','installModel','installSummary','transcribePCM','probeLanguagePCM','selectSummary','generate','readPicture','handwritingStatus','readHandwritingFile','installHandwriting','removeModels','cancel','releaseEngine','releaseSummary'],()=>models);
 ipc('update',['check','download','install'],()=>updates);
 win=new BrowserWindow({icon:path.join(__dirname,'icon.png'),width:1250,height:850,minWidth:320,minHeight:480,show:false,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false,backgroundThrottling:false,devTools:!app.isPackaged}});
 win.webContents.on('will-navigate',(e,url)=>{if(!trusted(url)){e.preventDefault();if(/^https?:/.test(url))void openExternal(url).catch(()=>{});}});
 win.webContents.on('will-redirect',(e,url)=>{if(!trusted(url))e.preventDefault();});
 win.webContents.setWindowOpenHandler(({url})=>{if(/^https?:/.test(url))void openExternal(url).catch(()=>{});return {action:'deny'};});
 win.webContents.on('will-attach-webview',e=>e.preventDefault());
 let asking=false;
 win.on('close',e=>{if(app.__closing)return;e.preventDefault();if(asking)return;asking=true;const finish=async()=>{app.__closing=true;models.shutdown();capture.shutdown();drive.shutdown();await workspace.close().catch(()=>{});win.close();letGo();};
  // Only interrupt when closing would actually lose work. A page that no longer answers can be closed too.
  const busy=Promise.race([win.webContents.executeJavaScript('window.notebooksBusy?.()!==false').catch(()=>false),new Promise(r=>setTimeout(()=>r('silent'),4000))]);
  void busy.then(b=>b?dialog.showMessageBox(win,{type:'question',title:'Close Notebooks?',message:b==='silent'?'Notebooks is not answering. Close anyway?':'A recording or meeting notes are still in progress. Close anyway?',buttons:['Keep open','Close'],defaultId:0,cancelId:0}):{response:1}).then(r=>r.response===1?finish():undefined).finally(()=>{asking=false;});});
 await reader;await win.loadURL(URL);win.show();
}
if(!app.requestSingleInstanceLock())app.quit();else{app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus();}});start().catch(e=>{app.__closing=true;/* Never close without a word. */dialog.showErrorBox('Notebooks could not open','Your notes are still on this computer. Restart it and try again.\n\n'+String(e?.message||e).slice(0,300));app.quit();});}
app.on('window-all-closed',()=>app.quit());
// Everything is saved by now. If a page, a driver or a download keeps the process from ending,
// a second start would find it still there and show nothing, so it is ended from outside.
const endLater=seconds=>{
 // Only this process: Linux names its file, a Mac says when it began. Another program that gets the number later is left alone.
 const who={linux:'readlink /proc/$0/exe',darwin:'ps -ww -o lstart= -o comm= -p $0'}[process.platform];if(!who)return;
 spawn('/bin/sh',['-c','w=$('+who+'); n=0; while [ -n "$w" ] && [ "$('+who+')" = "$w" ]; do [ $n -ge "$1" ] && kill -9 "$0"; n=$((n+1)); sleep 1; done',String(process.pid),String(seconds)],{detached:true,stdio:'ignore'}).unref();
};
// A window that does not go when asked is taken away.
const letGo=()=>{const w=win;setTimeout(()=>{if(w&&!w.isDestroyed())w.destroy();},5000).unref();};
app.on('will-quit',()=>endLater(8));
app.on('before-quit',()=>{models?.shutdown();if(app.__closing){letGo();endLater(20);}});

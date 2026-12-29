// Releases are delivered by the platform store or an explicitly configured
// direct Android native build. Never put a GitHub or cloud credential here.
export function createUpdateClient(cap=globalThis.Capacitor) {
 const platform=cap?.getPlatform?.()||'web';
 const desktop=['windows','linux','macos'].includes(platform)?cap?.Plugins?.DesktopUpdateNative:null;
 // On a computer the check only says what is out; the website has the file.
 if(desktop?.open)return {platform,watch:true,check:()=>desktop.check(),store:()=>desktop.open()};
 if(desktop)return {platform,check:()=>desktop.check(),download:()=>desktop.download(),install:()=>desktop.install()};
 const android=platform==='android'?cap?.Plugins?.UpdateNative:null;
 const ios=['ios','macos'].includes(platform)?cap?.Plugins?.WorkspaceNative:null;
 if(android) return {
  platform,check:()=>android.check(),download:()=>android.download(),install:()=>android.install(),
  store:()=>android.openStore()
 };
 if(ios) return {
  platform,check:()=>ios.updateInfo(),store:()=>ios.openAppStore()
 };
 return {platform:'web',check:async()=>({channel:'web',status:'web'})};
}
const fromSite=s=>['mac-direct','windows-direct','ubuntu-direct'].includes(s?.channel);
export const isUpdateAvailable = state => ['available','ready','permissionRequired'].includes(state?.status);
export function updateMessage(s) {
 switch(s?.status) {
  case 'web':return 'This is the browser version. Refresh the page to load its latest files.';
  case 'unconfigured':return s.channel==='appstore'?'App Store listing not registered yet.':'Direct updates are unavailable for this installation.';
  case 'current':return 'You are up to date.';
  case 'noRelease':return 'No stable Android release has been published yet.';
  case 'available':return s.channel==='mac-direct'?'A new version is out. Get it from the website and put it in Applications again. Your notes stay.':['windows-direct','ubuntu-direct'].includes(s.channel)?'A new version is out. Get it from the website and open it. Your notes stay.':s.channel==='play'?'An update is available through Google Play.':'A new release is available to download. Its installer will be verified before installation.';
  case 'ready':return 'The downloaded installer matches this app and its verified release. Install when ready.';
  case 'permissionRequired':return 'Android needs permission to install updates from Notebooks. Return here after allowing it, then tap Install update again.';
  case 'installerOpened':return 'Confirm the update in the system installer. You can cancel and keep using Notebooks.';
  case 'storeOpened':return fromSite(s)?'The download page is open in your browser.':'The store will handle availability, download and installation.';
  case 'store':return s.channel==='microsoft-store'?'The Microsoft Store keeps this app up to date.':s.channel==='ubuntu-source'?'Ubuntu keeps this app up to date with your other software.':s.channel==='appstore'?'Check the App Store for updates.':s.channel==='mac-direct'?'Check the verified Notebooks download page for a new macOS release.':'Check Google Play for updates. Availability depends on your account and release track.';
  default:return 'Check for updates to see the available release.';
 }
}
export function updateActions(state) {
 switch(state?.status) {
  case 'web':return [];
  case 'unconfigured':return [];
  case 'available':return fromSite(state)?['store']:state.channel==='direct'?['download']:['install','store'];
  case 'ready':case 'permissionRequired':case 'installerOpened':return state.channel==='direct'?['install']:['store'];
  case 'store':case 'storeOpened':return ['microsoft-store','ubuntu-source'].includes(state.channel)?[]:['store'];
  case 'current':return state.channel==='play'?['store']:[];
  default:return [];
 }
}
export function createUpdatesUI({modal,actions,button,el,close,entry,dialog,report,available=()=>{},client=createUpdateClient()}) {
 let state=null,operation=null,active=false,epoch=0,lastError='';const key='notebooks-update-checked-at',watched=client.watch===true||['android','windows','linux'].includes(client.platform);
 function badge(s){const yes=isUpdateAvailable(s);entry.textContent=yes?'App updates •':'App updates';available(yes);}
 function render(status=lastError,error=!!lastError) {
  if(!active)return;
  const description=el('p',status||updateMessage(state),{class:error?'danger':'muted',role:'status'});
  const nodes=[description];
  if(state?.installedVersion)nodes.push(el('p','Installed version: '+state.installedVersion,{class:'small muted'}));
  if(state?.version)nodes.push(el('p','Release '+state.version+(state.size?' · '+(state.size/1048576).toFixed(1)+' MiB':'')));
  if(state?.notes)nodes.push(el('p',state.notes,{class:'update-notes'}));
  const controls=updateActions(state).map(action=>button(action==='download'?'Download update':action==='install'?'Install update':state.channel==='appstore'?'Open App Store':fromSite(state)?'Open download page':'Open Google Play',()=>perform(action),'primary'));
  if(client.platform!=='web')controls.unshift(button('Check for updates',()=>perform('check')));
  for(const control of controls)control.disabled=!!operation;
  modal('App updates',...nodes,actions(button('Done',()=>{active=false;close();}),...controls));
 }
 async function perform(action) {
  if(operation)return operation;
  const runEpoch=epoch;
  lastError='';
  const task=Promise.resolve().then(async()=>{
   try{
    state=await client[action]();badge(state);
    if(action==='check')try{localStorage.setItem(key,String(Date.now()));}catch{}
   }catch(error){if(action==='check'){state=null;badge(null);}lastError=error?.message||'The update operation failed.';}
  });
  operation=task;
  render({check:'Checking for updates…',download:'Downloading and verifying the installer…',install:'Opening the system update installer…',store:fromSite(state)?'Opening the download page…':'Opening the store…'}[action],false);
  try{await task;}finally{if(operation===task)operation=null;}
  if(active&&runEpoch===epoch)render();
  return state;
 }
 async function open(){active=true;epoch++;render();if(operation){await operation;if(active)render();return;}if(!state)await perform('check');}
 dialog.addEventListener('close',()=>{active=false;epoch++;});
 function checkForeground() {
  if(!watched||active||operation||document.visibilityState!=='visible')return;
  let last=0;try{last=Number(localStorage.getItem(key)||0);}catch{}
  if(Date.now()-last<24*60*60*1000)return;
  // One bounded, silent foreground check; no APK download or install.
  try{localStorage.setItem(key,String(Date.now()));}catch{}
  perform('check').catch(report);
 }
 return {open,startForegroundChecks(){if(watched){
   document.addEventListener('visibilitychange',checkForeground);
   setTimeout(checkForeground,1500);
  }}};
}

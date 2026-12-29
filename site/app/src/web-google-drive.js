// Standalone browser-only Google Drive authorization. Drive.file remains the
// default; restricted whole-drive requires separate verified configuration and
// explicit scope consent. No persistent browser or app-server credentials. Reuses
// the existing immutable-private-folder provider; native and embedded Learn
// continue using their own credential/runtime implementations.
import {validatePdf,MAX_PDF_BYTES} from './library.js';
const SCOPE='https://www.googleapis.com/auth/drive.file', FULL_SCOPE='https://www.googleapis.com/auth/drive';
const scopeFor=mode=>mode==='selected'?SCOPE:mode==='full'?FULL_SCOPE:null;
const ABOUT='https://www.googleapis.com/drive/v3/about?fields=user(permissionId,displayName,emailAddress)';
const GIS='https://accounts.google.com/gsi/client',GAPI='https://apis.google.com/js/api.js';
const idPattern=/^[A-Za-z0-9_-]{1,200}$/;
const accountPattern=/^[A-Za-z0-9_-]{1,200}$/;
const errorReconnect=()=>Error('Reconnect Google Drive in Storage connections. Unsynced work remains on this device.');
const cleanName=v=>String(v||'Google Drive').slice(0,180);
export function validateWebGoogleConfig(config,origin){
 try{
  const u=new URL(origin);
  if(config?.enabled!==true||u.protocol!=='https:'||u.origin!==origin||u.origin!==config.origin||
      u.username||u.password||u.port||!/^\d{5,20}-[\w-]+\.apps\.googleusercontent\.com$/.test(config.clientId||''))return null;
  const picker=/^\d{5,20}$/.test(config.pickerProjectNumber||'')&&
    /^AIza[\w-]{20,70}$/.test(config.pickerApiKey||'')&&config.clientId.startsWith(config.pickerProjectNumber+'-');
  return Object.freeze({clientId:config.clientId,origin,fullAccessEnabled:config.wholeDriveEnabled===true&&config.wholeDriveVerified===true,picker:picker?Object.freeze({projectNumber:config.pickerProjectNumber,apiKey:config.pickerApiKey}):null});
 }catch{return null;}
}
export function checkGrant(response,state,now=Date.now(),mode='selected'){
 const expected=scopeFor(mode);if(!expected)throw Error('Invalid Google Drive access mode.');
 if(response?.error||response?.state!==state||typeof response?.access_token!=='string'||!response.access_token||response.access_token.length>8192||
    (response.token_type&&String(response.token_type).toLowerCase()!=='bearer'))throw Error('Google Drive authorization was declined or invalid.');
 const scopes=[...new Set(String(response.scope||'').trim().split(/\s+/).filter(Boolean))];
 if(scopes.length!==1||scopes[0]!==expected)throw Error(mode==='selected'?'Google did not return exactly the limited Drive.file permission. Revoke broader prior permission before connecting.':'Google did not return exactly the requested whole-drive permission. No broader or additional permission was accepted.');
 const seconds=Number(response.expires_in);
 if(!Number.isFinite(seconds)||seconds<90)throw Error('Google Drive authorization expires too soon. Try again.');
 return {accessToken:response.access_token,grantedScopes:scopes,expiresAt:now+(Math.min(seconds,3600)-60)*1000};
}
const aborted=()=>new DOMException('Cancelled','AbortError');
function checkAbort(signal){if(signal?.aborted)throw aborted();}
function scriptLoader(doc,url,ready){
 let promise;
 return ()=>{
  if(ready())return Promise.resolve();
  if(!doc)return Promise.reject(Error('Provider SDK is not available.'));
  return promise||=(new Promise((resolve,reject)=>{
   const script=doc.createElement('script');let settled=false;
   const finish=(err)=>{if(settled)return;settled=true;clearTimeout(timer);script.onload=script.onerror=null;if(err){script.remove();reject(err);}else resolve();};
   const timer=setTimeout(()=>finish(Error('Provider SDK timed out. Check the connection and retry.')),15000);
   script.src=url;script.async=true;script.referrerPolicy='strict-origin-when-cross-origin';
   script.onload=()=>ready()?finish():finish(Error('Provider SDK could not initialize.'));
   script.onerror=()=>finish(Error('Provider SDK could not load. Check the connection and retry.'));
   doc.head.append(script);
  })).catch(error=>{promise=null;throw error;});
 };
}
export function createStandaloneGoogleDrive({provider,config,windowObj=globalThis.window,documentObj=globalThis.document,
 origin=windowObj?.location?.origin,fetcher=globalThis.fetch,now=()=>Date.now(),makeId=()=>crypto.randomUUID(),hint=()=>null,onIdentity=()=>{},onKeep=()=>{},onLost=()=>{},renew=async()=>null,codes=()=>false,trade=async r=>r}={}){
 const cfg=validateWebGoogleConfig(config,origin);
 if(!cfg)return Object.freeze({available:false,pickerAvailable:false});
 if(!provider||typeof provider.configureGoogleSessionRuntime!=='function')throw Error('Invalid private Drive provider');
 const context=makeId();let epoch=0,record=null,grant=null,auth=null,pick=null,pendingCreation=null,connecting=false,pickerLoad=null,transfer=null;
 const proofs=new WeakMap();
 const gisReady=()=>!!windowObj?.google?.accounts?.oauth2?.initTokenClient;
 const prepare=scriptLoader(documentObj,GIS,gisReady);
 const loadGapi=scriptLoader(documentObj,GAPI,()=>!!windowObj?.gapi?.load);
 async function preparePicker(){
  if(!cfg.picker)throw Error('Google Picker is not configured on this website. Choose a PDF from your device instead.');
  if(windowObj?.google?.picker?.PickerBuilder)return;
  await loadGapi();
  pickerLoad ||= new Promise((resolve,reject)=>{
   let settled=false;const finish=(err)=>{if(settled)return;settled=true;clearTimeout(timer);err?reject(err):resolve();};
   const timer=setTimeout(()=>finish(Error('Google Picker could not load. Try again.')),15000);
   try{windowObj.gapi.load('picker',{callback:()=>windowObj?.google?.picker?.PickerBuilder?finish():finish(Error('Google Picker unavailable.')),onerror:()=>finish(Error('Google Picker unavailable.'))});}
   catch{finish(Error('Google Picker unavailable.'));}
  }).catch(e=>{pickerLoad=null;throw e;});
  return pickerLoad;
 }
 const active=(mode=record?.mode??grant?.mode)=>!!grant&&grant.mode===mode&&grant.expiresAt>now();
 function assertMode(mode){if(!scopeFor(mode)||mode==='full'&&!cfg.fullAccessEnabled)throw Error('Whole-drive Google access is not verified or configured for this website. Use limited Drive.file access.');if(record&&record.mode!==mode)throw Error('Disconnect the previous Google connection before changing its access mode.');}
 const dead=new Set();
 const invalidate=()=>{if(grant){dead.add(grant.accessToken);onLost(grant.accessToken);}grant=null;pendingCreation=null;if(record)record={...record,accessToken:null,expiresAt:0};};
 function capture(){
  if(!record?.accountId||!record?.folderId)throw errorReconnect();
  return Object.freeze({context,epoch,mode:record.mode,accountId:record.accountId,folderId:record.folderId});
 }
 function assertBinding(b){
  if(!b||b.context!==context||b.epoch!==epoch||!record||b.mode!==record.mode||b.accountId!==record.accountId||b.folderId!==record.folderId)
   throw Error('Google Drive account or workspace changed. Reconnect to protect private files.');
  return true;
 }
 function assertToken(b,token){assertBinding(b);if(!active(b.mode)||token!==grant.accessToken||token!==record.accessToken)throw errorReconnect();}
 function apiHeaders(token){return {Authorization:'Bearer '+token};}
 async function identifyToken(token,signal){
  const r=await fetcher(ABOUT,{headers:apiHeaders(token),credentials:'omit',redirect:'error',cache:'no-store',signal});
  if(!r.ok)throw Error('Could not verify the Google Drive account.');
  const u=(await r.json())?.user;
  if(!accountPattern.test(u?.permissionId||''))throw Error('Could not verify the Google Drive account.');
  onIdentity({email:typeof u.emailAddress==='string'?u.emailAddress.slice(0,254):null});return {accountId:u.permissionId,displayName:cleanName(u.displayName)};
 }
 function requestInteractive(mode){
  assertMode(mode);const scope=scopeFor(mode);
  if(!gisReady())return Promise.reject(Error('Google sign-in is still loading. Return to Storage connections and try again.'));
  if(auth)return Promise.reject(Error('A Google authorization is already open.'));
  const e=epoch,state=makeId(),controller=new AbortController();
  return new Promise((resolve,reject)=>{
   let started=false;
   const finish=(error,value)=>{
    if(auth?.state!==state)return;
    const pending=auth;auth=null;clearTimeout(pending.timer);
    if(error)controller.abort();
    error?reject(error):resolve(value);
   };
   auth={state,cancel:()=>finish(Error('Google authorization cancelled.')),timer:setTimeout(()=>finish(Error('Google authorization timed out. Try again.')),120000)};
   try{
    const coded=mode==='selected'&&codes(),client=windowObj.google.accounts.oauth2[coded?'initCodeClient':'initTokenClient']({...(coded?{ux_mode:'popup',...(hint()?{login_hint:hint()}:{select_account:true})}:{}),
     client_id:cfg.clientId,scope,include_granted_scopes:false,state,
     callback:async response=>{
      if(auth?.state!==state||e!==epoch||started)return;
      started=true;
      try{
       const candidate=checkGrant(coded?await trade(response,state):response,state,now(),mode),identity=await identifyToken(candidate.accessToken,controller.signal);
       if(auth?.state!==state||e!==epoch)throw Error('Google connection changed during authorization.');
       if(record&&record.accountId!==identity.accountId)throw Error('Different Google account. Disconnect the previous account before switching.');
       grant={...candidate,...identity,mode};pendingCreation=null;finish(null,grant);
      }catch(err){finish(err);}
     },
     error_callback:error=>finish(Error(error?.type==='popup_closed'?'Google sign-in was closed before finishing.':error?.type==='popup_failed_to_open'?'Allow pop-ups for this website, then try again.':'Google sign-in failed.'))
    });
    // The caller is an explicit button action and GIS has been preloaded.
    // Never try prompt=none/background renewal or persistent refresh credentials.
    const known=hint();if(coded)client.requestCode();else client.requestAccessToken({prompt:mode==='full'?'select_account consent':known?'':'select_account',...(known?{login_hint:known}:{}),scope,include_granted_scopes:false,state});
   }catch{finish(Error('Google sign-in could not open. Try again.'));}
  });
 }
 const runtime={
  context:()=>context,generation:()=>epoch,
  authorize:async({scopes,interactive,force})=>{
   const mode=Array.isArray(scopes)&&scopes.length===1?(scopes[0]===SCOPE?'selected':scopes[0]===FULL_SCOPE?'full':null):null;
   assertMode(mode);
   if(force||grant&&grant.mode!==mode)invalidate();
   if(!active(mode)&&!interactive&&mode==='selected'&&record){const v=await renew();if(v&&record?.accountId===v.id&&!active(mode)&&runs(v))hold(v);}
   if(!active(mode)){
    if(!interactive)throw errorReconnect();
    await requestInteractive(mode);
   }
   if(!active(mode))throw errorReconnect();
   return {accessToken:grant.accessToken,grantedScopes:[scopeFor(mode)]};
  },
  read:async()=>record?{...record}:null,
  write:async c=>{
   if(c?.provider!=='google'||!scopeFor(c?.mode)||c.learnOwner!==context||c.learnEpoch!==epoch||!active(c.mode)||
    c.accountId!==grant.accountId||grant.accessToken!==c.accessToken||!idPattern.test(c.folderId||'')||
    (record&&(record.mode!==c.mode||record.accountId!==c.accountId||record.folderId!==c.folderId)))throw Error('Google account or workspace changed.');
   record={provider:'google',mode:c.mode,learnOwner:context,learnEpoch:epoch,accountId:c.accountId,
    displayName:cleanName(c.displayName),folderId:c.folderId,accessToken:grant.accessToken,expiresAt:Math.min(c.expiresAt||0,grant.expiresAt)};
   onKeep({id:record.accountId,name:record.displayName,folder:record.folderId,token:grant.accessToken,until:grant.expiresAt});
   pendingCreation=null;
  },
  clear:async()=>{
   epoch++;auth?.cancel();pick?.cancel();transfer?.abort();record=null;grant=null;pendingCreation=null;
   // Disconnect only this browser session. Do not revoke the whole Google
   // project grant (other Learn/native clients may legitimately use it).
  }
 };
 provider.configureGoogleSessionRuntime(runtime);
 async function connect(options={},mode='selected'){
  assertMode(mode);
  if(connecting)throw Error('Google Drive connection is already in progress.');
  if(options.allowCreate===true&&(!pendingCreation||pendingCreation.epoch!==epoch||pendingCreation.mode!==mode||!active(mode)||grant.accountId!==pendingCreation.accountId||grant.accessToken!==pendingCreation.token))
   throw Error('Reconnect and verify the original Google account before creating a private workspace.');
  const e=epoch;connecting=true;
  try{
   const c=await provider.connect('google',mode,{allowCreate:options.allowCreate===true});
   if(e!==epoch||!record||record.mode!==mode||record.accountId!==c?.accountId)throw Error('Google Drive connection changed.');
   return c;
  }catch(err){
   if(e===epoch){
    if(String(err?.message).startsWith('No private workspace is visible.')&&active(mode)&&!record)
     pendingCreation={epoch,mode,accountId:grant.accountId,token:grant.accessToken};
    else invalidate();
   }
   throw err;
  }finally{connecting=false;}
 }
 const known=v=>accountPattern.test(v?.id||'')&&idPattern.test(v?.folder||'');
 const runs=v=>typeof v?.token==='string'&&!!v.token&&v.token.length<=8192&&!dead.has(v.token)&&v.until>now()&&v.until<=now()+3600000;
 // With expiresAt 0 the provider asks Google whose pass it is before it uses it.
 const hold=v=>{grant={accessToken:v.token,grantedScopes:[SCOPE],expiresAt:v.until,accountId:record.accountId,displayName:record.displayName,mode:'selected'};record={...record,accessToken:null,expiresAt:0};};
 function resume(v){if(record||grant||auth||connecting||!known(v))throw Error('Sign in again.');record={provider:'google',mode:'selected',learnOwner:context,learnEpoch:epoch,accountId:v.id,displayName:cleanName(v.name),folderId:v.folder,accessToken:null,expiresAt:0};if(runs(v))hold(v);}
 /** A newer pass for the same account, from another tab. */
 const take=v=>{if(!record||record.accountId!==v?.id||active()||auth||connecting||!runs(v))return false;hold(v);return true;};
 /** Drops a pass that Google no longer accepts, or that is someone else's. */
 async function verify(){const g=grant;if(!g)return;try{const r=await fetcher(ABOUT,{headers:apiHeaders(g.accessToken),credentials:'omit',redirect:'error',cache:'no-store'});if(!r.ok&&r.status!==401)return;const id=r.ok?(await r.json())?.user?.permissionId:null;if(grant===g&&id!==g.accountId)invalidate();}catch{/* offline: Drive is asked again before anything is sent */}}
 const onlyGoogle=p=>{if(p!=='google'&&p!=='gdrive')throw Error('This browser adapter supports Google Drive only.');};
 async function guardCall(p,fn,options={}){
  onlyGoogle(p);const b=capture();
  if(options.accountId&&options.accountId!==b.accountId)throw Error('Google Drive account mismatch; sync stopped.');
  const result=await fn(b);assertBinding(b);return result;
 }
 // Extra end-of-operation guard: cloud.js guards requests before/after headers;
 // this also rejects late stream bytes after disconnect or an account change.
 const adapter=Object.freeze({
  listConnections:()=>provider.listConnections(),
  connect:async(p,mode='selected',opts={})=>{onlyGoogle(p);return connect(opts,mode);},
  disconnect:async p=>{onlyGoogle(p);await provider.disconnect('google');},
  anyNews:(p,opts={})=>guardCall(p,b=>provider.anyNews('google',{...opts,accountId:b.accountId}),opts),
  mayHoldNotebooks:(p,opts={})=>guardCall(p,b=>provider.mayHoldNotebooks('google',{...opts,accountId:b.accountId}),opts),
  lookAfresh:()=>provider.lookAfresh(),
  listPrivate:(p,prefix='',opts={})=>guardCall(p,b=>provider.listPrivate('google',prefix,{...opts,accountId:b.accountId}),opts),
  readPrivate:(p,path,opts={})=>guardCall(p,b=>provider.readPrivate('google',path,{...opts,accountId:b.accountId}),opts),
  uploadPrivate:(p,path,bytes,opts={})=>guardCall(p,b=>provider.uploadPrivate('google',path,bytes,{...opts,accountId:b.accountId}),opts),
  arrangePrivate:(p,entries,placeOf,opts={})=>guardCall(p,b=>provider.arrangePrivate('google',entries,placeOf,{...opts,accountId:b.accountId}),opts),
  removePrivate:(p,change,opts={})=>guardCall(p,b=>provider.removePrivate('google',change,{...opts,accountId:b.accountId}),opts),
  deletePrivateAudioSession:(p,session,opts={})=>guardCall(p,b=>provider.deletePrivateAudioSession('google',session,{...opts,accountId:b.accountId}),opts)
 });
 function chooseOne(token,signal){
  checkAbort(signal);if(pick)throw Error('Google Picker is already open.');
  const p=windowObj.google.picker,selectionId=makeId();
  return new Promise((resolve,reject)=>{
   let picker;
   const finish=(err,result)=>{
    if(pick?.id!==selectionId)return;
    clearTimeout(pick.timer);pick=null;signal?.removeEventListener('abort',stop);
    try{picker?.setVisible(false);}catch{}
    err?reject(err):resolve(result);
   };
   const stop=()=>finish(aborted());
   pick={id:selectionId,cancel:stop,timer:setTimeout(()=>finish(Error('Google Drive selection timed out.')),120000)};
   signal?.addEventListener('abort',stop,{once:true});
   try{
    const view=new p.DocsView(p.ViewId.DOCS).setMode(p.DocsViewMode.LIST).setMimeTypes('application/pdf');
    picker=new p.PickerBuilder().setDeveloperKey(cfg.picker.apiKey).setAppId(cfg.picker.projectNumber).setOAuthToken(token)
     .setOrigin(cfg.origin).setMaxItems(1).addView(view).setCallback(data=>{
      if(data.action===p.Action.CANCEL)finish(null,null);
      else if(data.action===p.Action.PICKED){
       const docs=data[p.Response.DOCUMENTS],id=docs?.length===1?docs[0][p.Document.ID]:null;
       if(!idPattern.test(id||''))finish(Error('Choose one valid PDF file.'));
       else finish(null,id);
      }
     }).build();
    picker.setVisible(true);
   }catch{finish(Error('Google Picker could not open. Choose a PDF from your device instead.'));}
  });
 }
 async function choosePdf(options={}){
  if(transfer)throw Error('A Google PDF selection is already running.');
  checkAbort(options.signal);const controller=new AbortController();transfer=controller;
  const abort=()=>controller.abort();options.signal?.addEventListener('abort',abort,{once:true});
  try{return await readPickedPdf({...options,signal:controller.signal});}
  finally{options.signal?.removeEventListener('abort',abort);if(transfer===controller)transfer=null;}
 }
 async function readPickedPdf({signal,onProgress=()=>{},onSelected=()=>{}}={}){
  if(!cfg.picker)throw Error('Google Picker is not configured on this website.');
  const b=capture(),token=grant?.accessToken;assertToken(b,token);checkAbort(signal);
  await preparePicker();assertToken(b,token);checkAbort(signal);
  const id=await chooseOne(token,signal);assertToken(b,token);checkAbort(signal);if(!id)return null;
  const base='https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(id),headers=apiHeaders(token);
  const valid=()=>{assertToken(b,token);checkAbort(signal);};
  const options={headers,credentials:'omit',redirect:'error',cache:'no-store',signal};
  const meta=await fetcher(base+'?fields=id,name,size,mimeType,trashed,ownedByMe,shared,capabilities(canDownload)',options);
  valid();if(meta.status===401){invalidate();throw errorReconnect();}if(!meta.ok)throw Error('Choose an accessible private PDF using Google Picker.');
  const f=await meta.json(),size=Number(f.size);valid();
  if(f.id!==id||f.trashed!==false||f.ownedByMe!==true||f.shared!==false||f.capabilities?.canDownload!==true||
   f.mimeType!=='application/pdf'||typeof f.name!=='string'||!f.name.trim()||!Number.isSafeInteger(size)||size<1||size>MAX_PDF_BYTES)
   throw Error('Choose a private, owned PDF of at most 200 MiB. Its original will remain unchanged.');
  onSelected();valid();
  const r=await fetcher(base+'?alt=media',options);valid();
  if(r.status===401){invalidate();throw errorReconnect();}if(!r.ok)throw Error('Google Drive PDF could not download.');
  if(Number(r.headers.get('content-length')||0)>size)throw Error('Drive PDF size changed.');
  const reader=r.body?.getReader();if(!reader)throw Error('Streaming PDF download is unavailable.');
  const bytes=new Uint8Array(size);let pos=0;
  try{
   while(true){const {done,value}=await reader.read();valid();if(done)break;if(pos+value.length>size)throw Error('Drive PDF size changed.');
    bytes.set(value,pos);pos+=value.length;onProgress({phase:'download',loaded:pos,total:size});}
  }catch(err){await reader.cancel().catch(()=>{});throw err;}finally{reader.releaseLock();}
  valid();if(pos!==size)throw Error('Incomplete Drive PDF.');validatePdf(bytes);
  const result=Object.freeze({id,name:cleanName(f.name),bytes,accountId:b.accountId});
  proofs.set(result,b);return result;
 }
 function assertSelection(result){const p=proofs.get(result);if(!p)throw Error('Invalid Google Picker selection.');assertBinding(p);return true;}
 return Object.freeze({available:true,pickerAvailable:!!cfg.picker,fullAccessEnabled:cfg.fullAccessEnabled,prepare,connect,adapter,choosePdf,assertSelection,
  known,resume,take,verify,pass:()=>active()?grant.accessToken:null,needsAuthorization:()=>!active(),disconnect:()=>adapter.disconnect('google')});
}

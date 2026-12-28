// Standalone browser-only Microsoft identity platform public-client PKCE flow.
// Uses official MSAL Browser v5, a memory credential cache, exact SPA redirect,
// and delegated personal OneDrive AppFolder. No local token persistence.
import {cloudConfig} from './config.js';
const AUTHORITY='https://login.microsoftonline.com/consumers';
const CONSUMERS='9188040d-6c67-4c5b-b112-36a304b66dad';
const LIMITED='Files.ReadWrite.AppFolder',FULL='Files.ReadWrite';
const GUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const providerId=/^[A-Za-z0-9_.!:-]{1,512}$/;
const cleanName=x=>String(x||'OneDrive').slice(0,180);
const scopeFor=mode=>mode==='selected'?LIMITED:mode==='full'?FULL:null;
const reconnect=()=>Error('Reconnect OneDrive in Storage connections. Unsynced work remains on this device.');
export function validateWebMicrosoftConfig(config,origin){
 try{
  const u=new URL(origin),redirect=new URL(config?.redirectUri);
  if(config?.enabled!==true||u.protocol!=='https:'||u.origin!==origin||config.origin!==origin||u.username||u.password||u.port||!GUID.test(config.clientId||'')||
   (cloudConfig.microsoftClientId&&cloudConfig.microsoftClientId.toLowerCase()!==config.clientId.toLowerCase())||
   redirect.href!==`${origin}/microsoft-auth-redirect.html`||redirect.origin!==origin||redirect.username||redirect.password||redirect.search||redirect.hash)return null;
  return Object.freeze({clientId:config.clientId,origin,redirectUri:redirect.href,fullAccess:config.fullAccess===true});
 }catch{return null;}
}
export function checkMicrosoftGrant(result,mode,now=Date.now()){
 const scope=scopeFor(mode)?.toLowerCase();
 const normalize=s=>String(s).toLowerCase().replace(/^https:\/\/graph\.microsoft\.com\//,'');
 const granted=[...new Set((Array.isArray(result?.scopes)?result.scopes:[]).map(normalize))];
 const metadata=new Set(['openid','profile','offline_access','email']);if(mode==='full')metadata.add(LIMITED.toLowerCase());
 const account=result?.account,expiresAt=Number(result?.expiresOn?.getTime?.());
 if(!scope||!granted.includes(scope)||granted.some(s=>s!==scope&&!metadata.has(s))||typeof result?.accessToken!=='string'||!result.accessToken||result.accessToken.length>16384||
    !account||account.tenantId?.toLowerCase()!==CONSUMERS||typeof account.homeAccountId!=='string'||!account.homeAccountId||account.homeAccountId.length>512||!Number.isFinite(expiresAt)||expiresAt<now+90000)
  throw Error('Microsoft authorization did not return the exact personal OneDrive permission. Revoke broader prior permissions and reconnect.');
 return {accessToken:result.accessToken,expiresAt:Math.min(expiresAt-60000,now+3600000),account,mode};
}
const defaultLoader=()=>import('../vendor/msal-browser-5.32.0.mjs');
export function createStandaloneMicrosoftDrive({provider,config,windowObj=globalThis.window,origin=windowObj?.location?.origin,loader=defaultLoader,now=()=>Date.now(),makeId=()=>crypto.randomUUID(),rootStore}={}){
 const cfg=validateWebMicrosoftConfig(config,origin);
 if(!cfg)return Object.freeze({available:false,fullAccess:false});
 if(!rootStore)try{rootStore=windowObj?.localStorage;}catch{}
 if(!provider?.configureMicrosoftSessionRuntime)throw Error('Invalid OneDrive provider');
 const context=makeId();let epoch=0,record=null,grant=null,pca=null,initialization=null,connecting=false,pending=null;
 const ensureEpoch=e=>{if(e!==epoch)throw Error('OneDrive connection changed; sync stopped to protect private files.');};
 async function prepare(){
  if(pca)return pca;
  const e=epoch;if(!initialization)initialization=(async()=>{const {PublicClientApplication}=await loader();ensureEpoch(e);
   const candidate=new PublicClientApplication({auth:{clientId:cfg.clientId,authority:AUTHORITY,redirectUri:cfg.redirectUri},cache:{cacheLocation:'memoryStorage'},system:{allowPlatformBroker:false}});
   await candidate.initialize();ensureEpoch(e);pca=candidate;return candidate;
  })().catch(error=>{if(e===epoch)initialization=null;throw Error('Microsoft sign-in SDK is unavailable. Reopen Storage and retry.');});
  return initialization;
 }
 // Nonsecret root identity is persisted per account and application ID; the
 // access/refresh tokens and MSAL user session never enter this registry.
 function preserveRoot(accountId,folderId){
  const key='som-notebooks-ms-root-v1:'+cfg.clientId+':'+encodeURIComponent(accountId);
  if(!rootStore?.getItem||!rootStore?.setItem)throw Error('OneDrive workspace identity storage is unavailable.');
  const prior=rootStore.getItem(key);if(prior!==null&&prior!==folderId)throw Error('Original OneDrive app folder changed. Restore it before reconnecting; local data was not copied.');
  if(prior===null)rootStore.setItem(key,folderId);
  if(rootStore.getItem(key)!==folderId)throw Error('OneDrive workspace identity changed.');
 }
 const active=(mode=record?.mode??grant?.mode)=>grant&&grant.mode===mode&&grant.expiresAt>now();
 const clearGrant=()=>{grant=null;if(record)record={...record,accessToken:null,expiresAt:0};};
 function capture(accountId){if(!record?.accountId||!record.folderId||accountId&&accountId!==record.accountId)throw reconnect();return Object.freeze({context,epoch,mode:record.mode,accountId:record.accountId,folderId:record.folderId});}
 function assertSelection(binding){if(!binding||binding.context!==context||binding.epoch!==epoch||!record||record.mode!==binding.mode||record.accountId!==binding.accountId||record.folderId!==binding.folderId)throw Error('OneDrive account or workspace changed; private operation stopped.');return true;}
 function modeAllowed(mode){if(mode!=='selected'&&!(mode==='full'&&cfg.fullAccess))throw Error('Whole-drive access is not configured on this website.');if(record&&record.mode!==mode)throw Error('Disconnect your prior full-access or limited OneDrive connection before changing its access mode.');}
 async function authorize({mode,interactive,force}){
  modeAllowed(mode);const e=epoch;
  if(interactive&&!pca)throw Error('Microsoft sign-in is still loading. Reopen Storage and retry.');
  const client=pca||await prepare();ensureEpoch(e);
  if(pending)throw Error('OneDrive authorization is already in progress.');
  const requested=[scopeFor(mode)];let result;
  // No background popup. A connected account may silently renew via MSAL's
  // memory-only cache. If that fails the user must click Reconnect.
  const work=interactive?client.acquireTokenPopup({scopes:requested,redirectUri:cfg.redirectUri,prompt:'select_account'}):
   grant?.account?client.acquireTokenSilent({scopes:requested,account:grant.account,redirectUri:cfg.redirectUri,forceRefresh:!!force}):Promise.reject(reconnect());
  pending=work;
  try{result=await work;ensureEpoch(e);const candidate=checkMicrosoftGrant(result,mode,now());
   if(record&&grant?.account&&grant.account.homeAccountId!==candidate.account.homeAccountId)throw Error('Different OneDrive account. Disconnect before switching.');
   // When prior grant was cleared, Graph drive identity below still prevents a new account.
   grant=candidate;return {accessToken:candidate.accessToken,expiresAt:candidate.expiresAt};
  }catch(error){if(e!==epoch)throw Error('OneDrive connection changed during authorization.');if(!interactive){clearGrant();throw reconnect();}throw Error(error?.message?.includes('Different OneDrive account')?error.message:'Microsoft authorization was declined, closed, or returned an invalid permission. Try again.');}
  finally{if(pending===work)pending=null;if(e!==epoch)try{await client.clearCache();}catch{}}
 }
 const runtime={context:()=>context,generation:()=>epoch,authorize,
  read:async()=>record?{...record}:null,
  write:async c=>{
   if(c?.provider!=='microsoft'||c.msOwner!==context||c.msEpoch!==epoch||!active()||c.mode!==grant.mode||c.accessToken!==grant.accessToken||!providerId.test(c.accountId||'')||!providerId.test(c.folderId||'')||
     (record&&(record.mode!==c.mode||record.accountId!==c.accountId||record.folderId!==c.folderId)))throw Error('OneDrive account or workspace changed.');
   preserveRoot(c.accountId,c.folderId);record={provider:'microsoft',mode:c.mode,msOwner:context,msEpoch:epoch,accountId:c.accountId,folderId:c.folderId,displayName:cleanName(c.displayName),accessToken:grant.accessToken,expiresAt:Math.min(c.expiresAt,grant.expiresAt)};
  },
  clear:async()=>{epoch++;const old=pca;record=null;grant=null;pca=null;initialization=null;pending=null;connecting=false;if(old)try{await old.clearCache();}catch{} }
 };
 provider.configureMicrosoftSessionRuntime(runtime);
 async function connect(mode){modeAllowed(mode);if(connecting)throw Error('OneDrive connection is already in progress.');const e=epoch;connecting=true;
  try{const c=await provider.connect('microsoft',mode);ensureEpoch(e);if(record?.accountId!==c.accountId)throw Error('OneDrive connection changed.');return c;}
  catch(error){if(e===epoch)clearGrant();throw error;}finally{if(e===epoch)connecting=false;}
 }
 const onlyMicrosoft=p=>{if(p!=='microsoft'&&p!=='onedrive')throw Error('Wrong storage provider');};
 async function guardCall(p,fn,options={}){onlyMicrosoft(p);const binding=capture(options.accountId);const value=await fn(binding);assertSelection(binding);return value;}
 const adapter=Object.freeze({
  listConnections:()=>provider.listConnections(),connect:(p,mode='selected')=>{onlyMicrosoft(p);return connect(mode);},disconnect:p=>{onlyMicrosoft(p);return provider.disconnect('microsoft');},
  listFiles:(p,folder,opts={})=>guardCall(p,b=>provider.listFiles('microsoft',folder,{...opts,accountId:b.accountId}),opts),
  download:(p,id,opts={})=>guardCall(p,b=>provider.download('microsoft',id,{...opts,accountId:b.accountId}),opts),
  listPrivate:(p,prefix='',opts={})=>guardCall(p,b=>provider.listPrivate('microsoft',prefix,{...opts,accountId:b.accountId}),opts),
  readPrivate:(p,path,opts={})=>guardCall(p,b=>provider.readPrivate('microsoft',path,{...opts,accountId:b.accountId}),opts),
  uploadPrivate:(p,path,bytes,opts={})=>guardCall(p,b=>provider.uploadPrivate('microsoft',path,bytes,{...opts,accountId:b.accountId}),opts),
  deletePrivateAudioSession:(p,session,opts={})=>guardCall(p,b=>provider.deletePrivateAudioSession('microsoft',session,{...opts,accountId:b.accountId}),opts)
 });
 return Object.freeze({available:true,fullAccess:cfg.fullAccess,prepare,needsAuthorization:()=>!active(),capture,assertSelection,adapter});
}
// Keep standalone browser provider routing independent; never route an unknown
// provider into the native bridge, and never grant credentials to embedded Learn.
export function combineWebCloud(provider,google,microsoft){
 const select=p=>{const a=p==='google'||p==='gdrive'?google:p==='microsoft'||p==='onedrive'?microsoft:null;if(!a?.available)throw Error('Storage provider is not configured here.');return a.adapter;};
 const result={listConnections:()=>provider.listConnections()};for(const name of ['connect','disconnect','listFiles','download','anyNews','mayHoldNotebooks','lookAfresh','listPrivate','readPrivate','uploadPrivate','removePrivate','arrangePrivate','deletePrivateAudioSession'])result[name]=(p,...args)=>{const a=select(p);if(typeof a[name]!=='function')throw Error('This storage action is unavailable for the selected provider.');return a[name](p,...args);};return Object.freeze(result);
}

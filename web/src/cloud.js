import {abortIfNeeded} from './pdf-byte-source.js';
import {cloudConfig} from './config.js';
import {DriveMirror} from './drive-mirror.js';

const GOOGLE='https://www.googleapis.com/drive/v3';
const UPLOAD='https://www.googleapis.com/upload/drive/v3';
const GRAPH='https://graph.microsoft.com/v1.0';
const PRIVATE_MARKER='soMWorkspacePrivateV1';
const scopes = {
  google: {selected:['https://www.googleapis.com/auth/drive.file'],full:['https://www.googleapis.com/auth/drive']},
  microsoft:{selected:['offline_access','Files.ReadWrite.AppFolder'],full:['offline_access','Files.ReadWrite']},
};
const gFields='id,name,mimeType,size,modifiedTime,md5Checksum,ownedByMe,shared,trashed';
const mFields='id,name,size,folder,file,lastModifiedDateTime,eTag,parentReference,shared';
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
let connectionCache = new Map();
let inflight = new Map();
const generation=new Map();
const disconnecting=new Set();
const epoch=p=>generation.get(p)||0;
// What travels to and from a provider belongs to one sign-in. Logging out ends it at once: what is on its way is
// dropped, and nothing follows. A provider shows a file only when all of it has arrived, so none is left half there.
const sessions=new Map(),sessionOf=new WeakMap(),loggedOut=()=>new DOMException('Stopped by logging out','AbortError');
const sessionFor=p=>{if(!sessions.has(p))sessions.set(p,new AbortController());return sessions.get(p).signal;};
const goingOn=signal=>{if(signal?.aborted)throw loggedOut();};
const eitherSignal=(a,b)=>!a?b:!b?a:AbortSignal.any?AbortSignal.any([a,b]):(c=>{for(const s of [a,b])if(s.aborted)c.abort();else s.addEventListener('abort',()=>c.abort(),{once:true});return c.signal;})(new AbortController());
/** A request the app itself cannot take back is no longer waited for. */
const unlessStopped=(promise,signal)=>!signal?promise:new Promise((ok,no)=>{const end=()=>no(loggedOut());if(signal.aborted)end();signal.addEventListener('abort',end,{once:true});promise.then(ok,no).finally(()=>signal.removeEventListener('abort',end));});
/** Ends every transfer of this provider that is under way. The connection itself stays until disconnect(). */
export function stopTransfers(provider){provider=assertProvider(provider);sessions.get(provider)?.abort();sessions.delete(provider);const c=connectionCache.get(provider);if(c)connectionCache.set(provider,{...c});}
const advance=p=>{generation.set(p,epoch(p)+1);if(p==='google')lookAfresh();};
let config=cloudConfig;
// Learn injects its existing Drive token session into this exact provider
// implementation. Only the trusted host module configures it; the embedded
// editor receives a token-free method adapter.
let googleSessionRuntime=null,microsoftSessionRuntime=null;
export function configureGoogleSessionRuntime(runtime){
  if(googleSessionRuntime && googleSessionRuntime!==runtime)throw Error('Google session runtime already configured');
  if(!runtime || ['context','generation','authorize','read','write','clear'].some(k=>typeof runtime[k]!=='function'))throw Error('Invalid Google session runtime');
  googleSessionRuntime=runtime;
}
export function configureMicrosoftSessionRuntime(runtime){
 if(microsoftSessionRuntime&&microsoftSessionRuntime!==runtime)throw Error('Microsoft session runtime already configured');
 if(!runtime||['context','generation','authorize','read','write','clear'].some(k=>typeof runtime[k]!=='function'))throw Error('Invalid Microsoft session runtime');
 microsoftSessionRuntime=runtime;
}
function runtimeFor(p){return p==='google'?googleSessionRuntime:p==='microsoft'?microsoftSessionRuntime:null;}
function externalGoogle(c){return c?.provider==='google'&&googleSessionRuntime;}
function assertMicrosoftContext(c){if(c?.provider==='microsoft'&&microsoftSessionRuntime&&(c.msOwner!==microsoftSessionRuntime.context()||c.msEpoch!==microsoftSessionRuntime.generation()))throw Error('OneDrive account changed; sync stopped to protect private files');}
function assertExternalContext(c){assertGoogleContext(c);assertMicrosoftContext(c);}
function assertGoogleContext(c){if(externalGoogle(c)&&(c.learnOwner!==googleSessionRuntime.context()||c.learnEpoch!==googleSessionRuntime.generation()))throw Error('Learn Drive connection changed; sync stopped to protect private files');}

const native=()=>globalThis.Capacitor?.Plugins?.WorkspaceNative ?? globalThis.window?.Capacitor?.Plugins?.WorkspaceNative;
// Explicit native HTTP rather than relying on the WebView fetch interceptor:
// the Capacitor interceptor does not consistently forward redirect options.
// The transport here disables native redirects and avoids the CORS origin on
// OAuth exchanges. Firefox and other web browsers use fetch directly.
const getFetch=()=>networkRequest;
// How far this device's date is ahead of Google's (behind: less than zero). Every answer of Google says its own time.
let ahead=0;
export const dateAhead=()=>ahead;
function noteDate(url,headers){if(url.hostname!=='www.googleapis.com')return;const at=Date.parse(headers.get('date')||'');if(at)ahead=Date.now()-at;}
async function networkRequest(url,init={}){
  const transport=globalThis.Capacitor?.Plugins?.CapacitorHttp ?? globalThis.window?.Capacitor?.Plugins?.CapacitorHttp;
  const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.port)throw Error('Unsafe cloud network URL');
  const binary=init.responseType==='arraybuffer';const {responseType,...webInit}=init;
  if(!transport?.request){
   try{const r=await globalThis.fetch(url,webInit);if(r?.headers)noteDate(u,r.headers);return r;}
   catch(error){
    if(init.signal?.aborted||error?.name==='AbortError')throw error;
    if(error instanceof TypeError||error?.name==='NetworkError'||/network (is )?(not reachable|unreachable)/i.test(error?.message))throw transferError();
    throw error;
   }
  }
  let data=init.body,dataType;
  if(data instanceof Blob)data=new Uint8Array(await data.arrayBuffer());
  if(data instanceof ArrayBuffer)data=new Uint8Array(data);
  if(ArrayBuffer.isView(data)){const view=new Uint8Array(data.buffer,data.byteOffset,data.byteLength);let b='';for(let i=0;i<view.length;i+=16384)b+=String.fromCharCode(...view.subarray(i,i+16384));data=btoa(b);dataType='file';}
  let result;
  goingOn(init.signal);try{result=await unlessStopped(transport.request({url,method:init.method||'GET',headers:init.headers||{},...(data!==undefined?{data}:{}),...(dataType?{dataType}:{}),responseType:binary?'arraybuffer':'text',disableRedirects:true,connectTimeout:30000,readTimeout:120000}),init.signal);}
  catch{goingOn(init.signal);throw transferError();}
  const headers=new Headers(result.headers||{}),status=Number(result.status);let payload=result.data;noteDate(u,headers);
  if(binary&&status>=200&&status<300){if(typeof payload!=='string')throw Error('Unexpected binary cloud response');if(payload.length>Math.ceil(config.maxCloudFileBytes/3)*4+8192)throw Error('Cloud file exceeds size limit');payload=Uint8Array.from(atob(payload),c=>c.charCodeAt(0));}
  else if(typeof payload!=='string'&&payload!=null)payload=JSON.stringify(payload);
  if([204,205,304].includes(status))payload=null;
  return new Response(payload,{status,headers});
}
const normalizeProvider=(p)=>p==='onedrive'?'microsoft':p==='gdrive'?'google':p;
function assertProvider(provider){provider=normalizeProvider(provider); if(!scopes[provider])throw Error('Unknown cloud provider');return provider;}
function ensureBridge(){const n=native();if(!n?.getSecret||!n?.setSecret||!n?.deleteSecret)throw Error('Cloud connections require the installed mobile app and its secure storage.');return n;}
const key=(p)=>`workspace.cloud.v1.${p}`;
function base64url(bytes){let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function decode64url(value){const s=value.replace(/-/g,'+').replace(/_/g,'/');return Uint8Array.from(atob(s.padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));}
export async function sha256(bytes){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');}
function random64(){return base64url(crypto.getRandomValues(new Uint8Array(32)));}
// In Drive people see their own names: Notebooks/<their folders>/<title>, and Annotations/ for marks on
// PDFs and everything else the app keeps. What a file really is stands in tags only the app reads, so
// a name can change without anything being lost. Files without a tag carry it in their name (wk1-…).
const FILE_TAG='somFile',FOLDER_TAG='somFolder',NOTEBOOKS='notebooks',ANNOTATIONS='annotations',FOLDER='application/vnd.google-apps.folder';
const TREE_NAMES={[NOTEBOOKS]:'Notebooks',[ANNOTATIONS]:'Annotations'},listFields='id,name,size,shared,ownedByMe,parents,appProperties';
export function identityOf(f){
 const tag=f.appProperties;if(tag?.[FILE_TAG]!=='1')return parsePhysicalName(f.name||'');
 try{validatedPath(tag.somPath);return /^[a-f0-9]{64}$/.test(tag.somHash||'')?{path:tag.somPath,hash:tag.somHash}:null;}catch{return null;}
}
const tagsFor=(path,hash)=>({[FILE_TAG]:'1',somPath:path,somHash:hash});
export const driveName=(title,ending)=>(String(title||'').replace(/[\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim().slice(0,150)||'Untitled')+ending;
// One look at the folders for each round of changes; made when first needed.
const trees=new Map();
async function driveTree(c,fresh=false){
 const root=c.folderId||await verifyPrivateRoot(c),kept=trees.get(c.accountId),seen=mirrors.get(c.accountId);
 // Folders looked at since the last whole look are still the same, or Drive would have said so.
 if(!fresh&&kept?.root===root&&(Date.now()-kept.at<120000||seen?.root===root&&kept.at>=seen.full))return kept;
 const byKey=new Map(),tree={root,byKey,at:Date.now()};
 for(const f of (await googleList(c,`trashed = false and mimeType = '${FOLDER}' and appProperties has { key='${FOLDER_TAG}' and value='1' }`,'id,name,parents,ownedByMe,shared,appProperties')).sort((a,b)=>a.id<b.id?-1:1)){const key=f.appProperties?.somKey;if(!key||!f.ownedByMe||byKey.has(key))continue;byKey.set(key,{id:f.id,name:f.name,parent:f.parents?.[0]});}
 trees.set(c.accountId,tree);return tree;
}
const making=new Map();
async function driveFolder(c,key,name){
 const tree=await driveTree(c),parent=TREE_NAMES[key]?tree.root:await driveFolder(c,NOTEBOOKS),want=TREE_NAMES[key]||driveName(name,''),old=tree.byKey.get(key);
 if(old){if(old.name!==want||old.parent!==parent){await rawApi(c,mkurl(`${GOOGLE}/files/${idPart(old.id)}`,{fields:'id',...(old.parent!==parent?{addParents:parent,removeParents:old.parent}:{})}),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:want})});mirrors.get(c.accountId)?.moved(old.id,{});old.name=want;old.parent=parent;}return old.id;}
 const lock=c.accountId+'|'+key;if(!making.has(lock))making.set(lock,(async()=>{const f=await jsonApi(c,`${GOOGLE}/files?fields=id,name`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:want,mimeType:FOLDER,parents:[parent],appProperties:{[FOLDER_TAG]:'1',somKey:key}})});if(!f?.id)throw Error('Drive folder could not be made. Will retry.');mirrors.get(c.accountId)?.made(f.id);tree.byKey.set(key,{id:f.id,name:want,parent});return f.id;})().finally(()=>making.delete(lock)));
 return making.get(lock);
}
/** place: {name, folder: 'notebooks' | 'annotations' | {id,name}} */
const folderOf=(c,place)=>typeof place?.folder==='object'?driveFolder(c,'folder-'+place.folder.id,place.folder.name):driveFolder(c,place?.folder||ANNOTATIONS);
/** Gives every file its name and folder. entries come from listPrivate; places says where each belongs. */
export async function arrangePrivate(provider,entries,placeOf,options={}){
 if(assertProvider(provider)!=='google')return {moved:0};
 return withConnection(provider,async c=>{
  const seen=await seenBefore(c,options),root=seen?seen.root:await verifyPrivateRoot(c);await driveTree(c,!seen);let moved=0,next=0,failed=null;const jobs=[];
  for(const e of entries){const place=placeOf(e.path),parent=await folderOf(c,place),name=place?.name||(e.tagged?e.name:physicalName(e.path,e.hash));for(const id of [e.id,...(e.alternateIds||[])])if(e.parent!==parent||e.name!==name||place&&!e.tagged)jobs.push([e,id,parent,name,place]);}
  await Promise.all(Array.from({length:Math.min(4,jobs.length)},async()=>{while(next<jobs.length&&!failed){const [e,id,parent,name,place]=jobs[next++],r=await rawApi(c,mkurl(`${GOOGLE}/files/${idPart(id)}`,{fields:'id',...(e.parent!==parent?{addParents:parent,...(e.parent?{removeParents:e.parent}:{})}:{})}),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,...(place&&!e.tagged?{appProperties:tagsFor(e.path,e.hash)}:{})})},true);if(!r.ok&&r.status!==404)failed=await errorResponse(r);else{moved++;const change={parent,name,tagged:e.tagged||!!place};Object.assign(e,change);mirrors.get(c.accountId)?.moved(id,change);}}}));
  if(failed)throw failed;if(seen?.named)return {moved};
  // The folder's first name said nothing to the person who finds it in their Drive.
  const f=await jsonApi(c,mkurl(`${GOOGLE}/files/${idPart(root)}`,{fields:'id,name'}));if(f.name===OLD_ROOT_NAME)await rawApi(c,mkurl(`${GOOGLE}/files/${idPart(root)}`,{fields:'id'}),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:config.googleFolderName})});
  const now=mirrors.get(c.accountId);if(now)now.named=true;return {moved};
 },options);
}
const OLD_ROOT_NAME='Workspace private files';
export async function makePkce(){const verifier=random64();return {verifier,challenge:base64url(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(verifier)))),state:random64()};}
export function verifyCallback(value,redirectUri,state){let actual,expected;try{actual=new URL(value);expected=new URL(redirectUri);}catch{throw Error('Invalid OAuth response');}
  if(actual.protocol!==expected.protocol||actual.host!==expected.host||actual.pathname!==expected.pathname||actual.username||actual.password||actual.hash)throw Error('Unexpected OAuth redirect');
  if(actual.searchParams.getAll('state').length!==1||actual.searchParams.get('state')!==state)throw Error('OAuth state mismatch');
  if(actual.searchParams.has('error'))throw Error(`Provider declined authorization (${actual.searchParams.get('error')})`);
  const codes=actual.searchParams.getAll('code');if(codes.length!==1||!codes[0])throw Error('OAuth response missing code');return codes[0];
}
function validatedPath(path){if(typeof path!=='string'||!path||encoder.encode(path).length>135||path.split('/').some(p=>!p||p==='.'||p==='..')||/[\\\u0000-\u001f]/.test(path))throw Error('Invalid private file path (maximum 135 UTF-8 bytes)');return path;}
export function physicalName(path,hash){validatedPath(path);if(!/^[a-f0-9]{64}$/.test(hash))throw Error('Invalid content hash');return `wk1-${base64url(encoder.encode(path))}-${hash}`;}
export function parsePhysicalName(name){const m=/^wk1-([A-Za-z0-9_-]+)-([a-f0-9]{64})$/.exec(name);if(!m)return null;try{let path=decoder.decode(decode64url(m[1]));if(physicalName(path,m[2])!==name)return null;return {path,hash:m[2]};}catch{return null;}}
const idPart=id=>encodeURIComponent(id);
const escGoogle=value=>String(value).replace(/\\/g,'\\\\').replace(/'/g,"\\'");
const mkurl=(base,params)=>{const u=new URL(base);for(const[k,v]of Object.entries(params||{}))if(v!==undefined&&v!==null)u.searchParams.set(k,String(v));return u.href;};
function trustedUrl(url,provider){const u=new URL(url);const host=provider==='google'?'www.googleapis.com':'graph.microsoft.com';if(u.protocol!=='https:'||u.hostname!==host||u.username||u.password||u.port)throw Error('Invalid provider API URL');return u.href;}
async function errorResponse(r){let code='';try{const j=await r.clone().json();code=j?.error?.code??j?.error??'';}catch{}let e=Error(`Cloud request failed (${r.status}${typeof code==='string'&&/^[\w.-]+$/.test(code)?`, ${code}`:''})`);e.status=r.status;e.retryAfter=r.headers?.get?.('retry-after')||null;return e;}
async function save(c){if(externalGoogle(c)){assertGoogleContext(c);await googleSessionRuntime.write(c);return c;}if(c.provider==='microsoft'&&microsoftSessionRuntime){assertMicrosoftContext(c);await microsoftSessionRuntime.write(c);return c;}const start=epoch(c.provider);await ensureBridge().setSecret({key:key(c.provider),value:JSON.stringify(c)});if(disconnecting.has(c.provider)||start!==epoch(c.provider))throw Error('Cloud connection changed before it was saved.');connectionCache.set(c.provider,c);return c;}
async function load(p){p=assertProvider(p);if(p==='google'&&googleSessionRuntime){const c=await googleSessionRuntime.read();if(c)assertGoogleContext(c);return c;}if(p==='microsoft'&&microsoftSessionRuntime){const c=await microsoftSessionRuntime.read();if(c)assertMicrosoftContext(c);return c;}if(disconnecting.has(p))return null;if(connectionCache.has(p))return connectionCache.get(p);const start=epoch(p);let result=await ensureBridge().getSecret({key:key(p)});if(disconnecting.has(p)||start!==epoch(p)||!result?.value)return null;let c=JSON.parse(result.value);if(c.provider!==p||!c.accountId||!scopes[p]?.[c.mode])throw Error('Invalid stored cloud connection. Reconnect this provider.');connectionCache.set(p,c);return c;}
function publicConnection(c){return {provider:c.provider,mode:c.mode,accountId:c.accountId,displayName:c.displayName||'',folderId:c.folderId||null};}
export async function listConnections(){if(globalThis.somDesktop?.native===true&&globalThis.somDesktop.cloudConfigured!==true)return [];if(!native()&&!googleSessionRuntime&&!microsoftSessionRuntime)return [];let result=[];for(let p of (native()?['google','microsoft']:['google','microsoft'].filter(p=>runtimeFor(p)))){
 // During a pending native disconnect the old secure record may still exist.
 // Do not offer that account as a destination, even if load has read it.
 const start=epoch(p);if(disconnecting.has(p))continue;let c=await load(p);
 if(c&&!disconnecting.has(p)&&start===epoch(p))result.push(publicConnection(c));}return result;}
async function tokenExchange(params){const authority=new URL(config.microsoftAuthority);if(authority.protocol!=='https:'||authority.hostname!=='login.microsoftonline.com'||authority.username||authority.password)throw Error('Invalid Microsoft authorization settings');
  const response=await getFetch()(`${authority.href.replace(/\/$/,'')}/token`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params).toString(),credentials:'omit',redirect:'error'});if(!response.ok)throw await errorResponse(response);const t=await response.json();if(!t.access_token)throw Error('Microsoft token missing');return t;
}
function applyToken(c,t){const granted=typeof t.scope==='string'?t.scope.toLowerCase().split(/\s+/):[];const required=c.mode==='selected'?'files.readwrite.appfolder':'files.readwrite';if(!granted.includes(required))throw Error('Microsoft did not grant the requested file permission');if(c.mode==='selected'&&granted.some(s=>['files.readwrite','files.readwrite.all','files.read.all','files.read','sites.read.all','sites.readwrite.all'].includes(s)))throw Error('Microsoft returned broader permissions than selected. Revoke this app’s prior access before reconnecting.');return {...c,accessToken:t.access_token,refreshToken:t.refresh_token??c.refreshToken,expiresAt:Date.now()+Math.max(0,Number(t.expires_in||3600)-120)*1000};}
async function googleToken(mode,interactive,force=false){const n=googleSessionRuntime?null:ensureBridge();if(!googleSessionRuntime&&typeof n.googleAuthorize!=='function')throw Error('Google Drive API connection requires the native Google authorization SDK. Use the Files picker to import from Drive in the meantime.');const requested=scopes.google[mode];let t=googleSessionRuntime?await googleSessionRuntime.authorize({scopes:requested,interactive,force}):await n.googleAuthorize({scopes:requested,interactive,force});if(!t?.accessToken)throw Error('Google authorization did not return an access token');if(!Array.isArray(t.grantedScopes)||requested.some(s=>!t.grantedScopes.includes(s)))throw Error('Google Drive access was not granted');if(mode==='selected'&&t.grantedScopes.some(s=>/^https:\/\/www\.googleapis\.com\/auth\/drive(?:\.readonly|\.metadata(?:\.readonly)?)?$/.test(s)))throw Error('Google returned broader permissions than selected. Revoke this app’s prior access before reconnecting.');return t.accessToken;}
function transferError(){return Object.assign(Error('Cloud network request failed. Check your connection and retry.'),{network:true});}
// A connection may drop while two devices are catching up. Replay reads only,
// with jitter. Keep account and cancellation checks on both sides of each try.
async function rawApi(c,url,init={},allowFailure=false){
 const session=sessionOf.get(c),signal=eitherSignal(init.signal,session);
 const read=c.provider==='google'&&(!init.method||init.method==='GET');
 const target=trustedUrl(url,c.provider);
 for(let attempt=0;;attempt++){
  goingOn(session);abortIfNeeded(signal);assertExternalContext(c);
  try{
   const response=await getFetch()(target,{...init,...(read?{cache:'no-store'}:{}),...(signal?{signal}:{}),credentials:'omit',redirect:'error',headers:{...init.headers,Authorization:`Bearer ${c.accessToken}`}});
   assertExternalContext(c);goingOn(session);abortIfNeeded(signal);
   if(!response.ok&&!allowFailure)throw await errorResponse(response);
   return response;
  }catch(error){
   if(!read||attempt>=2||!error.network&&![408,429,502,503,504].includes(error.status))throw error;
   const wait=error.retryAfter?Number(error.retryAfter)*1000:0;
   if(!Number.isFinite(wait)||wait>2000)throw error;
   const delay=Math.max(wait,180*3**attempt+Math.random()*150);
   await unlessStopped(new Promise(resolve=>setTimeout(resolve,delay)),signal);
  }
 }
}
async function jsonApi(c,url,init={}){return (await rawApi(c,url,init)).json();}
async function identify(c){if(c.provider==='google'){const data=await jsonApi(c,mkurl(`${GOOGLE}/about`,{fields:'user(permissionId,displayName)'}));if(!data?.user?.permissionId)throw Error('Could not identify Google account');return {...c,accountId:data.user.permissionId,displayName:data.user.displayName||'Google Drive'};}
  const root=await jsonApi(c,`${GRAPH}/me/drive/special/approot?$select=id,name,parentReference,shared`);const driveId=root?.parentReference?.driveId;if(!driveId||!root.id)throw Error('Could not identify OneDrive account');return {...c,accountId:driveId,displayName:'OneDrive',folderId:root.id};
}
/** Runs fn with the pass for the account's Drive, and again with a fresh one where a 401 comes back. For our own server, which asks Google whose it is. */
export const withPass=(fn,accountId)=>withConnection('google',c=>fn(c.accessToken),{accountId});
/** Where Google keeps the photo of the person whose Drive this is, or ''. The Drive permission already covers it. */
export async function accountPhotoLink(provider,options={}){
 if(assertProvider(provider)!=='google')return '';
 return withConnection(provider,async c=>{const u=(await jsonApi(c,mkurl(`${GOOGLE}/about`,{fields:'user(permissionId,photoLink)'})))?.user;return u?.permissionId===c.accountId&&typeof u.photoLink==='string'?u.photoLink:'';},options);
}
// ---- What was last seen in Drive (drive-mirror.js). Used only where the caller says recent:true: the sync engine.
const mirrors=new Map();
// Files that Drive said are new. Its list can be a moment behind: a look that lacks one of them is not kept as the picture.
const awaited=new Map();
const forgetMirror=c=>{mirrors.delete(c.accountId);};
/** The picture for this account, once Drive has said that nobody else changed anything. Else null: look for yourself. */
async function seenBefore(c,options){
 const m=options.recent&&c.provider==='google'?mirrors.get(c.accountId):null;if(!m)return null;
 const holds=m.root===c.folderId&&await m.holds(mark=>jsonApi(c,mkurl(`${GOOGLE}/changes`,{pageToken:mark,pageSize:100,spaces:'drive',fields:'nextPageToken,newStartPageToken,changes(fileId,removed,file(trashed,appProperties))'})),options.afresh);
 if(holds&&mirrors.get(c.accountId)===m)return m;if(m.news.length)awaited.set(c.accountId,m.news);if(mirrors.get(c.accountId)===m)forgetMirror(c);return null;
}
const driveMark=async c=>{const v=(await jsonApi(c,mkurl(`${GOOGLE}/changes/startPageToken`,{fields:'startPageToken'})))?.startPageToken;return typeof v==='string'&&v?v:null;};
/** Did anyone else change something since this window last looked? One small question. True also when it can't tell. */
export async function anyNews(provider,options={}){if(assertProvider(provider)!=='google')return true;const o={...options,recent:true,afresh:true};/* no answer: withConnection forgets the picture, so that the look which follows finds out */return withConnection(provider,async c=>!await seenBefore(c,o),o);}
/** One look at the list of files: may this account hold a notebook or PDF outside its Trash? What is in the Trash waits in
 * the folder Annotations; gone: what this device knows to be in the Trash, though Drive may not have moved it yet.
 * True also when the list doesn't tell; then a whole sync has to. */
export async function mayHoldNotebooks(provider,{gone=[],...options}={}){
 if(assertProvider(provider)!=='google')return true;const o={...options,recent:true};return withConnection(provider,async c=>{
  const files=(await privateEntries(c,'',o)).filter(e=>/^[nmp]\//.test(e.path)&&!e.path.startsWith('n/folders/')&&!gone.includes(e.path.split('/')[1]));if(!files.length)return false;
  const trash=(await driveTree(c)).byKey.get(ANNOTATIONS)?.id;return !trash||files.some(e=>e.parent!==trash);},o);
}
/** The next look is a whole one, whatever was seen before. */
export function lookAfresh(){mirrors.clear();awaited.clear();}
async function msAuthorize(mode){const n=ensureBridge();if(!config.microsoftClientId||!config.microsoftRedirectUri)throw Error('Microsoft connection must be configured with a registered public mobile OAuth client before release.');if(typeof n.authorize!=='function')throw Error('Missing system-browser authorization bridge');const p=await makePkce();const url=mkurl(`${config.microsoftAuthority}/authorize`,{client_id:config.microsoftClientId,response_type:'code',redirect_uri:config.microsoftRedirectUri,scope:scopes.microsoft[mode].join(' '),state:p.state,code_challenge:p.challenge,code_challenge_method:'S256',prompt:'consent'});const result=await n.authorize({url,redirectUri:config.microsoftRedirectUri});const code=verifyCallback(result?.url,config.microsoftRedirectUri,p.state);const token=await tokenExchange({grant_type:'authorization_code',client_id:config.microsoftClientId,redirect_uri:config.microsoftRedirectUri,code,code_verifier:p.verifier,scope:scopes.microsoft[mode].join(' ')});if(!token.refresh_token)throw Error('OneDrive offline access not granted');return applyToken({provider:'microsoft',mode},token);}
export async function connect(provider,mode='selected',options={}){provider=assertProvider(provider);if(mode==='folder'||mode==='app')mode='selected';if(!scopes[provider][mode])throw Error('Invalid cloud access mode');const external=runtimeFor(provider);if(!external)ensureBridge();const owner=external?external.context():null;const runtimeEpoch=external?external.generation():null;if(external&&!owner)throw Error('Sign in to Learn before connecting a private workspace');if(disconnecting.has(provider))throw Error('Cloud disconnect is in progress');const connectEpoch=epoch(provider);let old=await load(provider);if(mode==='selected'&&old?.mode==='full')throw Error('Disconnect your full-access connection and revoke its prior permissions in the provider first, then reconnect in limited mode.');let c=provider==='google'?{provider,mode,...(external?{learnOwner:owner,learnEpoch:runtimeEpoch}:{}),accessToken:await googleToken(mode,true),expiresAt:Date.now()+25*60000}:external?{provider,mode,msOwner:owner,msEpoch:runtimeEpoch,...await external.authorize({mode,interactive:true,force:false})}:await msAuthorize(mode);c=await identify(c);if(old&&old.accountId!==c.accountId)throw Error('Different cloud account. Disconnect the previous account before switching.');if(old?.folderId){if(provider==='microsoft'&&c.folderId!==old.folderId)throw Error('OneDrive app folder changed; reconnect original workspace.');c.folderId=old.folderId;}await verifyPrivateRoot(c,{allowCreate:options.allowCreate??!external,beforeCreate:options.beforeCreate});if(connectEpoch!==epoch(provider))throw Error('Cloud connection changed during authorization');advance(provider);return publicConnection(await save(c));}
export async function disconnect(provider){provider=assertProvider(provider);stopTransfers(provider);const runtime=runtimeFor(provider);if(runtime){advance(provider);await runtime.clear();return;}const n=ensureBridge();if(disconnecting.has(provider))return;disconnecting.add(provider);advance(provider);connectionCache.delete(provider);try{await inflight.get(provider)?.catch(()=>{});if(provider==='google'&&typeof n.googleDisconnect==='function')await n.googleDisconnect();}finally{try{await n.deleteSecret({key:key(provider)});}finally{connectionCache.delete(provider);disconnecting.delete(provider);}}}
async function refresh(c,force=false){const startEpoch=epoch(c.provider);let updated;if(c.provider==='google'){updated={...c,accessToken:await googleToken(c.mode,false,force),expiresAt:Date.now()+25*60000};}else if(microsoftSessionRuntime){assertMicrosoftContext(c);updated={...c,...await microsoftSessionRuntime.authorize({mode:c.mode,interactive:false,force})};}else{if(!c.refreshToken)throw Error('OneDrive session expired; reconnect to continue sync.');updated=applyToken(c,await tokenExchange({grant_type:'refresh_token',client_id:config.microsoftClientId,refresh_token:c.refreshToken,scope:scopes.microsoft[c.mode].join(' ')}));}
  updated=await identify(updated);if(updated.accountId!==c.accountId||c.provider==='microsoft'&&updated.folderId!==c.folderId)throw Error('Cloud account changed. Reconnect before syncing to avoid sending your files to the wrong account.');if(startEpoch!==epoch(c.provider))throw Error('Cloud connection changed during refresh');return save(updated);}
async function active(provider,force=false){provider=assertProvider(provider);const start=epoch(provider);if(disconnecting.has(provider))throw Error('Cloud disconnect is in progress');let c=await load(provider);if(disconnecting.has(provider)||start!==epoch(provider))throw Error('Cloud connection changed; retry with the selected account.');if(!c)throw Error('Connect your cloud account first');if(!force&&c.expiresAt>Date.now())return c;if(!inflight.has(provider)){let task=refresh(c,force).finally(()=>inflight.delete(provider));inflight.set(provider,task);}return inflight.get(provider);}
async function withConnection(provider,fn,options={}){const session=sessionFor(assertProvider(provider));const check=c=>{goingOn(session);if(!sessionOf.has(c))sessionOf.set(c,session);if(options.accountId&&c.accountId!==options.accountId)throw Error('Cloud account mismatch; sync stopped to protect your private files');return c;};let c=check(await active(provider));try{return await fn(c);}catch(e){/* what was seen may be why it failed */if(options.recent)forgetMirror(c);if(e.status!==401)throw e;return fn(check(await active(provider,true)));}}
async function googleList(c,q,fields=gFields){let out=[],pageToken;do{let r=await jsonApi(c,mkurl(`${GOOGLE}/files`,{q,fields:`nextPageToken,files(${fields})`,pageSize:1000,pageToken,spaces:'drive'}));out.push(...(r.files||[]));pageToken=r.nextPageToken;}while(pageToken);return out;}
async function graphList(c,url){let out=[];while(url){let r=await jsonApi(c,url);out.push(...(r.value||[]));url=r['@odata.nextLink'];}return out;}
async function verifyPrivateRoot(c,{allowCreate=false,beforeCreate}={}){if(c.provider==='google'){
    const q=`trashed = false and 'root' in parents and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='${PRIVATE_MARKER}' and value='1' }`;
    let roots=await googleList(c,q,'id,name,ownedByMe,shared');
    if(!roots.length){
      if(c.folderId)throw Error('Your connected private workspace is no longer visible. Restore access to the original folder; no replacement was created.');
      if(!allowCreate)throw Error('No private workspace is visible. Connect the same Google Cloud project/account or explicitly create a workspace.');
      // Somebody new. The app may still say no, before anything is made in their Drive.
      await beforeCreate?.();
      const root=await jsonApi(c,`${GOOGLE}/files?fields=id,name,ownedByMe,shared`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:config.googleFolderName,mimeType:'application/vnd.google-apps.folder',appProperties:{[PRIVATE_MARKER]:'1'},parents:['root']})});roots=await googleList(c,q,'id,name,ownedByMe,shared');if(!roots.length||!roots.some(found=>found.id===root.id))throw Error('New workspace is not yet visible. Wait, then reconnect without creating another folder.');}
    // Never pick a hidden/ambiguous duplicate and silently exclude existing data.
    if(roots.length!==1)throw Error('Multiple private workspace folders exist. Resolve the duplicate folders in Drive before syncing.');let root=roots[0];if(c.folderId&&c.folderId!==root.id)throw Error('Private workspace folder changed. No data was copied to a different folder.');if(!root.ownedByMe||root.shared)throw Error('Your workspace folder is shared or not owned by you. Make it private before syncing.');c.folderId=root.id;return root.id;
  }
  const root=await jsonApi(c,`${GRAPH}/me/drive/special/approot?$select=id,shared,parentReference`);if(!root?.id||root.shared||root.parentReference?.driveId!==c.accountId||(c.folderId&&c.folderId!==root.id))throw Error('OneDrive app folder changed or is shared. Make it private before syncing.');c.folderId=root.id;return root.id;
}
function mapGoogle(f){return {id:f.id,name:f.name,isFolder:f.mimeType==='application/vnd.google-apps.folder',mimeType:f.mimeType,size:Number(f.size||0),modifiedAt:f.modifiedTime||null,revision:f.md5Checksum||null};}
function mapMicrosoft(f){return {id:f.id,name:f.name,isFolder:!!f.folder,mimeType:f.file?.mimeType||'',size:Number(f.size||0),modifiedAt:f.lastModifiedDateTime||null,revision:f.eTag||null};}
export async function listFiles(provider,folderId=null,options={}){return withConnection(provider,async c=>{const selectedRoot=c.mode==='selected'&&c.provider==='microsoft'?await verifyPrivateRoot(c):null;const id=folderId||(selectedRoot||(c.mode==='selected'?await verifyPrivateRoot(c):'root'));if(selectedRoot&&folderId&&folderId!==selectedRoot){throw Error('Selected mode only browses the app folder. Use Files picker for other folders.');}if(c.provider==='google'){let files=await googleList(c,`trashed = false and '${escGoogle(id)}' in parents`);return files.map(mapGoogle);}return (await graphList(c,mkurl(id==='root'?`${GRAPH}/me/drive/root/children`:`${GRAPH}/me/drive/items/${idPart(id)}/children`,{'$select':mFields,'$top':200}))).map(mapMicrosoft);},options);}
async function fetchUnsigned(url,maxBytes=config.maxCloudFileBytes,options={}){abortIfNeeded(options.signal);const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.port)throw Error('Unsafe cloud download URL');let r;let target=u;for(let step=0;step<4;step++){r=await getFetch()(target.href,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'manual',responseType:'arraybuffer',signal:options.signal});if(![301,302,303,307,308].includes(r.status))break;const location=r.headers.get('location');if(!location)throw Error('Missing cloud download redirect');target=new URL(location,target);if(target.protocol!=='https:'||target.username||target.password||target.port)throw Error('Unsafe cloud download redirect');}if(!r.ok)throw await errorResponse(r);return checkedBytes(r,maxBytes,options);}
async function checkedBytes(r,maxBytes,{signal,onProgress}={}){abortIfNeeded(signal);let len=Number(r.headers?.get?.('content-length')||0);if(len>maxBytes)throw Error('Cloud file exceeds size limit');if(r.body?.getReader){const reader=r.body.getReader();let chunks=[],total=0;try{while(true){abortIfNeeded(signal);let {done,value}=await reader.read();if(done)break;total+=value.length;if(total>maxBytes){await reader.cancel();throw Error('Cloud file exceeds size limit');}chunks.push(value);onProgress?.({phase:"download",loaded:total,total:len});}}finally{if(signal?.aborted)await reader.cancel().catch(()=>{});reader.releaseLock();}let out=new Uint8Array(total),offset=0;for(let c of chunks){out.set(c,offset);offset+=c.length;}return out;}let bytes=new Uint8Array(await r.arrayBuffer());abortIfNeeded(signal);onProgress?.({phase:"download",loaded:bytes.length,total:bytes.length});if(bytes.length>maxBytes)throw Error('Cloud file exceeds size limit');return bytes;}
async function downloadFrom(c,id,privateRoot=null,options={}){abortIfNeeded(options.signal);if(c.provider==='google'){let f=await jsonApi(c,mkurl(`${GOOGLE}/files/${idPart(id)}`,{fields:'id,name,size,mimeType,trashed,parents,ownedByMe,shared,appProperties'}));if(privateRoot&&(!identityOf(f)||!f.ownedByMe||f.shared&&f.appProperties?.[FILE_TAG]!=='1'))throw Error('Private cloud file is outside the verified folder or shared');if(f.trashed)throw Object.assign(Error('This file was moved to Trash in Drive.'),{status:404});if(f.mimeType?.startsWith('application/vnd.google-apps.')||Number(f.size||0)>config.maxCloudFileBytes)throw Error('File unavailable or unsupported');return checkedBytes(await rawApi(c,mkurl(`${GOOGLE}/files/${idPart(id)}`,{alt:'media'}),{responseType:'arraybuffer',signal:options.signal}),config.maxCloudFileBytes,options);}
  let f=await jsonApi(c,mkurl(`${GRAPH}/me/drive/items/${idPart(id)}`,{'$select':'id,size,file,parentReference,shared,@microsoft.graph.downloadUrl'}));if(privateRoot&&(f.parentReference?.id!==privateRoot||f.shared))throw Error('Private cloud file is outside the verified folder or shared');options={...options,signal:eitherSignal(options.signal,sessionOf.get(c))};if(!f.file||Number(f.size||0)>config.maxCloudFileBytes||!f['@microsoft.graph.downloadUrl'])throw Error('File unavailable or unsupported');return fetchUnsigned(f['@microsoft.graph.downloadUrl'],config.maxCloudFileBytes,options);
}
export async function download(provider,id,options={}){return withConnection(provider,async c=>downloadFrom(c,id,c.provider==='microsoft'&&c.mode==='selected'?await verifyPrivateRoot(c):null,options),options);}
async function privateEntries(c,prefix='',options={}){const seen=await seenBefore(c,options);if(seen)return seen.list(prefix).sort((a,b)=>a.path.localeCompare(b.path));
 // The mark is from before the look, so what arrives meanwhile counts as new the next time.
 const mark=options.recent&&!prefix&&c.provider==='google'?await driveMark(c).catch(()=>null):null;const root=await verifyPrivateRoot(c);const prefixBytes=encoder.encode(prefix);const encodedPrefix=base64url(prefixBytes.subarray(0,prefixBytes.length-prefixBytes.length%3));const filter=encodedPrefix?` and name contains 'wk1-${escGoogle(encodedPrefix)}'`:' and name contains \'wk1-\'';const tagged=['n/','p/'].some(x=>x.startsWith(prefix)||prefix.startsWith(x)),own=filter.replace(' and ','');let files=c.provider==='google'?await googleList(c,`trashed = false and ${tagged?`(${own} or appProperties has { key='${FILE_TAG}' and value='1' })`:own}`,listFields):await graphList(c,mkurl(`${GRAPH}/me/drive/items/${idPart(root)}/children`,{'$select':'id,name,size,file,folder,shared','$top':200}));let out=new Map();for(let f of files){let p=c.provider==='google'?identityOf(f):parsePhysicalName(f.name);if(!p||!p.path.startsWith(prefix))continue;/* a notebook or PDF someone chose to share in Drive stays theirs and keeps syncing */if(f.shared&&f.appProperties?.[FILE_TAG]!=='1'||(c.provider==='google'&&!f.ownedByMe))throw Error('A private workspace file has been shared or is not owned by you. Sync stopped.');let old=out.get(p.path);if(old&&old.hash!==p.hash)throw Error(`Conflicting immutable cloud files: ${p.path}`);const candidate={...p,id:f.id,size:Number(f.size||0),...(c.provider==='google'?{name:f.name,parent:f.parents?.[0]||null,tagged:f.appProperties?.[FILE_TAG]==='1'}:{})};
 if(!old)out.set(p.path,candidate);
 else if(c.provider==='google'&&/^p\/pdf-[a-f0-9]{40}\/[a-f0-9]{64}\.pdf$/.test(p.path)){
  if(old.size!==candidate.size)throw Error('Conflicting duplicate private PDF sizes; check your private Drive files');
  const ids=[...new Set([old.id,...(old.alternateIds||[]),candidate.id])].sort();
  if(ids.length>16)throw Error('Too many duplicate private PDF files; resolve them in Drive before syncing');
  out.set(p.path,{...old,id:ids[0],alternateIds:ids.slice(1)});
 }}const all=[...out.values()].sort((a,b)=>a.path.localeCompare(b.path));if(mark){const ids=new Set(all.flatMap(e=>[e.id,...(e.alternateIds||[])])),late=awaited.get(c.accountId)?.some(id=>!ids.has(id));awaited.delete(c.accountId);if(!late)mirrors.set(c.accountId,new DriveMirror({mark,root,entries:all}));}return all;}
export async function listPrivate(provider,prefix='',options={}){if(typeof prefix!=='string')throw Error('Invalid cloud path prefix');return withConnection(provider,c=>privateEntries(c,prefix,options),options);}
async function googleResumable(c,root,name,bytes,appProperties){
 const init=await rawApi(c,mkurl(`${UPLOAD}/files`,{uploadType:'resumable',fields:'id,name,size,shared,ownedByMe'}),{method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Type':'application/octet-stream','X-Upload-Content-Length':String(bytes.length)},body:JSON.stringify({name,parents:[root],mimeType:'application/octet-stream',...(appProperties?{appProperties}:{})})});
 const session=init.headers.get('location');if(!session)throw Error('Drive did not return an upload session');trustedUrl(session,'google');
 // Firefox treats Drive's intermediate 308 Resume Incomplete as a
 // redirect and rejects the fetch. Send the whole file to the validated
 // session in the browser. Keep native bridge transfers bounded.
 const partSize=externalGoogle(c)?bytes.length:256*1024*12;
 let start=0,stalled=0;
 while(start<bytes.length){let end=Math.min(start+partSize,bytes.length);let r=await rawApi(c,session,{method:'PUT',headers:{'Content-Type':'application/octet-stream','Content-Range':`bytes ${start}-${end-1}/${bytes.length}`},body:bytes.subarray(start,end)},true);
  if(r.status===200||r.status===201)return r.json();if(r.status!==308)throw await errorResponse(r);
  const range=r.headers.get('range');const match=range&&/^bytes=0-(\d+)$/.exec(range);let next=match?Number(match[1])+1:0;
  if(next<start||next>end||next>=bytes.length)throw Error('Invalid resumable Drive offset');if(next===start&&++stalled>2)throw Error('Drive upload stalled; local copy retained');if(next>start)stalled=0;start=next;
 }throw Error('Drive upload incomplete');
}
async function googleUpload(c,root,name,bytes,appProperties){if(bytes.byteLength>5*1024*1024)return googleResumable(c,root,name,bytes,appProperties);let boundary=`workspace_${random64()}`;const first=encoder.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({name,parents:[root],mimeType:'application/octet-stream',...(appProperties?{appProperties}:{})})}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`);const end=encoder.encode(`\r\n--${boundary}--`);let body=new Blob([first,bytes,end]);const r=await rawApi(c,mkurl(`${UPLOAD}/files`,{uploadType:'multipart',fields:'id,name,size,shared,ownedByMe'}),{method:'POST',headers:{'Content-Type':`multipart/related; boundary=${boundary}`},body});return r.json();}
async function microsoftUpload(c,root,name,bytes){if(!bytes.length)throw Error('Cannot sync empty payload');const s=await jsonApi(c,`${GRAPH}/me/drive/items/${idPart(root)}:/${idPart(name)}:/createUploadSession`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({item:{'@microsoft.graph.conflictBehavior':'fail',name}})});let url=new URL(s.uploadUrl);if(url.protocol!=='https:'||url.username||url.password||url.port)throw Error('Invalid OneDrive upload session');const partSize=320*1024*10;for(let start=0;start<bytes.length;start+=partSize){assertExternalContext(c);const signal=sessionOf.get(c);goingOn(signal);let end=Math.min(start+partSize,bytes.length);let r=await getFetch()(url.href,{method:'PUT',signal,headers:{'Content-Type':'application/octet-stream','Content-Range':`bytes ${start}-${end-1}/${bytes.length}`},body:bytes.subarray(start,end),credentials:'omit',redirect:'error'});assertExternalContext(c);if(!r.ok)throw await errorResponse(r);if(r.status===200||r.status===201)return r.json();if(r.status!==202)throw Error('Unexpected upload response');}throw Error('OneDrive upload did not complete');}
async function readVerifiedEntry(c,entry,options={}){
 abortIfNeeded(options.signal);
 const alternates=entry.alternateIds??[];
 if(!Array.isArray(alternates)||alternates.length>15||alternates.some(id=>typeof id!=='string'||!id||id.length>512))throw Error('Invalid private PDF duplicate listing');
 const ids=[...new Set([entry.id,...alternates])].sort();let mismatch=false;
 for(const id of ids){
  let bytes;try{bytes=await downloadFrom(c,id,c.folderId,options);abortIfNeeded(options.signal);}catch(error){if(error?.status===404&&ids.length>1){mismatch=true;continue;}throw error;}
  if(await sha256(bytes)===entry.hash)return {bytes,id};
  mismatch=true;
 }
 if(mismatch)throw Error('Stored cloud file failed integrity check');
 throw Error('Private file unavailable');
}
export async function uploadPrivate(provider,path,bytes,options={}){validatedPath(path);bytes=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);if(!bytes.byteLength||bytes.byteLength>config.maxCloudFileBytes)throw Error('Cloud file exceeds size limit or is empty');const hash=await sha256(bytes);let name=physicalName(path,hash);return withConnection(provider,async c=>{let existing=options.knownAbsent?null:(await privateEntries(c,path)).find(f=>f.path===path);if(existing){if(existing.hash!==hash)throw Error(`Immutable cloud path already contains different bytes: ${path}`);const verified=await readVerifiedEntry(c,existing);return {...existing,id:verified.id};}const seen=options.knownAbsent?await seenBefore(c,options):null;let root=seen?seen.root:options.knownAbsent?await verifyPrivateRoot(c):c.folderId;
    const place=c.provider==='google'?options.place:null,parent=c.provider==='google'?await folderOf(c,place):root;if(place)name=place.name;
    try{const uploaded=c.provider==='google'?await googleUpload(c,parent,name,bytes,place?tagsFor(path,hash):undefined):await microsoftUpload(c,root,name,bytes);
      if(uploaded?.id&&uploaded.name===name&&Number(uploaded.size)===bytes.length&&(!uploaded.shared||place)&&(c.provider!=='google'||uploaded.ownedByMe===true)){const entry={path,hash,id:uploaded.id,size:bytes.length,name,parent,tagged:!!place};mirrors.get(c.accountId)?.made(uploaded.id,entry);return entry;}
    }catch(e){if(e.status===404)trees.delete(c.accountId);/* a folder was removed: look again next time */if(e.network&&c.provider==='google'){
      // Drive may have received the POST before the reply was lost. Check
      // ownership and the actual bytes before counting that write as done.
      forgetMirror(c);
      const match=(await privateEntries(c,path)).find(f=>f.path===path);
      if(!match||match.hash!==hash)throw e;
      const verified=await readVerifiedEntry(c,match,options);return {...match,id:verified.id};
     }if(e.status!==409&&e.status!==412)throw e;}
    forgetMirror(c);let match=(await privateEntries(c,path)).find(f=>f.path===path);if(!match||match.hash!==hash)throw Error('Cloud upload was not visible or conflicted; keep local changes and retry');return match;},options);}
export async function readPrivate(provider,path,options={}){validatedPath(path);return withConnection(provider,async c=>{let f=options.entry;if(f){if(f.path!==path||typeof f.id!=='string'||!c.folderId||!/^[a-f0-9]{64}$/.test(f.hash))throw Error('Invalid cloud listing entry');}else f=(await privateEntries(c,path)).find(x=>x.path===path);if(!f)return null;return (await readVerifiedEntry(c,f,options)).bytes;},options);}
// Destructive storage operation restricted to generated, session-owned meeting
// audio records. No arbitrary file IDs, prefixes, notes, originals or metadata.
/** The person takes back their agreement: only its own small records go, nothing else. */
export async function deleteAgreement(provider){
 if(assertProvider(provider)!=='google')throw Error('Not available');
 return withConnection(provider,async c=>{for(let i=0;i<20;i++){const found=(await privateEntries(c,'accepted/')).filter(f=>/^accepted\/(terms|privacy)-[\w.-]+\.json$/.test(f.path));if(!found.length)return {ok:true};
  for(const f of found){const r=await rawApi(c,`${GOOGLE}/files/${idPart(f.id)}`,{method:'DELETE'},true);if(r.status!==204&&r.status!==404)throw await errorResponse(r);}}throw Error('Try again.');});
}
// The small records a notebook file replaces. Only after Drive itself confirms the new file's
// checksum: earlier notebook files go for good, the older small files go to Drive's Trash.
export async function removePrivate(provider,{keep,replaced=[],small=[]},options={}){
 if(assertProvider(provider)!=='google')throw Error('Not available');
 if(!/^n\/[-\w]{1,80}\/[a-f0-9]{32}\.bin$/.test(keep?.path||'')||!keep.id||replaced.some(f=>!/^n\/[-\w]{1,80}\/[a-f0-9]{32}\.bin$/.test(f.path)||f.id===keep.id)||small.some(f=>!/^(?:m|i|f\/v1)\/[-\w]{1,80}\/[-\w./]+$/.test(f.path)))throw Error('Refused to remove a file that is not a notebook record');
 return withConnection(provider,async c=>{
  if(!await seenBefore(c,options))await verifyPrivateRoot(c);const f=await jsonApi(c,mkurl(`${GOOGLE}/files/${idPart(keep.id)}`,{fields:'id,name,size,trashed,parents,ownedByMe,shared,appProperties,sha256Checksum'})),is=identityOf(f);
  if(is?.path!==keep.path||is.hash!==keep.hash||f.trashed||!f.ownedByMe||f.shared&&f.appProperties?.[FILE_TAG]!=='1'||(f.sha256Checksum?f.sha256Checksum!==keep.hash:await sha256((await readVerifiedEntry(c,keep)).bytes)!==keep.hash))throw Error('The new notebook file could not be confirmed. Nothing was removed.');
  const jobs=[...replaced.map(x=>[x,{method:'DELETE'}]),...small.map(x=>[x,{method:'PATCH',headers:{'Content-Type':'application/json'},body:'{"trashed":true}'}])];let next=0,failed=null;
  await Promise.all(Array.from({length:Math.min(4,jobs.length)},async()=>{while(next<jobs.length&&!failed){const [x,init]=jobs[next++],r=await rawApi(c,`${GOOGLE}/files/${idPart(x.id)}?fields=id`,init,true);if(!r.ok&&r.status!==404)failed=await errorResponse(r);else mirrors.get(c.accountId)?.gone(x.id);}}));
  if(failed)throw failed;return {removed:jobs.length};
 },options);
}
export async function deletePrivateAudioSession(provider,{scope,id}={},options={}){
 if(!/^[a-f0-9]{64}$/.test(scope||'')||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id||'')||!options.accountId)throw Error('Invalid scoped audio deletion request');
 provider=assertProvider(provider);const expectedEpoch=epoch(provider),prefix='r/'+scope+'/'+id+'/',tombstonePath=prefix+'deleted.json';
 const tombstoneBytes=encoder.encode(JSON.stringify({schema:1,scope,id,deleted:true})),digest=await sha256(tombstoneBytes);
 const pathPattern=new RegExp('^'+prefix+'[0-9]{4}\\.bin$');
 return withConnection(provider,async c=>{
  const current=async()=>{if(epoch(provider)!==expectedEpoch||c.accountId!==options.accountId)throw Error('Cloud account changed; audio deletion stopped');assertExternalContext(c);};
  await current();const root=await verifyPrivateRoot(c);
  // Recordings lie in Annotations, or straight in the app's folder from an earlier version. Nowhere else is touched.
  const places=c.provider==='google'?[root,(await driveTree(c,true)).byKey.get(ANNOTATIONS)?.id].filter(Boolean):[root];
  const tomb=(await privateEntries(c,tombstonePath)).find(f=>f.path===tombstonePath);
  if(!tomb||tomb.hash!==digest||(await sha256((await readVerifiedEntry(c,tomb)).bytes))!==digest)throw Error('Audio deletion marker is missing or invalid');
  const inventory=async()=>{
   await current();
   // List every matching physical object, including same-hash duplicates, rather than collapsing them.
   const rows=c.provider==='google'?(await Promise.all(places.map(p=>googleList(c,`trashed = false and '${escGoogle(p)}' in parents and name contains 'wk1-'`,'id,name,size,shared,ownedByMe,mimeType')))).flat():
      await graphList(c,mkurl(`${GRAPH}/me/drive/items/${idPart(root)}/children`,{'$select':'id,name,size,file,folder,shared','$top':200}));
   return rows.filter(f=>pathPattern.test(parsePhysicalName(f.name)?.path||''));
  };
  for(let attempt=0;attempt<3;attempt++){
   const files=await inventory();if(!files.length)return {confirmed:true};
   for(const original of files){
    await current();const f=c.provider==='google'?await jsonApi(c,mkurl(`${GOOGLE}/files/${idPart(original.id)}`,{fields:'id,name,size,mimeType,trashed,parents,ownedByMe,shared'})):
      await jsonApi(c,mkurl(`${GRAPH}/me/drive/items/${idPart(original.id)}`,{'$select':'id,name,size,file,folder,parentReference,shared'}));
    if(f.id!==original.id||f.name!==original.name||!pathPattern.test(parsePhysicalName(f.name)?.path||'')||f.shared||
       (c.provider==='google'?(!f.ownedByMe||f.trashed||!f.parents?.some(p=>places.includes(p))||f.mimeType!=='application/octet-stream'):
       (!f.file||f.folder||f.parentReference?.id!==root)))throw Error('Refused to delete a file outside the exact private recording scope');
    await current();
    // Google DELETE is permanent. MS /permanentDelete is required rather than recycling.
    // Never widen granted permissions or silently substitute a weaker deletion.
    const url=c.provider==='google'?`${GOOGLE}/files/${idPart(f.id)}`:`${GRAPH}/me/drive/items/${idPart(f.id)}/permanentDelete`;
    const response=await rawApi(c,url,{method:c.provider==='google'?'DELETE':'POST'},true);
    if(response.status!==204&&response.status!==404)throw await errorResponse(response);
   }
  }
  if((await inventory()).length)throw Error('Audio files still visible in private storage; retry deletion');
  return {confirmed:true};
 },options);
}

// Test seam only. It does not permit overriding runtime fetch or credential storage.
export function configureCloudForTests(overrides){config=Object.freeze({...cloudConfig,...overrides});connectionCache.clear();inflight.clear();trees.clear();mirrors.clear();awaited.clear();generation.clear();disconnecting.clear();sessions.clear();}

// The way in to the web app. Nothing of the app is loaded, and no notebook store
// is opened, until Google has signed someone in with access to this app's own
// Drive files. That sign-in is kept in this browser until they sign out, so a
// reload or a later visit opens the app at once. The pass Google gives with it
// lasts at most an hour. Our server renews it (functions/api/pass.js), and where
// it can't, the app still opens from the copies saved here and one tap carries
// on syncing.
//
// This is a door in the browser. The notes themselves are guarded by Google
// Drive and by the browser's own storage.
import * as provider from './cloud.js';
import {createStandaloneGoogleDrive,checkGrant} from './web-google-drive.js';
import {webCloudConfig,TERMS,PRIVACY} from './web-cloud-config.js';
import {placeLeft,FULL_WEB} from './places.js';
import {createPeople,want} from './people.js';

// Who is signed in: {email,name,id,folder,token,until,renews}. Signing out removes all of it.
const HINT='som-web-account';
const $=id=>document.getElementById(id);
const el=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const remembered=()=>{try{const v=JSON.parse(localStorage.getItem(HINT)||'null');return typeof v?.email==='string'&&typeof v?.name==='string'?v:null;}catch{return null;}};
const save=v=>{try{localStorage.setItem(HINT,JSON.stringify(v));}catch{/* then the next visit asks */}};
/** Forgets the sign-in, unless another tab has signed in someone else since. */
const forget=id=>{const v=remembered();if(id&&v?.id&&v.id!==id)return false;try{localStorage.removeItem(HINT);/* and their photo, account-photo.js */localStorage.removeItem('som-account-photo');}catch{}return true;};
const LEAVING=location.hash==='#withdraw';
const nativeOpen=IDBFactory.prototype.open,nativeDelete=IDBFactory.prototype.deleteDatabase;

// Every account gets its own set of databases in this browser, so one person's
// saved copies can never appear for the next person who signs in here.
const keyOf=async accountId=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('google:'+accountId))).slice(0,12)].map(x=>x.toString(16).padStart(2,'0')).join('');
async function separateStores(accountId){
 const key=await keyOf(accountId),named=n=>String(n)+'~'+key;
 IDBFactory.prototype.open=function(name,...rest){return nativeOpen.call(this,named(name),...rest);};
 IDBFactory.prototype.deleteDatabase=function(name){return nativeDelete.call(this,named(name));};
 return key;
}

// stored: the account this page is open for is the one this browser remembers.
let identity=null,fresh=false,stored=false,folderGone=false,entering=false,started=false;
// ---- Renewing the pass. Our server can, with a key that only it can open and that
// this browser keeps for it in a cookie. One tab asks; the others find the answer.
const PASS='/api/pass',LEFT='som-web-leftover',HEAD={'x-requested-with':'XmlHttpRequest','content-type':'application/json'};
let serverOn=false,gotKey=null,renewing=null,rest=0;
const server=body=>fetch(PASS,{method:'POST',credentials:'same-origin',cache:'no-store',headers:HEAD,body:JSON.stringify(body),signal:AbortSignal.timeout(20000)}),inTurn=fn=>navigator.locks?navigator.locks.request('som-web-pass',fn):fn();
const askServer=()=>fetch(PASS,{cache:'no-store',signal:AbortSignal.timeout(4000)}).then(r=>r.ok?r.json():{}).then(v=>{serverOn=v?.on===true;},()=>{});
async function trade(response,state){
 if(response?.error||response?.state!==state||typeof response?.code!=='string')throw Error('Google sign-in didn’t work. Try again.');
 return inTurn(async()=>{const r=await server({code:response.code}).catch(()=>null);if(!r?.ok){serverOn=false;throw Error('Google sign-in didn’t work. Try again.');}const v=await r.json();gotKey=v.renews===true;return {...v,state};});
}
const renewed=()=>renewing??=(async()=>{
 const v=remembered();if(LEAVING||!v?.id||!v.renews)return null;
 return inTurn(async()=>{
  const now=remembered();if(now?.id!==v.id)return null;if(now.token&&now.until>Date.now()+60000)return now;if(!now.renews||Date.now()<rest||!navigator.onLine)return null;
  try{
   const r=await server({account:v.id});if([401,409].includes(r.status)){save({...remembered(),renews:false});return null;}if(!r.ok)throw 0;
   const g=checkGrant({...await r.json(),state:'-'},'-'),at=remembered();if(at?.id!==v.id)return null;const next={...at,token:g.accessToken,until:g.expiresAt};save(next);return next;
  }catch{rest=Date.now()+30000;return null;}
 });
})().catch(()=>null).finally(()=>{renewing=null;});
const passNow=async()=>{if(!drive.pass()){const v=await renewed();if(v)drive.take(v);}return drive.pass();};
/** Signing out takes the key away too; offline, that waits for the next visit. */
async function dropKey(){
 try{localStorage.setItem(LEFT,'1');}catch{}
 const gone=inTurn(async()=>{const r=await fetch(PASS,{method:'DELETE',credentials:'same-origin',headers:HEAD,keepalive:true,signal:AbortSignal.timeout(4000)});if(r.ok)try{localStorage.removeItem(LEFT);}catch{}}).catch(()=>{});
 await Promise.race([gone,new Promise(r=>setTimeout(r,5000))]);
}
const leftOver=()=>{try{return localStorage.getItem(LEFT)==='1';}catch{return false;}};
function keep({id,name,folder,token,until}){
 const v=remembered();if(LEAVING||stored&&v?.id!==id)return;
 save({email:identity?.email||(v?.id===id?v.email:''),name,id,folder:folderGone?null:folder,token,until,renews:gotKey??(v?.id===id&&v.renews===true)});gotKey=null;stored=remembered()?.id===id;
}
const drive=createStandaloneGoogleDrive({provider,config:webCloudConfig.google,
 hint:()=>fresh?null:remembered()?.email||null,onIdentity:u=>{identity=u;},onKeep:keep,renew:renewed,codes:()=>serverOn&&!LEAVING,trade,
 onLost:token=>{const v=remembered();if(v?.token===token)save({...v,token:null,until:0});}});
const door=$('door'),message=$('doorMessage'),go=$('doorGo'),other=$('doorOther');
const say=(text,bad=false)=>{message.textContent=text;message.classList.toggle('bad',bad);};
/** Until this is called the page only waits, so that someone who is signed in never sees a sign-in screen. */
const showDoor=()=>door.classList.add('ask');
async function signOut(id){await drive.adapter.disconnect('google');if(forget(id))await dropKey();location.reload();return new Promise(()=>{});}

async function signIn(){
 try{return await drive.connect({});}
 catch(e){if(!String(e?.message).startsWith('No private workspace is visible.'))throw e;
  // Taking a yes back must stay possible, so only a real sign-up asks for a place.
  if(!LEAVING&&!await placeLeft()){await drive.adapter.disconnect('google').catch(()=>{});gotKey=null;await dropKey();throw Error(FULL_WEB);}
  return drive.connect({allowCreate:true});}
}
// Two boxes, once per account and version: the terms, and the privacy policy.
// Each yes is kept in the person's own Drive, so their other browsers don't ask
// again. A new version of one text brings back that one box.
const TICK='som-web-agreed',DOCS={terms:TERMS,privacy:PRIVACY},fileOf=doc=>'accepted/'+doc+'-'+DOCS[doc]+'.json';
const yeses=()=>{try{const v=JSON.parse(localStorage.getItem(TICK)||'{}');return v&&typeof v==='object'?v:{};}catch{return {};}},saveYeses=v=>{try{localStorage.setItem(TICK,JSON.stringify(v));}catch{}};
const missing=key=>TERMS?Object.keys(DOCS).filter(doc=>yeses()[key]?.[doc]!==DOCS[doc]):[];
/** id: the account, for what it ticked about product news. Someone who said yes to an earlier version may leave the new one for later and goes on as before. */
async function agree(key,id){
 const keep=doc=>{const all=yeses();saveYeses({...all,[key]:{...all[key],[doc]:DOCS[doc]}});};
 let open=missing(key);if(!open.length)return;
 let sure=true;const saved=(await drive.adapter.listPrivate('google','accepted/').catch(()=>{sure=false;return [];})).map(f=>f.path),before=Object.keys(yeses()[key]||{}).length>0||saved.some(f=>/^accepted\/(terms|privacy)-/.test(f));
 open=open.filter(doc=>{if(!saved.includes(fileOf(doc)))return true;keep(doc);return false;});if(!open.length)return;
 const LATER='som-web-terms-later',today=new Date().toDateString();try{if(before&&localStorage.getItem(LATER)===today)return;}catch{}
 showDoor();say('');go.hidden=true;other.hidden=other.disabled=false;other.onclick=()=>signOut();const box=$('doorTerms'),newsBox=$('doorNews'),news=newsBox.querySelector('input'),later=$('doorLater'),ticks=[...box.querySelectorAll('input')].filter(t=>{const need=open.includes(t.name);t.checked=false;t.closest('label').hidden=!need;return need;});
 box.hidden=false;news.checked=false;newsBox.hidden=!open.includes('privacy');later.hidden=!before;ticks[0].focus();
 const said=await new Promise(done=>{const ok=()=>done(true);later.onclick=()=>done(false);for(const t of ticks)t.onchange=()=>{if(ticks.every(x=>x.checked))ok();};/* or ticked in another tab */addEventListener('storage',()=>{if(!missing(key).length)ok();});});box.hidden=newsBox.hidden=other.hidden=later.hidden=true;if(!said){try{localStorage.setItem(LATER,today);}catch{}return;}if(open.includes('privacy')&&news.checked)await want(id,true);const accepted=new Date().toISOString();
 // Kept in Drive while the notebooks open already. Where the list above worked, neither is there yet.
 const yes=missing(key);for(const doc of yes)keep(doc);
 void (async()=>{for(const doc of yes)await drive.adapter.uploadPrivate('google',fileOf(doc),new TextEncoder().encode(JSON.stringify({document:doc,version:DOCS[doc],accepted})),{knownAbsent:sure}).catch(()=>{});})();
}
// Taking the yes back, from the link in the privacy policy: the same sign-in,
// then every record of it goes, here and in Drive. Notes stay where they are.
async function takeBack(key){
 if(!await passNow())throw Error('Sign in again first.');
 await provider.deleteAgreement('google');const all=yeses();delete all[key];saveYeses(all);
}
async function withdraw(id){
 say('Removing your consent…');const key=await separateStores(id);await createPeople({withPass:provider.withPass}).leave(id);await takeBack(key);await drive.adapter.disconnect('google');if(forget(id))await dropKey();
 go.hidden=other.hidden=true;say('Done. Your consent is withdrawn and you’re signed out. Your files stay in your own Drive.');
}
// A PDF from a pasted link. Our server fetches it, and first asks Google whether
// this sign-in is real. Nothing is kept there.
async function fetchLink(url,signal){
 const pass=await passNow();if(!pass)throw Error('Sign in again, then press Import.');
 let r;try{r=await fetch('/api/link',{method:'POST',credentials:'omit',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify({url,pass}),signal});}catch(e){if(signal?.aborted)throw e;throw Error(navigator.onLine?'That didn’t work. Try again.':'You’re offline.');}
 if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'That didn’t work. Try again.');return r;
}
/** The app itself, for the account whose stores are open. */
async function start(key,id,arrived=false){
 started=true;say('Opening your notebooks…');
 // Signing out inside the app ends here: back to the sign-in screen, with nothing open.
 const gone=async work=>{try{return await work;}catch(e){/* that folder is gone from Drive: the next visit looks for it afresh */if(/workspace is no longer visible|workspace folder changed/i.test(e?.message)){folderGone=true;const v=remembered();if(v?.id===id)save({...v,folder:null});}throw e;}};
 const downloads=new URL('../download',document.baseURI).href,W=await import('./web-record.js');W.watch();
 globalThis.somWeb=Object.freeze({account:key,agreed:()=>!missing(key).length,forgetYes:()=>{const all=yeses();delete all[key];saveYeses(all);},/* through the sign-in, not just back in the tab */arrived,CLOSED:W.CLOSED,part:W.part,partDone:W.partDone,rescue:W.rescue,plain:W.plain,meter:W.meter,ready:W.ready,attach:W.attach,sentSoFar:W.sentSoFar,holdRecording:W.holdRecording,recordingElsewhere:W.recordingElsewhere,whatNext:x=>W.whatNext(downloads,x),noInkText:W.noInkText,link:fetchLink,
  drive:Object.freeze({...drive,adapter:Object.freeze({...drive.adapter,connect:(...a)=>gone(drive.adapter.connect(...a)),listPrivate:(...a)=>gone(drive.adapter.listPrivate(...a)),disconnect:()=>signOut(id),deleteAgreement:()=>takeBack(key)})})});
 $('appBody').hidden=false;
 await import('./app.js');globalThis.somWebReady();
 door.remove();document.body.classList.remove('at-door');watchSignIn(id);
}
function failed(e){
 entering=false;showDoor();say(String(e?.message||'That did not work. Try again.'),true);go.disabled=other.disabled=go.hidden=false;$('appBody').hidden=true;
 if(started){$('doorGoText').textContent='Try again';go.onclick=()=>location.reload();other.hidden=false;other.onclick=()=>signOut();}
 go.focus();
}
async function enter(){
 entering=true;go.disabled=other.disabled=true;say('Waiting for Google…');
 try{
  const c=await signIn();if(LEAVING)return await withdraw(c.accountId);say('Opening your notebooks…');
  const key=await separateStores(c.accountId);await agree(key,c.accountId);await start(key,c.accountId,true);
 }catch(e){failed(e);}
}
/** Someone is signed in here already: no screen and no tap. */
async function comeBack(v){
 entering=started=true;say('Opening your notebooks…');
 try{
  const key=await separateStores(v.id);drive.resume(v);stored=true;void drive.verify();void drive.prepare().catch(()=>{});
  if(drive.pass())await agree(key,v.id);await start(key,v.id);
 }catch(e){failed(e);}
}
/** The remembered sign-in, if the app can open with it now. A new version of the terms needs Drive first. */
async function signedIn(){
 let v=remembered();if(LEAVING||!v||!drive.known(v))return null;
 const key=await keyOf(v.id);if(missing(key).length&&v.renews&&!(v.until>Date.now()))v=await renewed()||v;return !missing(key).length||v.token&&v.until>Date.now()||!navigator.onLine&&Object.keys(DOCS).every(doc=>yeses()[key]?.[doc])?v:null;
}

// After an hour Google's pass runs out. Writing goes on and is saved in this
// browser; a bar asks for one tap to carry on syncing. Tabs share the sign-in:
// one tap, or signing out, counts for all of them.
function watchSignIn(id){
 const PAUSED='Syncing is paused. Your work is saved here.',bar=el('div',undefined,{class:'again',role:'status',hidden:''}),b=el('button','Sign in again',{type:'button',class:'primary'});
 bar.append(el('span',PAUSED),b);document.body.append(bar);let closing=false;
 const carryOn=()=>{bar.firstChild.textContent=PAUSED;window.dispatchEvent(new Event('online'));};
 // Signed out in another tab. A recording is finished first, and typed text is saved.
 const close=()=>{if(globalThis.notebooksBusy?.()){setTimeout(close,1000);return;}document.activeElement?.blur?.();setTimeout(()=>void drive.adapter.disconnect('google').finally(()=>location.reload()),600);};
 const look=()=>{
  if(closing)return;if(stored&&remembered()?.id!==id){closing=true;close();return;}
  if(drive.needsAuthorization()&&drive.take(remembered()))carryOn();
  if(drive.needsAuthorization()&&navigator.onLine&&remembered()?.renews&&Date.now()>=rest)void renewed().then(v=>{if(v&&drive.take(v))carryOn();show();});else show();
 };
 const show=()=>{const need=drive.needsAuthorization()&&navigator.onLine;if(need&&bar.hidden){void drive.prepare().catch(()=>{});void askServer();}bar.hidden=!need;};
 look();setInterval(look,5000);for(const [on,name] of [[document,'visibilitychange'],[window,'storage'],[window,'pageshow'],[window,'online'],[window,'offline']])on.addEventListener(name,look);
 b.onclick=async()=>{b.disabled=true;try{await drive.prepare();await signIn();carryOn();}catch(e){const m=String(e?.message||'That did not work. Try again.');bar.firstChild.textContent=/^Different Google account/.test(m)?'That’s another Google account. Log out first to switch.':m;}b.disabled=false;look();};
}

const known=remembered(),able=globalThis.isSecureContext&&globalThis.indexedDB&&crypto?.subtle,here=drive.available&&able?await signedIn():null;
if(here)void comeBack(here);
else{
 showDoor();
 if(!drive.available){say('The web app is coming soon. You can use Notebooks now on your own devices.');go.hidden=other.hidden=true;$('doorApps').className='primary button';}
 else if(!able){say('This browser is too old for Notebooks.',true);go.hidden=other.hidden=true;}
 else{
  if(LEAVING)$('doorTitle').textContent='Withdraw your consent';$('doorGoText').textContent=known?'Continue as '+known.name:'Continue with Google';other.hidden=!known;
  go.disabled=other.disabled=true;say(navigator.onLine?'':'You’re offline.');
  const ready=()=>Promise.all([drive.prepare(),askServer(),leftOver()&&!known?dropKey():null]).then(()=>{if(entering)return;go.disabled=other.disabled=false;say('');},e=>say(navigator.onLine?e.message:'You’re offline.',true));
  void ready();window.addEventListener('online',()=>{if(!entering)void ready();});
  // Signed in from another tab meanwhile.
  window.addEventListener('storage',async()=>{const v=await signedIn();if(!entering&&v&&!missing(await keyOf(v.id)).length)location.reload();});
  go.onclick=()=>{fresh=false;return enter();};other.onclick=()=>{fresh=true;return enter();};
 }
}

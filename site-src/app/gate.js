// The way in to the web app. Nothing of the app is loaded, and no notebook store
// is opened, until Google has signed someone in with access to this app's own
// Drive files. The pass Google gives lasts at most an hour and is kept in this
// page's memory only, so a reload asks again.
//
// This is a door in the browser. The notes themselves are guarded by Google
// Drive and by the browser's own storage.
import * as provider from './cloud.js';
import {createStandaloneGoogleDrive} from './web-google-drive.js';
import {webCloudConfig,TERMS} from './web-cloud-config.js';

const HINT='som-web-account';
const $=id=>document.getElementById(id);
const el=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const remembered=()=>{try{const v=JSON.parse(localStorage.getItem(HINT)||'null');return typeof v?.email==='string'&&typeof v?.name==='string'?v:null;}catch{return null;}};
const forget=()=>{try{localStorage.removeItem(HINT);}catch{}};
const nativeOpen=IDBFactory.prototype.open,nativeDelete=IDBFactory.prototype.deleteDatabase;

// Every account gets its own set of databases in this browser, so one person's
// saved copies can never appear for the next person who signs in here.
async function separateStores(accountId){
 const d=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('google:'+accountId))),key=[...d.slice(0,12)].map(x=>x.toString(16).padStart(2,'0')).join(''),named=n=>String(n)+'~'+key;
 IDBFactory.prototype.open=function(name,...rest){return nativeOpen.call(this,named(name),...rest);};
 IDBFactory.prototype.deleteDatabase=function(name){return nativeDelete.call(this,named(name));};
 return key;
}

let identity=null;
const drive=createStandaloneGoogleDrive({provider,config:webCloudConfig.google,
 hint:()=>remembered()?.email||null,onIdentity:u=>{identity=u;}});
const door=$('door'),message=$('doorMessage'),go=$('doorGo'),other=$('doorOther');
const say=(text,bad=false)=>{message.textContent=text;message.classList.toggle('bad',bad);};

async function signIn(){
 try{return await drive.connect({});}
 catch(e){if(!String(e?.message).startsWith('No private workspace is visible.'))throw e;return drive.connect({allowCreate:true});}
}
// One tick, once per account: the terms and the privacy policy. The yes is kept
// in the person's own Drive, so their other browsers don't ask again.
const TICK='som-web-terms';
async function agree(key){
 if(!TERMS)return;const path='accepted/terms-'+TERMS+'.json',have=()=>{try{const v=JSON.parse(localStorage.getItem(TICK)||'{}');return v&&typeof v==='object'?v:{};}catch{return {};}},keep=()=>{try{localStorage.setItem(TICK,JSON.stringify({...have(),[key]:TERMS}));}catch{}};
 if(have()[key]===TERMS)return;
 if((await drive.adapter.listPrivate('google',path).catch(()=>[])).some(f=>f.path===path)){keep();return;}
 say('');go.hidden=true;other.hidden=true;const box=$('doorTerms');box.hidden=false;const tick=box.querySelector('input');tick.checked=false;tick.focus();
 await new Promise(ok=>{tick.onchange=()=>{if(tick.checked)ok();};});box.hidden=true;keep();
 await drive.adapter.uploadPrivate('google',path,new TextEncoder().encode(JSON.stringify({terms:TERMS,privacy:TERMS,accepted:new Date().toISOString()}))).catch(()=>{});
}
// A PDF from a pasted link. Our server fetches it, and first asks Google whether
// this sign-in is real. Nothing is kept there.
async function fetchLink(url,signal){
 const pass=drive.pass();if(!pass)throw Error('Sign in again, then press Import.');
 let r;try{r=await fetch('/api/link',{method:'POST',credentials:'omit',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify({url,pass}),signal});}catch(e){if(signal?.aborted)throw e;throw Error(navigator.onLine?'That didn’t work. Try again.':'You’re offline.');}
 if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'That didn’t work. Try again.');return r;
}
async function enter(){
 go.disabled=other.disabled=true;say('Waiting for Google…');
 try{
  const c=await signIn();say('Opening your notebooks…');
  if(identity?.email)try{localStorage.setItem(HINT,JSON.stringify({email:identity.email,name:c.displayName}));}catch{}
  const key=await separateStores(c.accountId);await agree(key);say('Opening your notebooks…');
  // Signing out inside the app ends here: back to this screen, with nothing open.
  const leave=async p=>{await drive.adapter.disconnect(p);forget();location.reload();return new Promise(()=>{});};
  const downloads=new URL('../download',document.baseURI).href,W=await import('./web-record.js');W.watch();
  globalThis.somWeb=Object.freeze({account:key,CLOSED:W.CLOSED,part:W.part,partDone:W.partDone,rescue:W.rescue,plain:W.plain,meter:W.meter,attach:W.attach,sentSoFar:W.sentSoFar,holdRecording:W.holdRecording,recordingElsewhere:W.recordingElsewhere,whatNext:x=>W.whatNext(downloads,x),noInkText:W.noInkText,link:fetchLink,
   drive:Object.freeze({...drive,adapter:Object.freeze({...drive.adapter,disconnect:leave})})});
  $('appBody').hidden=false;
  await import('./app.js');globalThis.somWebReady();
  door.remove();document.body.classList.remove('at-door');watchSignIn();
 }catch(e){say(String(e?.message||'That did not work. Try again.'),true);go.disabled=other.disabled=go.hidden=false;$('appBody').hidden=true;go.focus();}
}

// After an hour Google's pass runs out. Writing goes on and is saved in this
// browser; a bar asks for one tap to carry on syncing.
function watchSignIn(){
 const bar=el('div',undefined,{class:'again',role:'status',hidden:''}),b=el('button','Sign in again',{type:'button',class:'primary'});
 bar.append(el('span','Syncing is paused. Your work is saved here.'),b);document.body.append(bar);
 const look=()=>{bar.hidden=!drive.needsAuthorization();};setInterval(look,5000);document.addEventListener('visibilitychange',look);
 b.onclick=async()=>{b.disabled=true;try{await signIn();window.dispatchEvent(new Event('online'));}catch(e){bar.firstChild.textContent=String(e?.message||'That did not work. Try again.');}b.disabled=false;look();};
}

const known=remembered();
if(!drive.available){say('The web app is coming soon. You can use Notebooks now on your own devices.');go.hidden=other.hidden=true;$('doorApps').className='primary button';}
else if(!globalThis.isSecureContext||!globalThis.indexedDB||!crypto?.subtle){say('This browser is too old for Notebooks.',true);go.hidden=other.hidden=true;}
else{
 $('doorGoText').textContent=known?'Continue as '+known.name:'Continue with Google';other.hidden=!known;
 go.disabled=other.disabled=true;say(navigator.onLine?'':'You’re offline.');
 const ready=()=>drive.prepare().then(()=>{go.disabled=other.disabled=false;say('');},e=>say(navigator.onLine?e.message:'You’re offline.',true));
 void ready();window.addEventListener('online',()=>{if(!globalThis.somWeb)void ready();});
 go.onclick=enter;other.onclick=()=>{forget();return enter();};
}

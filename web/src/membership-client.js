/* Shared membership client, used by Learn and SoM Notebooks. No store purchase
 * tokens or identity credentials are persisted in this module. */
import {membershipLeasePublicJwk,membershipRequired} from './membership-key.js';
const API='https://api.societyofmind.co',PREFIX='/membership/v1';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const B64=/^[A-Za-z0-9_-]+$/;
const MAX_LEASE=3600000;
function decode(input){
 if(!B64.test(input)||input.length%4===1)throw Error('Bad lease');
 return Uint8Array.from(atob(input.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-input.length%4)%4)),v=>v.charCodeAt(0));
}
export async function verifyMembershipLease(lease,{publicJwk=membershipLeasePublicJwk,identity,now=Date.now(),origin=API}={}){
 try{
  if(!publicJwk||!UUID.test(identity||'')||typeof lease!=='string'||lease.length>4096)return false;
  const [a,b,c,...extra]=lease.split('.');if(extra.length||!a||!b||!c)return false;
  const decoder=new TextDecoder('utf-8',{fatal:true}),header=JSON.parse(decoder.decode(decode(a))),claims=JSON.parse(decoder.decode(decode(b)));
  if(header.alg!=='ES256'||header.typ!=='som-membership+jwt'||header.v!==1||Object.keys(header).length!==3||claims.iss!==origin||claims.aud!=='som-workspace'||claims.sub!==identity.toLowerCase()||claims.premium!==true||!Number.isSafeInteger(claims.iat)||!Number.isSafeInteger(claims.exp)||claims.iat>now||claims.exp<=now||claims.exp-claims.iat>MAX_LEASE||claims.exp<=claims.iat)return false;
  const key=await crypto.subtle.importKey('jwk',publicJwk,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  const signature=decode(c);if(signature.byteLength!==64)return false;
  return await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,signature,new TextEncoder().encode(a+'.'+b));
 }catch{return false;}
}
function bridgeAndroid(win){
 const raw=win?.somMembershipBridge;
 if(!raw?.postMessage)return null;
 let seq=0;const pending=new Map();
 raw.onmessage=e=>{
  try{const data=JSON.parse(e.data),p=pending.get(data.id);if(!p)return;pending.delete(data.id);clearTimeout(p.timer);if(data.error)p.reject(Error(data.error));else p.resolve(data.result);}catch{}
 };
 return {store:'google',...Object.fromEntries(['products','purchase','restore','finish','manage'].map(method=>[method,(params={})=>new Promise((resolve,reject)=>{
  const id='m'+Date.now().toString(36)+(++seq).toString(36),timer=setTimeout(()=>{pending.delete(id);reject(Error('Store request timed out. Check or restore purchases before trying again.'));},method==='purchase'?10*60*1000:90000);
  pending.set(id,{resolve,reject,timer});try{raw.postMessage(JSON.stringify({id,method,...params}));}catch(e){clearTimeout(timer);pending.delete(id);reject(e);}
 })]))};
}
export function nativeMembershipBridge(win=globalThis.window){
 if(win?.somIOSMembershipBridge)return win.somIOSMembershipBridge;
 return bridgeAndroid(win);
}
function key(scope){return 'som-membership-v1:'+scope;}
function read(storage,storageKey){try{return JSON.parse(storage?.getItem(storageKey)||'null')}catch{return null;}}
function save(storage,storageKey,data){try{storage?.setItem(storageKey,JSON.stringify(data))}catch{}}
function normalize(result){
 if(!result||typeof result.enabled!=='boolean')throw Error('Membership status unavailable.');
 if(!result.enabled)return {enabled:false,premium:false,entitlement:'disabled'};
 if(result.signedIn!==true)return {enabled:true,signedIn:false,premium:false,entitlement:'none'};
 if(!UUID.test(result.accountToken||'')||typeof result.premium!=='boolean'||!['monthly','lifetime','pending','verification-required','none'].includes(result.entitlement))throw Error('Invalid membership status.');
 return result;
}
function requestError(response,msg){const e=Error(msg||'Membership service unavailable.');e.status=response.status;return e;}
export function createMembershipClient({app,request,identity=()=>null,scope=()=>null,native=nativeMembershipBridge(),storage=globalThis.localStorage,now=()=>Date.now(),publicJwk=membershipLeasePublicJwk,required=membershipRequired,onChange=()=>{}}){
 if(!['learn','notebooks','notebooks-macos'].includes(app)||typeof request!=='function')throw Error('Invalid membership configuration.');
 let current=null,lastChecked=0,inFlight=null,lastRecovery=0,busy=false,scopeAt=null;
 const featureKey='som-membership-v1-required';
 const featureKnown=()=>required||read(storage,featureKey)===true;
 const currentScope=()=>String(scope()||'guest');
 async function canonical(){try{const v=await identity();return UUID.test(v||'')?String(v).toLowerCase():null;}catch{return null;}}
 async function send(path,value){
  const response=await request(PREFIX+path,value===undefined?{method:'GET',cache:'no-store'}:{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
  if(response instanceof Response||response&&typeof response.json==='function'){
   const data=await response.json().catch(()=>({}));if(!response.ok)throw requestError(response,data?.error);return data;
  }
  return response;
 }
 function clearScope(){const s=currentScope();if(scopeAt!==s){scopeAt=s;current=null;inFlight=null;lastChecked=0;lastRecovery=0;}}
 async function accept(data,s){
  if(s!==currentScope())throw Error('Account changed. Reopen membership.');
  const value=normalize(data);
  if(value.enabled){save(storage,featureKey,true);const who=await canonical();if(who&&value.signedIn&&who!==value.accountToken.toLowerCase())throw Error('Membership account changed.');if(s!==currentScope())throw Error('Account changed.');
   if(who&&value.signedIn){save(storage,key(who),{lease:value.premium?value.lease:null,lastClock:now()});}
  }else if(featureKnown()){throw Error('Membership service is unavailable for this paid client.');}else save(storage,featureKey,false);
  clearScope();current=value;lastChecked=now();onChange(value);return value;
 }
 async function refresh(force=false){
  clearScope();const s=currentScope();
  if(!force&&current&&now()-lastChecked<45000)return current;
  if(inFlight)return inFlight;
  const job=(async()=>{
   try{return await accept(await send('/status'),s);}
   catch(e){
    if(s!==currentScope())throw e;
    const who=await canonical(),cached=who&&read(storage,key(who));
    if(who&&cached?.lease&&cached.lastClock<=now()&&await verifyMembershipLease(cached.lease,{publicJwk,identity:who,now:now()})){
     save(storage,key(who),{...cached,lastClock:now()});current={enabled:true,signedIn:true,premium:true,offline:true,entitlement:'offline-lease',accountToken:who};lastChecked=now();onChange(current);return current;
    }
    // A legacy API (404) has no membership feature. Once enabled has ever
    // been observed, availability failures cannot masquerade as free access.
    current=featureKnown()?{enabled:true,signedIn:!!who,premium:false,offline:true,entitlement:'verification-required'}:{enabled:false,premium:false,entitlement:'disabled'};
    lastChecked=now();onChange(current);return current;
   }
  })();
  inFlight=job;try{return await job;}finally{if(inFlight===job)inFlight=null;}
 }
 async function canWrite(){
  clearScope();
  // During optional rollout (the default in these drafts), do not make
  // previously free editing wait for a network call. Production paid builds
  // must pin membershipRequired=true so first offline starts are read-only.
  if(!featureKnown()&&!current?.enabled){void refresh().catch(()=>{});return true;}
  const state=await refresh();return !state.enabled||state.premium===true;
 }
 async function beginWriteSession(){const openedScope=currentScope();const writable=await canWrite();return {writable,stillCurrent:()=>!featureKnown()&&!required||openedScope===currentScope()};}
 async function products(){
  const state=await refresh(true);if(!state.enabled||!state.signedIn||!state.purchaseAvailable||!native||state.offline)return [];
  const data=await native.products();
  if(!Array.isArray(data?.products)||!['apple','google'].includes(data.store)||app==='notebooks-macos'&&data.store!=='apple')return [];
  const allowed=data.products.filter(p=>['monthly','lifetime'].includes(p.kind)&&typeof p.id==='string'&&typeof p.price==='string'&&p.price.length>0&&p.price.length<80&&typeof p.trial==='boolean');
  const monthly=data.store==='apple'?allowed.find(p=>p.kind==='monthly'&&p.id===(state.trialEligible?'som.plus.monthly.intro':'som.plus.monthly')&&(!p.trial||state.trialEligible)):
    state.trialEligible?allowed.find(p=>p.kind==='monthly'&&p.id==='som_plus_monthly'&&p.trial&&p.offer==='trial-3m')||allowed.find(p=>p.kind==='monthly'&&!p.trial):allowed.find(p=>p.kind==='monthly'&&!p.trial);
  const lifetime=allowed.find(p=>p.kind==='lifetime'&&p.id===(data.store==='apple'?'som.plus.lifetime':'som_plus_lifetime')&&!p.trial);
  return [monthly,lifetime].filter(Boolean).map(p=>({store:data.store,...p}));
 }
 async function verify(receipt,s){
  if(s!==currentScope())throw Error('Account changed. Restore with the account used for purchase.');
  const {store,kind,reference}=receipt;
  if(!['apple','google'].includes(store)||app==='notebooks-macos'&&store!=='apple'||!['monthly','lifetime'].includes(kind)||typeof reference!=='string')throw Error('Invalid store receipt.');
  const data=await send('/verify',{app,store,kind,reference});
  const state=await accept(data,s);
  if(store==='apple'&&data.verifiedReceipt?.finish===true){await native.finish({reference});}
  return state;
 }
 async function recover({interactive=false,force=false}={}){
  clearScope();const s=currentScope(),state=await refresh(force);
  if(!state.enabled||!state.signedIn||state.offline||!native)return state;
  if(!interactive&&now()-lastRecovery<120000)return state;
  if(busy&&!interactive&&!force)return state;
  lastRecovery=now();const data=await native.restore({interactive});
  if(!Array.isArray(data?.receipts))throw Error('Store restore is unavailable.');
  const errors=[];
  for(const r of data.receipts.slice(0,64)){try{await verify(r,s);}catch(e){errors.push(e);}}
  const result=await refresh(true);
  if(errors.length&&interactive)throw Error('A purchase could not be linked. Restore with the original signed-in Society of Mind account or contact support; do not purchase again.');
  return result;
 }
 async function purchase(quote){
  if(busy)throw Error('A purchase is in progress.');if(!native)throw Error('In-app purchases are not available on the web.');
  busy=true;clearScope();const s=currentScope();let permit;
  try{
   const displayed=await products(),fresh=displayed.find(p=>p.kind===quote.kind&&p.store===quote.store&&p.id===quote.id&&p.price===quote.price&&p.trial===quote.trial&&p.offer===quote.offer);
   if(!fresh)throw Error('Store pricing changed. Review the refreshed price before purchasing.');
   permit=await send('/begin',{app,store:fresh.store,kind:fresh.kind});
   if(s!==currentScope()||!UUID.test(permit.accountToken||'')||!UUID.test(permit.lockId||'')||permit.product!==fresh.id||fresh.trial&&!permit.trialEligible||fresh.store==='google'&&fresh.trial&&permit.offer!==fresh.offer){
    if(s===currentScope()&&permit?.lockId)await send('/cancel',{lockId:permit.lockId}).catch(()=>{});
    throw Error('Membership or price changed. Review the current offer.');
   }
   // This is the first point at which the native payment sheet can open.
   // The native SDK re-fetches ProductDetails and requires the exact quote.
   const result=await native.purchase({kind:fresh.kind,product:fresh.id,price:fresh.price,trial:fresh.trial,offer:fresh.offer||null,accountToken:permit.accountToken});
   if(s!==currentScope())throw Error('Account changed during purchase. Restore after signing back in.');
   if(result?.cancelled===true||result?.notLaunched===true){await send('/cancel',{lockId:permit.lockId});return refresh(true);}
   if(result?.pending===true)await send('/pending',{lockId:permit.lockId});
   if(result?.alreadyOwned===true){await recover({interactive:false,force:true});return refresh(true);}
   for(const receipt of result?.receipts||[])await verify(receipt,s);
   return refresh(true);
  }finally{busy=false;}
 }
 async function manage(){if(!native)throw Error('Manage your subscription in its original app store.');return native.manage();}
 return {refresh,canWrite,beginWriteSession,requiresVerification:featureKnown,products,purchase,recover,manage,native:!!native,nativeStore:native?.store||null,get state(){clearScope();return current;},clearScope};
}
function node(tag,text,cls){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;}
export function membershipPanel(client,{signIn,privacyURL='https://learn.societyofmind.co/privacy/#notebooks',onClose=null}={}){
 const section=node('section',undefined,'membership-panel');
 section.setAttribute('aria-label','Society of Mind membership');section.append(node('h3','Society of Mind membership'));
 const info=node('p','Checking membership…','muted');info.setAttribute('role','status');section.append(info);
 const body=node('div',undefined,'membership-options');section.append(body);
 let generation=0;
 function button(label,action){const b=node('button',label,'btn');b.type='button';b.onclick=async()=>{b.disabled=true;try{await action();await render();}catch(e){info.textContent=e.message||'Membership unavailable.';b.disabled=false;}};return b;}
 const date=n=>Number.isSafeInteger(n)?new Date(n).toLocaleDateString():null;
 async function render(){
  const my=++generation,state=await client.refresh(true);if(my!==generation)return;
  section.hidden=!state.enabled;body.replaceChildren();
  if(!state.enabled)return;
  if(state.premium){
   info.textContent=state.offline?'Membership verified for this offline session.':state.entitlement==='lifetime'?'Lifetime membership active on Learn and SoM Notebooks.':(state.trial?'Free trial active':'Monthly membership active')+(date(state.validUntil)?' until '+date(state.validUntil):'')+'. Both apps are included.';
   if(state.duplicatePurchases)body.append(node('p','More than one store purchase is active. Manage the original subscriptions to avoid another charge.','muted'));
   if(client.native&&client.nativeStore===state.store&&!state.offline&&state.entitlement==='monthly')body.append(button('Manage subscription',()=>client.manage()));
   else if(state.entitlement==='monthly')body.append(node('p','Manage billing in the app store where you started your subscription.','muted'));
  }else{
   info.textContent='One membership unlocks notebook creation, workspace editing, annotations and handwriting tools in Learn and SoM Notebooks.';
   body.append(node('p','Reading, exporting your existing files and basic course access remain available.','muted'));
   if(!state.signedIn){if(signIn)body.append(button('Sign in to check membership',signIn));else body.append(node('p','Sign in with your Society of Mind account to see membership status.','muted'));}
   else if(state.offline||state.entitlement==='verification-required')body.append(node('p','Connect to verify your current membership before starting a new editing session.','muted'));
   else if(state.purchaseInProgress)body.append(node('p','A purchase is pending or needs attention. Restore or check the original app store; do not purchase again.','muted'));
   else if(client.native&&state.purchaseAvailable){
    const products=await client.products().catch(()=>[]);if(my!==generation)return;
    for(const product of products){
     const card=node('div',undefined,'membership-option'),name=product.kind==='lifetime'?'Lifetime access':'Monthly membership';
     card.append(node('strong',name));
     card.append(node('p',product.kind==='lifetime'?product.price+' · one-time purchase, no renewal':product.trial?'3 months free, then '+product.price+'/month. Auto-renews monthly unless canceled.':product.price+'/month. Auto-renews monthly unless canceled.','muted'));
     if(product.trial)card.append(node('p','Cancel before the trial ends to avoid the first charge. Manage cancellation in your app store.','muted'));
     card.append(button(product.kind==='lifetime'?'Get lifetime membership':product.trial?'Start free trial':'Subscribe monthly',()=>client.purchase(product)));body.append(card);
    }
    if(!products.length)body.append(node('p','Store pricing is not available. No purchase can be made right now.','muted'));
   }else body.append(node('p','Sign in to the same Society of Mind account in both apps to use your existing membership.','muted'));
  }
  if(client.native&&state.signedIn&&!state.offline){body.append(button('Restore purchases',()=>client.recover({interactive:true,force:true})));if(state.premium===false&&state.purchaseInProgress)body.append(node('p','Check the app store where you made the purchase.','muted'));}
  body.append(button('Refresh status',()=>client.refresh(true)));
  const links=node('p',undefined,'muted');const privacy=node('a','Privacy policy');privacy.href=privacyURL;privacy.target='_blank';privacy.rel='noopener noreferrer';links.append(privacy,document.createTextNode(' · '));const terms=node('a','Terms of use');terms.href='https://learn.societyofmind.co/membership-terms/';terms.target='_blank';terms.rel='noopener noreferrer';links.append(terms);if(client.nativeStore==='apple'){const eula=node('a','Apple EULA');eula.href='https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';eula.target='_blank';eula.rel='noopener noreferrer';links.append(document.createTextNode(' · '),eula);}body.append(links);
  if(onClose)body.append(button('Close',onClose));
 }
 section.hidden=true;render().catch(e=>{section.hidden=false;info.textContent=e.message||'Membership temporarily unavailable.';});
 return section;
}

// This is a compatible-client UI access lock, not encryption. The original
// Drive/Files content and immutable events remain owned and readable by their
// storage owner outside the app. No password, biometric or unlock key is saved.
const match=(a,b)=>a?.docId===b.docId&&a?.owner===b.owner&&a?.challenge===b.challenge;
const key=doc=>JSON.stringify(doc?.lockTokens||[]);
export function lockEvent(e){
 if(e.kind!=='patch'||!Object.hasOwn(e.payload,'lock'))return e;const p=e.payload.lock;
 if(!p||typeof p!=='object'||Array.isArray(p)||!['lock','disable'].includes(p.action))throw Error('Invalid notebook lock event');
 if(Object.keys(p).sort().join(',')!==(p.action==='lock'?'action':'action,tokens'))throw Error('Invalid notebook lock event');
 if(p.action==='disable'&&(!Array.isArray(p.tokens)||p.tokens.length<1||p.tokens.length>4096||new Set(p.tokens).size!==p.tokens.length||p.tokens.some(x=>typeof x!=='string'||!/^[-\w]{1,90}$/.test(x))))throw Error('Invalid notebook lock tokens');return e;
}
export function reduceNotebookLock(events){let adds=[],removed=new Set();for(const e of events){if(e.kind!=='patch'||!e.payload.lock)continue;lockEvent(e);if(e.payload.lock.action==='lock')adds.push(e.id);else for(const token of e.payload.lock.tokens)removed.add(token);}return adds.filter(x=>!removed.has(x)).sort();}
export function nativeNotebookAuthenticator(){
 try{if(window.parent!==window&&window.parent.location.origin===location.origin&&typeof window.parent.tabletAuthenticateNotebook==='function')return args=>window.parent.tabletAuthenticateNotebook(args);}catch{}
 const bridge=globalThis.notebooksDevice;
 return typeof bridge?.authenticateNotebook==='function'?args=>bridge.authenticateNotebook(args):null;
}
export class NotebookLock {
 constructor({library,owner,authenticate=nativeNotebookAuthenticator(),onRelock=()=>{},onUnlock=()=>{},now=()=>Date.now(),isVisible=()=>globalThis.document?.visibilityState!=='hidden',folderLocked=()=>false}){this.folderLocked=folderLocked;this.library=library;this.owner=owner;this.authenticate=authenticate;this.onRelock=onRelock;this.onUnlock=onUnlock;this.now=now;this.isVisible=isVisible;this.grants=new Map();this.timers=new Map();this.epoch=0;this.visibilityVersion=0;this.pending=null;}
 supported(){return Boolean(this.authenticate);}
 async canRead(docId){const doc=await this.library.get(docId);if(!doc||doc.deleted||this.folderLocked(doc))return false;if(!doc.locked)return true;if(!this.isVisible())return false;const grant=this.grants.get(docId);if(!grant)return false;let owner;try{owner=await this.owner(doc);}catch{this.relock(docId);return false;}if(grant.owner!==owner||grant.policy!==key(doc)||grant.expires<=this.now()){this.relock(docId);return false;}return this.isVisible()&&this.grants.get(docId)===grant;}
 cancelPending(){this.epoch++;this.pending=null;}
 clearGrants(docId){if(docId){clearTimeout(this.timers.get(docId));this.timers.delete(docId);const granted=this.grants.delete(docId);if(granted)this.onRelock(docId);}else{const ids=[...this.grants.keys()];for(const t of this.timers.values())clearTimeout(t);this.timers.clear();this.grants.clear();for(const id of ids)this.onRelock(id);}}
 relock(docId){this.cancelPending();this.clearGrants(docId);}
 // A system credential Activity may hide its own WebView. All previous
 // grants and rendered content are revoked immediately. Only the in-flight,
 // single-use trusted native challenge can survive this transition; the
 // response must be current, fresh, same owner/document and visible again.
 background(){this.visibilityVersion++;if(!this.pending)this.cancelPending();this.clearGrants();}
 async waitVisible(request,epoch,expiresAt){
  const deadline=Date.now()+2000;
  while(!this.isVisible()&&this.pending===request&&this.epoch===epoch&&Date.now()<deadline&&this.now()<expiresAt)await new Promise(r=>setTimeout(r,25));
  return this.isVisible()&&this.pending===request&&this.epoch===epoch&&this.now()<expiresAt;
 }
 async prove(doc,action){
  if(!this.authenticate)throw Error('Device authentication is unavailable here. Use a supported mobile app to unlock or disable this lock, then sync. Your Drive files remain yours.');
  if(!this.isVisible())throw Error('Open the app before device authentication.');
  const initial=this.epoch,owner=await this.owner(doc);if(initial!==this.epoch||!this.isVisible())throw Error('Storage account or view changed.');
  const challenge=crypto.randomUUID(),request={docId:doc.id,owner,challenge,action},epoch=++this.epoch,deadline=this.now()+120000;this.pending=request;
  let timeout;
  try {
   const result=await Promise.race([this.authenticate(request),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('Device authentication expired.')),120000);timeout.unref?.();})]);
   if(this.pending!==request||this.epoch!==epoch||!result?.verified||!match(result,request)||!Number.isFinite(result.expiresAt)||result.expiresAt<=this.now()||result.expiresAt>this.now()+120000||this.now()>deadline)throw Error('Device authentication cancelled or expired.');
   if(!await this.waitVisible(request,epoch,Math.min(result.expiresAt,deadline)))throw Error('Device authentication expired or app is not visible.');
   const visibilityVersion=this.visibilityVersion,latest=await this.library.get(doc.id);
   if(!latest||latest.deleted||key(latest)!==key(doc)||await this.owner(latest)!==owner||this.epoch!==epoch||this.pending!==request||!this.isVisible()||visibilityVersion!==this.visibilityVersion)throw Error('Notebook or storage account changed. Reopen and authenticate again.');
   return {owner,policy:key(latest),expires:this.now()+15*60*1000,epoch,visibilityVersion};
  }finally{clearTimeout(timeout);if(this.pending===request)this.pending=null;}
 }
 grantCurrent(grant){return this.isVisible()&&this.epoch===grant.epoch&&this.visibilityVersion===grant.visibilityVersion;}
 storeGrant(docId,grant){if(!this.grantCurrent(grant))return false;clearTimeout(this.timers.get(docId));this.grants.set(docId,grant);const timer=setTimeout(()=>this.relock(docId),Math.max(0,grant.expires-this.now()));timer.unref?.();this.timers.set(docId,timer);return true;}
 async unlock(docId){const doc=await this.library.get(docId);if(!doc||doc.deleted)throw Error('Notebook unavailable');if(!doc.locked)return true;const grant=await this.prove(doc,'unlock');if(!this.storeGrant(docId,grant))throw Error('Device authentication expired.');this.onUnlock(docId);return true;}
 async enable(docId){const doc=await this.library.get(docId);if(!doc||doc.deleted||doc.locked)throw Error('Notebook lock already enabled or unavailable');const grant=await this.prove(doc,'enable');if(!this.grantCurrent(grant))throw Error('Device authentication expired.');const updated=await this.library.setNotebookLock(docId,true,doc.lockTokens||[]);this.storeGrant(docId,{...grant,policy:key(updated)});this.onUnlock(docId);return updated;}
 async disable(docId){const doc=await this.library.get(docId);if(!doc?.locked)throw Error('Notebook lock is not enabled');const grant=await this.prove(doc,'disable');if(!this.grantCurrent(grant))throw Error('Device authentication expired.');const updated=await this.library.setNotebookLock(docId,false,doc.lockTokens||[]);this.relock(docId);this.onUnlock(docId);return updated;}
}

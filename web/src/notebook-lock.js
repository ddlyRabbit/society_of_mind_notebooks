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
 constructor({library,owner,authenticate=nativeNotebookAuthenticator(),onRelock=()=>{},onUnlock=()=>{},now=()=>Date.now()}){this.library=library;this.owner=owner;this.authenticate=authenticate;this.onRelock=onRelock;this.onUnlock=onUnlock;this.now=now;this.grants=new Map();this.timers=new Map();this.epoch=0;this.pending=null;}
 supported(){return Boolean(this.authenticate);}
 async canRead(docId){const doc=await this.library.get(docId);if(!doc||doc.deleted)return false;if(!doc.locked)return true;const grant=this.grants.get(docId);if(!grant)return false;let owner;try{owner=await this.owner(doc);}catch{return false;}if(grant.owner!==owner||grant.policy!==key(doc)||grant.expires<=this.now()){this.relock(docId);return false;}return this.grants.get(docId)===grant;}
 relock(docId){this.epoch++;this.pending=null;if(docId){clearTimeout(this.timers.get(docId));this.timers.delete(docId);const granted=this.grants.delete(docId);if(granted)this.onRelock(docId);}else{const ids=[...this.grants.keys()];for(const t of this.timers.values())clearTimeout(t);this.timers.clear();this.grants.clear();for(const id of ids)this.onRelock(id);}}
 async prove(doc,action){
  if(!this.authenticate)throw Error('Device authentication is unavailable here. Use a supported mobile app to unlock or disable this lock, then sync. Your Drive files remain yours.');
  const owner=await this.owner(doc),challenge=crypto.randomUUID(),request={docId:doc.id,owner,challenge,action},epoch=++this.epoch;this.pending=request;
  const result=await this.authenticate(request);if(this.pending!==request||this.epoch!==epoch||!result?.verified||!match(result,request)||!Number.isFinite(result.expiresAt)||result.expiresAt<=this.now()||result.expiresAt>this.now()+120000)throw Error('Device authentication cancelled or expired.');
  const latest=await this.library.get(doc.id);if(!latest||latest.deleted||key(latest)!==key(doc)||await this.owner(latest)!==owner||this.epoch!==epoch)throw Error('Notebook or storage account changed. Reopen and authenticate again.');
  this.pending=null;return {owner,policy:key(latest),expires:this.now()+15*60*1000};
 }
 storeGrant(docId,grant){clearTimeout(this.timers.get(docId));this.grants.set(docId,grant);const timer=setTimeout(()=>this.relock(docId),Math.max(0,grant.expires-this.now()));timer.unref?.();this.timers.set(docId,timer);}
 async unlock(docId){const doc=await this.library.get(docId);if(!doc||doc.deleted)throw Error('Notebook unavailable');if(!doc.locked)return true;const grant=await this.prove(doc,'unlock');this.storeGrant(docId,grant);this.onUnlock(docId);return true;}
 async enable(docId){const doc=await this.library.get(docId);if(!doc||doc.deleted||doc.locked)throw Error('Notebook lock already enabled or unavailable');const grant=await this.prove(doc,'enable');const updated=await this.library.setNotebookLock(docId,true,doc.lockTokens||[]);this.storeGrant(docId,{...grant,policy:key(updated)});this.onUnlock(docId);return updated;}
 async disable(docId){const doc=await this.library.get(docId);if(!doc?.locked)throw Error('Notebook lock is not enabled');await this.prove(doc,'disable');const updated=await this.library.setNotebookLock(docId,false,doc.lockTokens||[]);this.relock(docId);this.onUnlock(docId);return updated;}
}

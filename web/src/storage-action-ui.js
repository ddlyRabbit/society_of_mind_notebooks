// A view-local lock for explicitly initiated storage connection actions. It does
// not manage credentials, provider state, or background synchronization.
export class StorageActionUI {
 constructor(onChange=()=>{}){this.onChange=onChange;this.pending=null;this.revision=0;}
 start(label){
  if(this.pending)return null;
  const token=Object.freeze({label:String(label),revision:++this.revision});
  this.pending=token;this.onChange(this.pending);return token;
 }
 finish(token){
  if(!token||this.pending!==token)return false;
  this.pending=null;this.revision++;this.onChange(null);return true;
 }
 async run(label,operation){
  const token=this.start(label);if(!token)return {started:false};
  try{return {started:true,value:await operation()};}
  finally{this.finish(token);}
 }
}

// Cancels scheduled UI work. A transfer that has already started is ended by the
// sync engine and cloud.js. Durable data and its binding are untouched.
export class StorageSyncQueueUI {
 constructor(cancelScheduled=()=>{}){this.cancelScheduled=cancelScheduled;this.hold=null;this.active=new Set();}
 get paused(){return Boolean(this.hold);}
 pause(){const token={pending:true};this.hold=token;this.cancelScheduled();return token;}
 finish(token,disconnected){if(this.hold!==token)return false;token.pending=false;if(disconnected)this.hold=null;return true;}
 retry(){if(this.hold?.pending)return false;this.hold=null;return true;}
 // Track only promises explicitly started by the app UI. Their settlement is
 // not a guarantee about undocumented provider-side activity.
 track(operation){
  if(this.paused)throw Error('New sync requests are paused');
  const promise=Promise.resolve(operation());this.active.add(promise);
  const settled=()=>this.active.delete(promise);promise.then(settled,settled);return promise;
 }
 /** True once everything that was under way has ended, false when that takes longer than limit milliseconds. */
 async settled(limit){
  if(!this.active.size)return true;let timer;const late=new Promise(resolve=>{timer=setTimeout(()=>resolve(false),limit);});
  try{return await Promise.race([Promise.allSettled([...this.active]).then(()=>true),late]);}finally{clearTimeout(timer);}
 }
}

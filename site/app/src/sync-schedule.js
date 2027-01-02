// When to sync, and what the button in the corner says about it. Writing, and coming back to the
// window, are not news. A sync that cannot get through is: its reason stays on the button until one does.
export const WAITING_PDF='Waiting for PDF';
export const SYNCING='Syncing…',SYNCED='Synced',LOCAL='Local',FAILED='Sync failed',SIGN_IN='Sign in to sync';
// A change is sent after a short pause. Whoever keeps writing is sent about every half minute, or as soon as they rest for
// a while: each time costs a share of the one allowance that everybody has at Google.
const PAUSE=1800,REST=8000,APART=30000,BUSY=400,AGAIN=[3000,15000];
/** Google's pass has run out, or this notebook's account is not connected: only the person can help. */
export const needsSignIn=e=>e?.status===401||/reconnect|sign[ -]?in\b|session expired|connect (?:this|your) cloud account|access was not granted/i.test(String(e?.message||''));
export class SyncSchedule{
 // sync: one sync; returns {}, {local:true} or {error}. stop: a word such as 'Offline' while there must be none.
 // busy: a stroke or drag is going on. linked: the open notebook lives in the person's storage.
 constructor({sync,show,stop=()=>null,busy=()=>false,linked=()=>true,tell=()=>{},later=(fn,ms)=>setTimeout(fn,ms),cancel=t=>clearTimeout(t),now=()=>Date.now()}){Object.assign(this,{sync,show,stop,busy,linked,tell,later,cancel,now});this.last=-Infinity;this.since=null;this.label=LOCAL;this.changes=0;this.failures=0;this.timer=null;this.running=null;this.missed=false;this.asked=false;}
 say(label,reason=''){this.label=label;this.show(label,reason);}
 halt(label){this.cancel(this.timer);this.timer=null;this.say(label);}
 get trouble(){return this.label===FAILED||this.label===SIGN_IN;}
 set(ms){this.cancel(this.timer);this.timer=this.later(()=>{this.timer=null;void this.fire();},ms);}
 /** quiet: nothing changed here, only a look for news. asked: the person pressed the button. */
 ask({now=false,quiet=false,asked=false}={}){
  if(!quiet)this.changes++;this.asked||=asked;
  const stop=this.stop();if(stop){this.halt(stop);return;}
  if(quiet?!this.trouble&&![SYNCED,LOCAL].includes(this.label):now||this.linked()&&!this.trouble)this.say(SYNCING);
  if(now){this.set(5);return;}
  const at=this.now();this.since??=at;const free=Math.max(this.last+APART-at,0),latest=this.since+APART-at;
  this.set(Math.max(5,Math.min(free?Math.min(REST,Math.max(free,PAUSE)):PAUSE,latest)));
 }
 /** Whoever leaves the window or opens another notebook should find it on their other device: what waits goes now. */
 hurry(){if(this.timer&&this.since!==null)this.set(5);}
 async fire(){
  const stop=this.stop();if(stop){this.say(stop);return;}
  // Never dropped: looked at again as soon as the pen is up, or the sync before it is done.
  if(this.busy()){this.set(BUSY);return;}if(this.running){this.missed=true;return;}
  await this.run(this.sync);
  if(this.missed){this.missed=false;if(!this.timer&&!this.stop())this.set(5);}
 }
 async run(sync){
  while(this.running)await this.running;const at=this.changes;this.since=null;let done;this.running=new Promise(r=>done=r);let result;
  try{result=await sync()||{};}catch(error){result={error};}finally{this.running=null;this.last=this.now();done();}
  const stop=this.stop(),{error}=result;if(stop){this.say(stop);return result;}
  if(!error&&result.pendingPdfs){
   const n=result.pendingPdfs,reason=(n===1?'One PDF is':n+' PDFs are')+' waiting for the original. Sync the device that imported it. Other notebooks can still sync.';
   this.failures=0;this.say(WAITING_PDF,reason);
   if(this.asked)this.tell(reason);this.asked=false;
   return result;
  }
  if(!error){this.failures=0;this.asked=false;this.say(result.local?LOCAL:at===this.changes?SYNCED:SYNCING);return result;}
  const reason=String(error.message||error);this.failures++;
  if(needsSignIn(error))this.say(SIGN_IN,reason);
  // One lost connection, or a file another device just replaced, is over by the next try.
  else{if(this.failures>1||this.trouble)this.say(FAILED,reason);else this.say(SYNCING);const wait=AGAIN[this.failures-1];if(wait&&!this.timer)this.set(wait);}
  if(this.asked&&this.trouble){this.asked=false;this.tell(reason);}
  return result;
 }
}

// When to sync, and what the button in the corner says about it. Writing, and coming back to the
// window, are not news. A sync that cannot get through is: its reason stays on the button until one does.
export const SYNCING='Syncing…',SYNCED='Synced',LOCAL='Local',FAILED='Sync failed',SIGN_IN='Sign in to sync';
const PAUSE=1800,BUSY=400,AGAIN=[3000,15000];
/** Google's pass has run out, or this notebook's account is not connected: only the person can help. */
export const needsSignIn=e=>e?.status===401||/reconnect|sign[ -]?in\b|session expired|connect (?:this|your) cloud account|access was not granted/i.test(String(e?.message||''));
export class SyncSchedule{
 // sync: one sync; returns {}, {local:true} or {error}. stop: a word such as 'Offline' while there must be none.
 // busy: a stroke or drag is going on. linked: the open notebook lives in the person's storage.
 constructor({sync,show,stop=()=>null,busy=()=>false,linked=()=>true,tell=()=>{},later=(fn,ms)=>setTimeout(fn,ms),cancel=t=>clearTimeout(t)}){Object.assign(this,{sync,show,stop,busy,linked,tell,later,cancel});this.label=LOCAL;this.changes=0;this.failures=0;this.timer=null;this.running=null;this.missed=false;this.asked=false;}
 say(label,reason=''){this.label=label;this.show(label,reason);}
 halt(label){this.cancel(this.timer);this.timer=null;this.say(label);}
 get trouble(){return this.label===FAILED||this.label===SIGN_IN;}
 set(ms){this.cancel(this.timer);this.timer=this.later(()=>{this.timer=null;void this.fire();},ms);}
 /** quiet: nothing changed here, only a look for news. asked: the person pressed the button. */
 ask({now=false,quiet=false,asked=false}={}){
  if(!quiet)this.changes++;this.asked||=asked;
  const stop=this.stop();if(stop){this.halt(stop);return;}
  if(quiet?!this.trouble&&![SYNCED,LOCAL].includes(this.label):now||this.linked()&&!this.trouble)this.say(SYNCING);
  this.set(now?5:PAUSE);
 }
 async fire(){
  const stop=this.stop();if(stop){this.say(stop);return;}
  // Never dropped: looked at again as soon as the pen is up, or the sync before it is done.
  if(this.busy()){this.set(BUSY);return;}if(this.running){this.missed=true;return;}
  await this.run(this.sync);
  if(this.missed){this.missed=false;if(!this.timer&&!this.stop())this.set(5);}
 }
 async run(sync){
  while(this.running)await this.running;const at=this.changes;let done;this.running=new Promise(r=>done=r);let result;
  try{result=await sync()||{};}catch(error){result={error};}finally{this.running=null;done();}
  const stop=this.stop(),{error}=result;if(stop){this.say(stop);return result;}
  if(!error){this.failures=0;this.asked=false;this.say(result.local?LOCAL:at===this.changes?SYNCED:SYNCING);return result;}
  const reason=String(error.message||error);this.failures++;
  if(needsSignIn(error))this.say(SIGN_IN,reason);
  // One lost connection, or a file another device just replaced, is over by the next try.
  else{if(this.failures>1||this.trouble)this.say(FAILED,reason);else this.say(SYNCING);const wait=AGAIN[this.failures-1];if(wait&&!this.timer)this.set(wait);}
  if(this.asked&&this.trouble){this.asked=false;this.tell(reason);}
  return result;
 }
}

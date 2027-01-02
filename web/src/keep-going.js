// A transcript, a summary and the download of a model go on while the app is minimised or the phone is locked. A computer
// lets them by itself (desktop/src/awake.cjs keeps it from falling asleep). Android wants to be told that the app works,
// and shows a quiet notification for as long: android/…/WorkService.java. A browser and an iPhone do not offer this.
const MINUTE=60000;
/** Whether work that is found while nobody looks may begin. */
export const worksHidden=(cap=globalThis.Capacitor)=>cap?.isNativePlatform?.()===true&&['android','linux','windows','macos'].includes(cap.getPlatform?.());
const TITLES={'Transcribing locally':'Transcribing meeting',Translating:'Translating transcript','Writing summary':'Writing summary'};
export function createKeepGoing({cap=()=>globalThis.Capacitor,hidden=()=>globalThis.document?.visibilityState==='hidden',every=(f,ms)=>setInterval(f,ms),stop=t=>clearInterval(t)}={}){
 const jobs=new Map();let timer=null,said='';
 const phone=()=>{const c=cap();return c?.getPlatform?.()==='android'?c.Plugins?.WorkNative:null;};
 const call=(name,args)=>{try{void Promise.resolve(phone()?.[name]?.(args)).catch(()=>{});}catch{/* the work matters more */}};
 // What began last is what is shown, in whole percents, so that the phone is not told the same again and again.
 function tell(again=false){
  const job=[...jobs.values()].at(-1);if(!job)return;const total=job.total>0?100:0,done=total?Math.max(0,Math.min(100,Math.floor(job.done/job.total*100))):0,args={title:job.title,done,total},now=JSON.stringify(args);
  if(now===said&&!again)return;said=now;call('keep',args);
 }
 function set(key,job){if(!phone())return;jobs.set(key,job);timer??=every(()=>{for(const [k,j] of jobs)if(j.over?.())jobs.delete(k);if(jobs.size)tell(true);else rest();},MINUTE);tell();}
 // While nobody looks nothing may be started anew. So after a download there is a moment for the meeting that waited for it.
 function rest(more=false){stop(timer);timer=null;said='';call('rest',{more:more&&hidden()});}
 function end(key,more){if(jobs.delete(key)){if(jobs.size)tell();else rest(more);}}
 /** work gets a function for how far it is: (done,total). */
 async function keepGoing(title,work){const key={};set(key,{title});try{return await work((done,total)=>{if(jobs.has(key))set(key,{title,done,total});});}finally{end(key,true);}}
 /** The queue of meetings says by itself what it does, and for how many. waiting() is asked once a minute, in case it once did not. */
 function follow(target,waiting=()=>target.notebooksMeetingProcessing?.waiting?.()){
  target.addEventListener('som-meeting-processing',e=>{const d=e.detail||{};if(!d.active&&!d.queued){end('meetings');return;}
   // News about a meeting that waits says nothing about the one that is being made.
   const old=jobs.get('meetings');if(d.stage==='queued'&&old)return;const title=TITLES[d.stage]||old?.title||'Making notes';set('meetings',{title,done:d.completed,total:TITLES[d.stage]?d.total:0,over:()=>waiting()===0});});
 }
 return {keepGoing,follow};
}
const shared=createKeepGoing();
export const keepGoing=shared.keepGoing,followMeetings=shared.follow;

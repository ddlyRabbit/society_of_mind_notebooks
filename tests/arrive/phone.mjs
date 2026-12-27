// A phone made of the released app's own storage and sync code, talking to the stand-in Drive inside the desktop app.
import {Worker} from 'node:worker_threads';
export async function device(src,request){const w=new Worker(new URL('./dev.mjs',import.meta.url),{workerData:{src}});let n=0;const wait=new Map();
 await new Promise((ok,no)=>{w.once('error',no);w.on('message',async m=>{if(m.ready)return ok();if(m.rpc){try{w.postMessage({reply:m.rpc,value:await request(m.a)});}catch(e){w.postMessage({reply:m.rpc,error:e.message});}return;}const [k,q]=wait.get(m.id);wait.delete(m.id);m.error?q(Error(m.error)):k(m.value);});});
 const call=(cmd,arg)=>new Promise((ok,no)=>{const id=++n;wait.set(id,[ok,no]);w.postMessage({id,cmd,arg});});
 return {call,connect:()=>call('connect'),sync:async()=>{const r=await call('sync');if(r.some(x=>x.err))throw Error('phone sync: '+JSON.stringify(r));return r;},state:()=>call('state'),close:()=>w.terminate()};}
/** What a phone writes about one meeting: [while recording, when stopped, the notes]. */
export function meeting(id,sec,word,{parts=4,heavy=0}={}){
 const r=crypto.randomUUID(),dev=crypto.randomUUID(),base={recordingId:r,deviceKey:dev,state:'recording',startedAt:Date.now()-60000,elapsedMs:0,syncAudio:true,engine:'native-aac',bitrate:48000,consent:true,mode:'in-person',sources:['microphone'],processing:{state:'queued',pack:'native-thewhisper-turbo-q5_0',language:'auto',includeNotes:true,origin:dev}},put=(c,k,v)=>[id,sec,c,k,v],end={...base,state:'stopped',elapsedMs:parts*15000},pad=heavy?Buffer.from(crypto.getRandomValues(new Uint8Array(heavy))).toString('base64'):'';
 const many=f=>Array.from({length:parts},(_,i)=>f(i));
 return {recording:[put('meetingSessions',r,base),...many(i=>put('meetingChunks',r+'-'+i,{recordingId:r,index:i,startMs:i*15000,durationMs:15000,mime:'audio/mp4',source:'microphone',size:90000,sha256:'a'.repeat(64)}))],
  stopped:[put('meetingSessions',r,end),put('meetingSessions',r,{...end,processing:{...end.processing,state:'running',reason:''}})],
  notes:[...many(i=>put('meetingTranscriptState',r+'-'+i,{recordingId:r,chunkIndex:i,complete:true,source:'microphone',silence:false,pad})),...many(i=>put('meetingTranscript',r+'-'+i+'-0',{recordingId:r,chunkIndex:i,source:'microphone',startMs:i*15000,endMs:i*15000+9000,speaker:'Unknown speaker',text:'Heard '+word+' '+i})),
   ...many(i=>put('meetingText',r+'-'+i,{recordingId:r,index:i,startMs:i*15000,endMs:i*15000+9000,text:'Transcript '+word+' '+i,language:'en'})),put('meetingSummary',r,{recordingId:r,schema:3,language:'en',generatedAt:Date.now(),keyPoints:[{text:'Summary '+word}],actions:[],questions:[]}),put('meetingSessions',r,{...end,processing:{...end.processing,state:'complete',reason:''}})]};
}

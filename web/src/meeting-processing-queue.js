import {suggestions,betterSuggestions,retainEdits} from './meeting-details.js';
// Detached, device-scoped post-recording processing. Job state lives in the
// existing notebook record journal; no audio/transcripts are stored in a new
// server or global process state. Host journals re-authorize exact account,
// notebook, section, recording and lock for every operation.
import {RECORDINGS,CHUNKS,TRANSCRIPT,TRANSCRIPT_STATE,SUMMARY,DELETED,MAX_SEGMENTS,sha256,scopeHash,chunkId,sortedRecords,transcriptSegment,normalizeText,matchingDigitalEcho} from './meeting-model.js';
import {MeetingStorage,MeetingCloud} from './meeting-storage.js';
import {meetingSpeechSelector} from './meeting-speech-selector.js';
import {getMeetingAIStatus,withMeetingText} from './meeting-ai-pack.js';
import {primaryLanguage} from './primary-language.js';
import {TRANSCRIPT_BLOCKS,SUMMARY_SCHEMA,composeBlocks,translateText,summarizeText,aboutMeeting} from './meeting-compose.js';
import {finalizedMeetingEligible} from './meeting-processing-eligibility.js';
import {activeCapture} from './meeting-capture.js';
import {stayAwake} from './stay-awake.js';
import {logWork,noteTextBackend,lastTextBackend} from './speed-log.js';
import {phraseClips,meetingWindowPlans,newWindowCheckpoint,assembleMeetingWindow,stageWindowSegments,validateStagedWindow} from './meeting-asr-window.js';

const stopError=()=>new DOMException('Local meeting processing cancelled','AbortError');
const signalCheck=signal=>{if(signal?.aborted)throw stopError();};
const terminal=s=>['stopped','interrupted'].includes(s);
const queued=s=>['queued','running'].includes(s);
async function localOrigin(){try{return localStorage.getItem('som-meeting-device');}catch{return null;}}
function display(detail){try{globalThis.window?.dispatchEvent(new CustomEvent('som-meeting-processing',{detail}));}catch{}}

// Two joined 15 s clips share one language decision, so a change of language
// between them writes the second one in the wrong script. Keep the joined
// result only when it is confidently the user's own language.
export function needsClipLanguages(window,data,language){return window.clips.length>1&&!data.silence&&(data.segments||[]).some(s=>s.languageCode!==language||!(s.languageConfidence>=.95));}
// A clip in another language that the engine is not sure about usually holds a
// switch between two languages. Its phrases are then heard one at a time.
export const mixedClip=(data,language)=>!data.silence&&(data.segments||[]).some(s=>s.languageCode&&s.languageCode!==language&&s.languageConfidence<.99);
export async function transcribeByClip(window,{transcribe,load,language,phrases=phraseClips}){
 const parts=[];for(const clip of window.clips){
  const bytes=await load(clip);let data=await transcribe(bytes);
  if(language&&mixedClip(data,language)){const pieces=await phrases(bytes);if(pieces.length>1){const heard=[];for(const p of pieces)heard.push({p,d:await transcribe(p.bytes)});data={...data,segments:heard.flatMap(({p,d})=>(d.segments||[]).map(s=>({...s,start:s.start+p.offset,end:s.end+p.offset})))};}}
  parts.push({clip,data});
 }
 return {...parts[0].data,silence:parts.every(p=>p.data.silence),segments:parts.flatMap(({clip,data})=>(data.segments||[]).map(s=>({...s,start:s.start+(clip.startMs-window.startMs)/1000,end:s.end+(clip.startMs-window.startMs)/1000})))};
}
export function createMeetingProcessingQueue({storage=new MeetingStorage(),getSelector=meetingSpeechSelector,getAIStatus=getMeetingAIStatus,withText=withMeetingText,getLanguage=primaryLanguage,getOrigin=localOrigin,getCapture=activeCapture,onStatus=display,decodeWindowClip}={}){
 const pending=new Map();let active=null,activePromise=null,pausedForCapture=false,scheduled=null;
 const keyFor=(scope,id)=>scope+'/'+id;
 const emit=(job,{stage='idle',completed=0,total=0}={})=>onStatus({active:!!active,queued:pending.size,docId:job?.docId||null,sectionId:job?.sectionId||null,recordingId:job?.recordingId||null,stage,completed,total});
 const hasCapture=()=>{const a=getCapture();return !!(a&&!a.capture?.closed);};
 async function initial(journal){const a=await journal.authorize({write:true});if(a.docId!==journal.docId||a.sectionId!==journal.sectionId)throw Error('Processing journal scope mismatch');return {a,scope:await scopeHash(a)};}
 function schedule(){if(scheduled||active||pausedForCapture||hasCapture()||!pending.size)return;scheduled=setTimeout(()=>{scheduled=null;void drain();},0);}
 const ownsJournal=journal=>!!journal&&(active?.journal===journal||[...pending.values()].some(job=>job.journal===journal));
 async function enqueue(journal){
  try{
   if(ownsJournal(journal))return false;
   if(!journal||journal.signal?.aborted)return false;const {a,scope}=await initial(journal),id=journal.recordingId,records=await journal.getRecords();const session=records?.[RECORDINGS]?.[id],origin=await getOrigin(a);
   if(!origin||!finalizedMeetingEligible(session)||!queued(session.processing?.state)||session.processing.origin!==origin||records?.[DELETED]?.[id]||session.audioOmitted){if(!ownsJournal(journal))journal.dispose?.();return false;}
   const key=keyFor(scope,id);if(active?.key===key||pending.has(key)){if(!ownsJournal(journal))journal.dispose?.();return false;}
   const job={key,scope,journal,recordingId:id,docId:journal.docId,sectionId:journal.sectionId,origin,revoked:false,pause:false};
   job.revoke=()=>{job.revoked=true;job.controller?.abort();if(pending.delete(key))journal.dispose?.();};journal.signal?.addEventListener('abort',job.revoke,{once:true});
   pending.set(key,job);emit(job,{stage:'queued'});schedule();return true;
  }catch{if(!ownsJournal(journal))journal?.dispose?.();return false;}
 }
 function dispose(job){job.journal.signal?.removeEventListener('abort',job.revoke);job.journal.dispose?.();}
 async function guard(job,write=false){signalCheck(job.controller.signal);if(job.revoked||job.journal.signal?.aborted)throw stopError();const a=await job.journal.authorize({write});signalCheck(job.controller.signal);if(await scopeHash(a)!==job.scope||a.docId!==job.docId||a.sectionId!==job.sectionId)throw Error('Processing authorization changed');return {...a,scope:job.scope};}
 async function read(job){await guard(job);const records=await job.journal.getRecords();await guard(job);if(records?.[DELETED]?.[job.recordingId])throw Error('Recording audio was removed');return records;}
 async function put(job,collection,id,value,expected){await guard(job,true);await job.journal.putRecord(collection,id,value,expected);await guard(job,true);}
 async function putGenerated(job,collection,id,value){try{await put(job,collection,id,value,null);}catch(e){const latest=await read(job);if(latest[collection]?.[id])return false;throw e;}return true;}
 async function setState(job,state,reason=''){
  const records=await read(job),session=records?.[RECORDINGS]?.[job.recordingId];if(!session?.processing||session.processing.origin!==job.origin)throw Error('Processing job changed');
  await put(job,RECORDINGS,job.recordingId,{...session,processing:{...session.processing,state,reason:normalizeText(reason,220)}},session);
 }
 async function resolveEngine(job,selector,pack,signal,exclude=[]){
  const candidates=[pack,...selector.fallbacks(pack)].filter(id=>!exclude.includes(id));
  for(const candidate of candidates){if(!selector.packs[candidate])continue;const x=selector.create(candidate,{signal});try{const state=await x.status(candidate,{verify:true});await guard(job);if(state.installed===true&&state.verified===true)return {engine:x,pack:candidate};}catch(e){x.stop();signalCheck(signal);await guard(job);continue;}x.stop();}
  throw Error('Selected installed transcription model unavailable on this device');
 }
 // One readable transcript in the user's language, then a summary of exactly
 // that text. Each paragraph is saved as soon as it is ready.
 async function writeNotes(job,records,session,signal,writes=true){
  const id=job.recordingId,language=getLanguage(),blocks=composeBlocks(sortedRecords(records,TRANSCRIPT,id),language),saved=()=>sortedRecords(records,TRANSCRIPT_BLOCKS,id);
  const voice=b=>b.speakerId?{speakerId:b.speakerId}:b.speakerLabel?{speakerLabel:b.speakerLabel,speakerSuggested:b.speakerSuggested}:{};
  // Respect completed paragraphs from earlier versions, even if new speaker
  // boundaries would split them differently on a second device.
  const previous=saved();
  if(previous.length&&previous.at(-1).endMs>=blocks.at(-1)?.endMs){
   blocks.splice(0,blocks.length,...previous.map(b=>({...b,source:b.text,translate:!!b.untranslated,spoken:b.language})));
  }
  const old=records[SUMMARY]?.[id];if(!blocks.length||saved().length>=blocks.length&&old?.schema===SUMMARY_SCHEMA)return;
  // Without the notes model the transcript is kept in the words that were heard.
  if(!writes){for(const [index,b] of blocks.entries()){const key=chunkId(id,index);if(!records[TRANSCRIPT_BLOCKS]?.[key])await putGenerated(job,TRANSCRIPT_BLOCKS,key,{...voice(b),recordingId:id,index,startMs:b.startMs,endMs:b.endMs,text:normalizeText(b.source,6000),language:b.translate?b.spoken:language,...(b.translate?{untranslated:true}:{})});}return;}
  await withText({signal},async generate=>{
   const texts=[];
   for(const [index,b] of blocks.entries()){
    const key=chunkId(id,index),existing=records[TRANSCRIPT_BLOCKS]?.[key];// A device without the notes model may have left a part untranslated.
    if(existing&&existing.untranslated&&!existing.edited&&b.translate)try{emit(job,{stage:'Translating',completed:index,total:blocks.length});const {untranslated:_,...rest}=existing,text=normalizeText(await translateText(b.source,language,generate),6000);await put(job,TRANSCRIPT_BLOCKS,key,{...rest,text,language,translatedFrom:b.spoken},existing);texts.push(text);continue;}catch(e){signalCheck(signal);await guard(job);}
    if(existing){texts.push(existing.text);continue;}
    let text=b.source,untranslated=false;
    if(b.translate){emit(job,{stage:'Translating',completed:index,total:blocks.length});try{text=await translateText(b.source,language,generate);}catch(e){signalCheck(signal);await guard(job);untranslated=true;}}
    await putGenerated(job,TRANSCRIPT_BLOCKS,key,{...voice(b),recordingId:id,index,startMs:b.startMs,endMs:b.endMs,text:normalizeText(text,6000),language:untranslated?b.spoken:language,...(b.translate&&!untranslated?{translatedFrom:b.spoken}:{}),...(untranslated?{untranslated:true}:{})});texts.push(text);
   }
   if(old?.schema===SUMMARY_SCHEMA)return;
   emit(job,{stage:'Writing summary'});const notes=job.journal.getSummaryNoteEvidence?await job.journal.getSummaryNoteEvidence({recordingId:id}):{items:[]};await guard(job);
   const other=await job.journal.getOtherParts?.()||{sessions:[],blocks:[]};
   const items=notes.items||[],written={...(other.info||{}),typed:items.filter(n=>n.type==='typed').map(n=>n.text),handwritten:items.filter(n=>n.type==='handwritten').map(n=>n.text)};
   // Times run on across every part of a resumed meeting.
   const sessions=[...other.sessions,{id,startedAt:session.startedAt,elapsedMs:session.elapsedMs}].sort((a,b)=>a.startedAt-b.startedAt),offset=new Map();let elapsed=0;for(const s of sessions){offset.set(s.id,elapsed);elapsed+=Number(s.elapsedMs)||0;}
   const whole=[...other.blocks,...texts.map((text,index)=>({recordingId:id,startMs:blocks[index].startMs,text}))].map(t=>({atMs:(offset.get(t.recordingId)||0)+t.startMs,text:t.text})).sort((a,b)=>a.atMs-b.atMs);
   const summary=await summarizeText(whole,language,generate,{notes:written,progress:p=>emit(job,{stage:'Writing summary',...p})});
   // A summary the person pasted meanwhile is theirs; leave it.
   const live=(await read(job))[SUMMARY]?.[id];if(live?.pasted||live?.edited)return;
   const prior=job.journal.getOtherParts? (await job.journal.getOtherParts()).summary:null;
   const kept=retainEdits(summary,prior);
   // The title and the names are extras: without them the notes are still saved.
   let about=null;try{about=await aboutMeeting(whole,language,generate,{summary:kept,typed:written.typed});}catch(e){signalCheck(signal);}
   await guard(job);
   const value={recordingId:id,schema:SUMMARY_SCHEMA,language,generatedAt:Date.now(),...kept,suggestions:betterSuggestions(about,suggestions(kept,whole)),...(session.state==='interrupted'?{partialAudio:true}:{})};
   if(old)await put(job,SUMMARY,id,value,old);else await putGenerated(job,SUMMARY,id,value);
  });
 }
 async function process(job){
  job.controller=new AbortController();const signal=job.controller.signal;let speech=null;
  try{
   const authority=await guard(job,true),records=await read(job),session=records[RECORDINGS]?.[job.recordingId];
   if(!finalizedMeetingEligible(session)||!queued(session.processing?.state)||session.processing.origin!==job.origin||session.audioOmitted)throw Error('Processing job no longer eligible');
   const ai=await getAIStatus({signal});await guard(job,true);if(!ai.ready){await setState(job,'queued',ai.reason||'Waiting for both verified Meeting AI models');emit(job,{stage:'Waiting for verified Meeting AI'});return;}
   const selector=await getSelector({enabled:true});const selected=session.processing.pack;
   if(!selector.packs[selected])throw Error('The originally selected transcription model is unavailable');
   await setState(job,'running');
   const audioContext=async(write=false)=>{const a=await guard(job,write);if(!session.audioWorkspaceId)return a;
    const context=await job.journal.getAudioContext?.();await guard(job,write);
    if(!context||context.workspaceId!==session.audioWorkspaceId||context.binding?.accountId!==session.audioWorkspaceId||context.binding?.provider!=='native'||context.cloud?.portableNativeAudio!==true)throw Error('Selected native folder does not match the recording workspace');
    const audioScope=await scopeHash({docId:a.docId,sectionId:a.sectionId,binding:context.binding});if(context.scope&&context.scope!==audioScope)throw Error('Native audio workspace scope mismatch');return {...a,binding:context.binding,scope:audioScope,cloud:context.cloud};};
   const recordingAudio=await audioContext(),audioScope=recordingAudio.scope;
   const cloud=new MeetingCloud({cloud:recordingAudio.cloud||job.journal.cloud,authority:audioContext,scope:audioScope,storage});
   const chunks=sortedRecords(records,CHUNKS,job.recordingId);if(!chunks.length)throw Error('No completed audio clips are available');
   const windows=meetingWindowPlans(job.recordingId,chunks,records[TRANSCRIPT_STATE],records[TRANSCRIPT]);let completed=chunks.filter(c=>records[TRANSCRIPT_STATE]?.[chunkId(job.recordingId,c.index)]?.complete).length;
   async function loadClip(rec){await audioContext();let bytes=await storage.read(audioScope,job.recordingId,rec.index);if(!bytes&&recordingAudio.binding&&session.syncAudio){bytes=await cloud.read(job.recordingId,rec);await audioContext();if(bytes)await storage.put(audioScope,job.recordingId,rec,bytes);}if(!bytes)throw Error('Audio clip is not available on this device');if(session.state==='interrupted'&&(bytes.byteLength!==rec.size||!rec.sha256||await sha256(bytes)!==rec.sha256))throw Error('A finalized partial audio clip failed integrity verification; existing transcript retained');return bytes;}
   let chosen=await resolveEngine(job,selector,selected,signal);speech=chosen.engine;await speech.resetSpeakers();
   let heardMs=0,heardFor=0,heardOn='';const clock=()=>globalThis.performance?.now?.()??Date.now();
   let mixed=false; // once a recording switches language, treat every clip on its own
   for(const window of windows){
    const anchor=window.clips[0],id=chunkId(job.recordingId,anchor.index),fresh=await read(job);
    let checkpoint=fresh[TRANSCRIPT_STATE]?.[id];const expected=newWindowCheckpoint(job.recordingId,window);
    if(checkpoint?.windowVersion!==1){if(checkpoint?.complete)continue;if(checkpoint)throw Error('Unexpected incomplete legacy clip checkpoint');await put(job,TRANSCRIPT_STATE,id,expected,null);checkpoint=expected;}
    if(checkpoint.windowFingerprint!==window.fingerprint)throw Error('Recording window changed; existing transcript retained');
    if(!checkpoint.complete){
     if(hasCapture())throw Error('Recording started; processing will resume after Stop');
     emit(job,{stage:'Transcribing locally',completed,total:chunks.length});
     if(!Array.isArray(checkpoint.pendingSegments)){
      const bytes=await assembleMeetingWindow(window,{load:loadClip,authorize:()=>guard(job),signal,...(decodeWindowClip?{decode:decodeWindowClip}:{})});
      let part=0;const language=getLanguage(),byClip=()=>transcribeByClip(window,{language,load:loadClip,transcribe:async clip=>{await guard(job);const heard=await speech.transcribe(chosen.pack,clip,'auto',{suggest:true});part+=(window.clips.length-part)*.3;emit(job,{stage:'Transcribing locally',completed:completed+part,total:chunks.length});return heard;}});
      const asked=clock();let data;try{data=mixed&&window.clips.length>1?await byClip():await speech.transcribe(chosen.pack,bytes,'auto',{suggest:true});}
      catch(e){signalCheck(signal);await guard(job);const other=selector.fallbacks(chosen.pack).find(p=>selector.packs[p]);if(!other)throw e;const failed=chosen.pack;speech.stop();chosen=await resolveEngine(job,selector,other,signal,[failed]);speech=chosen.engine;await speech.resetSpeakers();data=await speech.transcribe(chosen.pack,bytes,'auto',{suggest:true});}
      if(!mixed&&needsClipLanguages(window,data,language)){mixed=true;data=await byClip();}
      heardMs+=clock()-asked;heardOn=data.backend||heardOn;heardFor+=window.clips.reduce((n,c)=>n+(c.durationMs||0),0)/1000;
      await guard(job,true);const staged={...checkpoint,...stageWindowSegments(job.recordingId,window,data),pack:chosen.pack};await put(job,TRANSCRIPT_STATE,id,staged,checkpoint);checkpoint=staged;
     }
     // A durable bounded result packet is committed BEFORE visible segments.
     // A retry after any partial write reuses exactly that result, no second
     // ASR or changed transcript IDs; existing user edits always win.
     let echoSuppressed=0;
     for(const item of validateStagedWindow(job.recordingId,window,checkpoint.pendingSegments)){
      const latest=await read(job);if(latest[TRANSCRIPT]?.[item.id])continue;if(sortedRecords(latest,TRANSCRIPT,job.recordingId).length>=MAX_SEGMENTS)throw Error('Transcript segment limit reached; completed text retained');
      if(matchingDigitalEcho(sortedRecords(latest,TRANSCRIPT,job.recordingId),item.value)){echoSuppressed++;continue;}
      await putGenerated(job,TRANSCRIPT,item.id,item.value);
     }
     const {pendingSegments,...finished}=checkpoint;const terminal={...finished,complete:true,echoSuppressed};await put(job,TRANSCRIPT_STATE,id,terminal,checkpoint);checkpoint=terminal;completed++;
    }
    // If interrupted after the anchor commit, repair follower checkpoints
    // without inference or replaying transcript writes.
    for(const clip of window.clips.slice(1)){
     const key=chunkId(job.recordingId,clip.index),latest=await read(job),old=latest[TRANSCRIPT_STATE]?.[key];if(old?.complete)continue;if(old)throw Error('Conflicting recording clip checkpoint');
     await putGenerated(job,TRANSCRIPT_STATE,key,{recordingId:job.recordingId,chunkIndex:clip.index,complete:true,source:window.source,windowAnchor:id,silence:checkpoint.silence,pack:checkpoint.pack,backend:checkpoint.backend,gpuNote:checkpoint.gpuNote});completed++;
    }
   }
   // Release the speech engine/model before loading the separate text model.
   speech.stop();speech=null;logWork('transcript',{ms:heardMs,backend:heardOn,amount:heardFor});await guard(job,true);const final=await read(job);
   noteTextBackend('');const writing=clock();
   try{await writeNotes(job,final,session,signal,ai.textAvailable!==false);if(lastTextBackend())logWork('summary',{ms:clock()-writing,backend:lastTextBackend()});}
   catch(e){
    // Local AI was turned off while this was being written: keep the transcript.
    signalCheck(signal);if(ai.textAvailable===false)throw e;const now=await getAIStatus({signal});await guard(job,true);if(now.textAvailable!==false||now.textState!=='off')throw e;
    await writeNotes(job,await read(job),session,signal,false);
   }
   await setState(job,'complete');emit(job,{stage:'Complete'});
  }catch(e){
   // Revoked/locked jobs never write after cancellation. Existing running
   // state is durable and resumed only on authorized reopen.
   if(job.pause&&!job.revoked&&!job.journal.signal?.aborted){
    try{const a=await job.journal.authorize({write:true});if(await scopeHash(a)===job.scope){const now=await job.journal.getRecords(),s=now[RECORDINGS]?.[job.recordingId];if(s?.processing?.origin===job.origin)await job.journal.putRecord(RECORDINGS,job.recordingId,{...s,processing:{...s.processing,state:'queued',reason:'Paused while recording'}},s);}}catch{}
   }else if(!job.revoked&&!signal.aborted&&!job.journal.signal?.aborted){try{await setState(job,'failed',e.message||e);emit(job,{stage:'Needs attention'});}catch{}}
  }finally{speech?.stop();}
 }
 async function drain(){
  if(active||pausedForCapture||hasCapture()||!pending.size)return;
  const job=[...pending.values()][0];pending.delete(job.key);if(job.revoked){dispose(job);schedule();return;}
  active=job;emit(job,{stage:'Checking Meeting AI'});
  const work=async()=>{if(!job.revoked&&!pausedForCapture)await stayAwake(()=>process(job));};
  activePromise=globalThis.navigator?.locks?navigator.locks.request('som-processing-'+job.key,{mode:'exclusive'},work):work();
  try{await activePromise;}finally{active=null;activePromise=null;if(job.pause&&!job.revoked&&!job.journal.signal?.aborted){job.pause=false;pending.set(job.key,job);}else dispose(job);emit(job);schedule();}
 }
 async function pauseForCapture(){pausedForCapture=true;if(active){active.pause=true;active.controller?.abort();await activePromise?.catch(()=>{});}}
 function resumeAfterCapture(){pausedForCapture=false;schedule();}
 function invalidate({docId}={}){for(const [key,job] of pending)if(!docId||job.docId===docId){job.revoked=true;pending.delete(key);dispose(job);}if(active&&(!docId||active.docId===docId)){active.revoked=true;active.controller?.abort();}emit(active);}
 function isProcessing(scope,id){const key=keyFor(scope,id);return active?.key===key||pending.has(key);}
 async function idle(){while(active||pending.size&&!pausedForCapture){await new Promise(r=>setTimeout(r,10));}}
 return {enqueue,invalidate,pauseForCapture,resumeAfterCapture,isProcessing,active:()=>!!active,idle};
}
const manager=createMeetingProcessingQueue();
export function installMeetingProcessing(){if(globalThis.window)window.notebooksMeetingProcessing=manager;return manager;}
export const enqueueMeetingProcessing=journal=>manager.enqueue(journal);
export const pauseMeetingProcessingForCapture=()=>manager.pauseForCapture();
export const resumeMeetingProcessingAfterCapture=()=>manager.resumeAfterCapture();
export const isMeetingProcessing=(scope,id)=>manager.isProcessing(scope,id);

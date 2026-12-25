// Detached, device-scoped post-recording processing. Job state lives in the
// existing notebook record journal; no audio/transcripts are stored in a new
// server or global process state. Host journals re-authorize exact account,
// notebook, section, recording and lock for every operation.
import {RECORDINGS,CHUNKS,TRANSCRIPT,TRANSCRIPT_STATE,SUMMARY,DELETED,MAX_SEGMENTS,sha256,scopeHash,chunkId,sortedRecords,transcriptSegment,summarizeMeetingSources,extractSummary,normalizeText,matchingDigitalEcho} from './meeting-model.js';
import {MeetingStorage,MeetingCloud} from './meeting-storage.js';
import {meetingSpeechSelector} from './meeting-speech-selector.js';
import {getMeetingAIStatus,summarizeMeetingAI} from './meeting-ai-pack.js';
import {finalizedMeetingEligible} from './meeting-processing-eligibility.js';
import {activeCapture} from './meeting-capture.js';
import {meetingWindowPlans,newWindowCheckpoint,assembleMeetingWindow,stageWindowSegments,validateStagedWindow} from './meeting-asr-window.js';
import {openVerifiedMeetingDiarization} from './meeting-diarization-provider.js';
import {SPEAKER_CHANGE_ENABLED} from './meeting-speaker-change.js';
import {collectSpeakerActivity,suggestionFor,anonymousSpeakerId,speakerActivityForWindow} from './meeting-diarization-assignment.js';

const stopError=()=>new DOMException('Local meeting processing cancelled','AbortError');
const signalCheck=signal=>{if(signal?.aborted)throw stopError();};
const terminal=s=>['stopped','interrupted'].includes(s);
const queued=s=>['queued','running'].includes(s);
const ownerKey=authority=>scopeHash({docId:'meeting-nudge',sectionId:'all',binding:authority.binding});
async function localOrigin(authority){try{return localStorage.getItem('som-meeting-device:'+await ownerKey(authority));}catch{return null;}}
function display(detail){try{globalThis.window?.dispatchEvent(new CustomEvent('som-meeting-processing',{detail}));}catch{}}

export async function buildAuthorizedMeetingSummary({segments,notes={items:[]},signal,check,progress=()=>{},summarize=summarizeMeetingAI}){
 signalCheck(signal);if(!await check())throw stopError();
 const fallback=summarizeMeetingSources(segments,notes),evidence=[];
 for(const s of segments){if(s.overlapUncertain||s.languageUncertain||!String(s.text||'').trim())continue;
  evidence.push({id:'source-'+evidence.length,sourceId:s.id,source:'transcript',audioSource:s.source||'microphone',text:s.text,startMs:s.startMs});}
 for(const n of notes.items||[]){if(n.type==='handwritten'&&!n.reviewed&&!n.acceptedCleanup&&(!Number.isFinite(n.confidence)||n.confidence<.75))continue;if(!['typed','handwritten'].includes(n.type)||!String(n.text||'').trim())continue;
  evidence.push({id:'source-'+evidence.length,sourceId:n.id,source:n.type==='typed'?'typed-note':'handwritten-note',text:n.text,startMs:n.startMs,pageId:n.pageId});}
 if(!evidence.length)return {...fallback,qwenFallback:true};
 try{
  const selected=await summarize({rows:evidence,signal,check,progress});signalCheck(signal);if(!await check())throw stopError();
  if(selected?.method!=='qwen3.5-2b-source-selection')throw Error('Unverified local Qwen result');
  return {...fallback,...selected,method:'qwen3.5-2b-source-selection',generatedAt:Date.now(),noteCoverage:fallback.noteCoverage,transcriptUncertainty:fallback.transcriptUncertainty??0};
 }catch(e){signalCheck(signal);if(!await check())throw stopError();return {...fallback,qwenFallback:true};}
}

export function createMeetingProcessingQueue({storage=new MeetingStorage(),getSelector=meetingSpeechSelector,getAIStatus=getMeetingAIStatus,summarize=summarizeMeetingAI,getOrigin=localOrigin,getCapture=activeCapture,onStatus=display,decodeWindowClip,getDiarization=openVerifiedMeetingDiarization}={}){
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
   // Optional verified local helper runs sequentially before speech. No
   // embeddings are saved; only genuinely supported new transcript segments
   // may receive a stable source-run-scoped anonymous roster ID.
   let diarActivity=null;
   if(ai.speakerAssignment?.verified===true&&job.journal.ensureAutoSpeaker&&windows.some(w=>!w.checkpoint?.complete)){
    let diar=null;try{diar=await getDiarization({signal});await guard(job);if(diar){emit(job,{stage:'Finding supported anonymous speakers',completed:0,total:chunks.length});diarActivity=await collectSpeakerActivity({chunks,load:async c=>{const b=await loadClip(c);if(b.byteLength!==c.size||await sha256(b)!==c.sha256)throw Error('Speaker audio integrity failed');return b;},provider:diar,signal,authorize:()=>guard(job),progress:(n,t)=>emit(job,{stage:'Finding supported anonymous speakers',completed:n,total:t}),...(decodeWindowClip?{decode:decodeWindowClip}:{})});diar=null;}}catch(e){signalCheck(signal);await guard(job);diarActivity=null;}finally{diar?.stop();}
   }
   let chosen=await resolveEngine(job,selector,selected,signal);speech=chosen.engine;await speech.resetSpeakers();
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
      const speakerOptions=SPEAKER_CHANGE_ENABLED?{speakerActivity:speakerActivityForWindow(window,diarActivity)}:undefined;
      let data;try{data=await speech.transcribe(chosen.pack,bytes,'auto',speakerOptions);}
      catch(e){signalCheck(signal);await guard(job);const other=selector.fallbacks(chosen.pack).find(p=>selector.packs[p]);if(!other)throw e;const failed=chosen.pack;speech.stop();chosen=await resolveEngine(job,selector,other,signal,[failed]);speech=chosen.engine;await speech.resetSpeakers();data=await speech.transcribe(chosen.pack,bytes,'auto',speakerOptions);}
      await guard(job,true);const staged={...checkpoint,...stageWindowSegments(job.recordingId,window,data),pack:chosen.pack};await put(job,TRANSCRIPT_STATE,id,staged,checkpoint);checkpoint=staged;
     }
     // A durable bounded result packet is committed BEFORE visible segments.
     // A retry after any partial write reuses exactly that result, no second
     // ASR or changed transcript IDs; existing user edits always win.
     let echoSuppressed=0;
     for(const item of validateStagedWindow(job.recordingId,window,checkpoint.pendingSegments)){
      const latest=await read(job);if(latest[TRANSCRIPT]?.[item.id])continue;if(sortedRecords(latest,TRANSCRIPT,job.recordingId).length>=MAX_SEGMENTS)throw Error('Transcript segment limit reached; completed text retained');
      if(matchingDigitalEcho(sortedRecords(latest,TRANSCRIPT,job.recordingId),item.value)){echoSuppressed++;continue;}
      let value=item.value;const hint=suggestionFor(value,diarActivity);if(hint&&ai.speakerAssignment?.verified===true&&job.journal.ensureAutoSpeaker&&!value.speakerId&&!value.overlapUncertain){try{const expected=await anonymousSpeakerId(job.recordingId,hint.source,hint.runStartMs,hint.slot);await guard(job,true);const speakerId=await job.journal.ensureAutoSpeaker(hint);await guard(job,true);if(speakerId===expected)value=transcriptSegment({...value,speaker:'Unknown speaker',speakerId,speakerSuggested:true});}catch(e){signalCheck(signal);await guard(job);}}
      await putGenerated(job,TRANSCRIPT,item.id,value);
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
   // Release the speech engine/model before loading the separate Qwen model.
   speech.stop();speech=null;diarActivity=null;await guard(job,true);const final=await read(job);
   if(!final[SUMMARY]?.[job.recordingId]){
    emit(job,{stage:'Reading section notes locally'});const notes=job.journal.getSummaryNoteEvidence?await job.journal.getSummaryNoteEvidence({recordingId:job.recordingId}):{items:[]};await guard(job);
    const segments=sortedRecords(final,TRANSCRIPT,job.recordingId),value=await buildAuthorizedMeetingSummary({segments,notes,signal,check:async()=>{try{await guard(job,true);return true;}catch{return false;}},progress:p=>emit(job,{stage:'Qwen3.5 2B local summary',completed:p.completed,total:p.total}),summarize});
    await guard(job,true);const latest=await read(job);if(!latest[SUMMARY]?.[job.recordingId])await putGenerated(job,SUMMARY,job.recordingId,{...value,recordingId:job.recordingId,...(session.state==='interrupted'?{partialAudio:true}:{})});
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
  const work=async()=>{if(!job.revoked&&!pausedForCapture)await process(job);};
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

// Scoped durable recorder writes independent of a mounted template panel.
// The caller retains the exact account/lock/membership authority; this module
// never selects a notebook, grants access or talks to a remote provider.
import {recordCurrent,sectionsFor,recordMatches} from './section-model.js';
import {RECORDINGS,CHUNKS,INK,DELETED,chunkId,chunkRecord,validId,normalizeText} from './meeting-model.js';
const activeState=s=>['starting','recording','paused'].includes(s);
export function createRecordingJournal({library,docId,sectionId,recordingId,authorize}){
 validId(recordingId);const read=async()=>{const a=await authorize();const section=sectionsFor(a.doc).find(s=>s.id===sectionId),record=section?.records?.[RECORDINGS]?.[recordingId];if(!record||section.records?.[DELETED]?.[recordingId])throw Error('Recording permission changed');return {...a,record};};
 const put=async(collection,id,value)=>{const a=await read(),old=recordCurrent(a.doc,sectionId,collection,id);if(old&&recordMatches(old,value))return;if(old)throw Error('Recording metadata changed');try{return await library.putSectionRecord(docId,sectionId,collection,id,value,a,null);}catch(error){const latest=await read(),committed=recordCurrent(latest.doc,sectionId,collection,id);if(committed&&recordMatches(committed,value))return;throw error;}};
 // A native poll, an overlay command and panel recovery can observe the
 // same transition. Order writes and accept an already committed transition.
 let pending=Promise.resolve();
 async function transition(state){
  const a=await read(),old=a.record;
  if(!activeState(old.state)||!['recording','paused','stopped','interrupted'].includes(state?.state)||old.state===state.state)return;
  const value={...old,state:state.state,elapsedMs:Math.max(old.elapsedMs||0,Number(state.elapsedMs)||0),reason:normalizeText(state.reason,160)};
  try{return await library.putSectionRecord(docId,sectionId,RECORDINGS,recordingId,value,a,old);}
  catch(error){
   const latest=await read();
   if(latest.record.state===state.state||!activeState(latest.record.state))return;
   throw error;
  }
 }
 return {docId,sectionId,recordingId,authorize:read,putChunk:record=>{const rec=chunkRecord(record);if(rec.recordingId!==recordingId)throw Error('Wrong recording');return put(CHUNKS,chunkId(recordingId,rec.index),rec);},
  putInk:async(id,batch)=>{if(batch?.recordingId!==recordingId)throw Error('Wrong recording markers');return put(INK,validId(id),batch);},
  putState(state){
   const task=pending.then(()=>transition(state));
   pending=task.catch(()=>{});
   return task;
  }
 };
}

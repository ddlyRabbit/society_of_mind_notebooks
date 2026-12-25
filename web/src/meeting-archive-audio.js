import {MeetingStorage} from './meeting-storage.js';
import {CHUNKS,RECORDINGS,DELETED,scopeHash,chunkRecord,sha256,validId} from './meeting-model.js';
const store=new MeetingStorage();
const abort=signal=>{if(signal?.aborted)throw new DOMException('Archive operation cancelled','AbortError');};
const bindingKey=b=>JSON.stringify([b?.provider??null,b?.accountId??null,b?.audioWorkspaceId??null,b?.provider==='native'?b.folder?.token??null:null]);
function entriesFor(sections){const values=[];for(const section of sections||[])for(const [chunkId,record] of Object.entries(section.records?.[CHUNKS]||{})){
 if(section.records?.[DELETED]?.[record.recordingId]||Object.values(section.records?.[DELETED]||{}).some(x=>x.recordingId===record.recordingId)||section.records?.[RECORDINGS]?.[record.recordingId]?.audioDeleted||section.records?.[RECORDINGS]?.[record.recordingId]?.audioOmitted)continue;
 const workspaceId=section.records?.[RECORDINGS]?.[record.recordingId]?.audioWorkspaceId;if(workspaceId!==undefined&&!/^[a-f0-9]{64}$/.test(workspaceId))throw Error('Invalid portable audio workspace');values.push({sectionId:validId(section.id),chunkId:validId(chunkId),record:chunkRecord(record),workspaceId});
 }return values;}
export async function collectMeetingArchiveAudio({doc,library,binding,signal,authorize}={}){
 if(!doc?.id||typeof authorize!=='function'||!library?.cacheState)throw Error('Archive audio authorization unavailable');
 const initial=binding??await library.cacheState('binding:'+doc.id);
 const check=async()=>{abort(signal);await authorize();abort(signal);const fresh=await library.cacheState('binding:'+doc.id);if(bindingKey(fresh)!==bindingKey(initial))throw Error('Private notebook account changed during archive export');};
 await check();const out=[];
 for(const item of entriesFor(doc.sections)){
  await check();const r=item.record;let audioBinding=initial;if(item.workspaceId){if(initial?.provider!=='native')throw Error('Original private audio folder unavailable');if(initial.audioWorkspaceId!==item.workspaceId){const native=globalThis.Capacitor?.Plugins?.WorkspaceNative,marker=await native?.resolveFolderIdentity?.({token:initial.folder?.token,create:false});await check();if(marker?.status!=='portable'||marker.workspaceId!==item.workspaceId)throw Error('Original portable audio workspace unavailable');}audioBinding={provider:'native',accountId:item.workspaceId};}const scope=await scopeHash({docId:doc.id,sectionId:item.sectionId,binding:audioBinding}),bytes=await store.read(scope,r.recordingId,r.index);await check();
  if(!bytes)throw Error('Some meeting audio is not stored on this device. Sync or open those recordings first, or explicitly export without audio.');
  if(bytes.byteLength!==r.size||await sha256(bytes)!==r.sha256)throw Error('Private meeting audio failed archive integrity check');
  out.push({sectionId:item.sectionId,recordingId:r.recordingId,chunkId:item.chunkId,bytes:new Uint8Array(bytes),sha256:r.sha256,mime:r.mime,size:r.size});
 }return out;
}
export async function cleanupMeetingArchiveAudio({newDocId,sessions}={}){
 validId(newDocId);for(const x of sessions||[]){const scope=await scopeHash({docId:newDocId,sectionId:validId(x.sectionId),binding:null});await store.purge(scope,validId(x.recordingId));}
}
export async function stageMeetingArchiveAudio({newDocId,sections,entries,signal,authorize}={}){
 validId(newDocId);if(typeof authorize!=='function')throw Error('Archive publish authorization unavailable');
 const expected=entriesFor(sections),byKey=new Map(expected.map(v=>[JSON.stringify([v.sectionId,v.record.recordingId,v.chunkId]),v]));
 if(expected.length!==entries.length)throw Error('Meeting archive audio entries incomplete');
 const done=new Set(),staged=new Map();
 async function cleanup(){await cleanupMeetingArchiveAudio({newDocId,sessions:[...staged.values()]});}
 try{
  for(const item of entries){abort(signal);await authorize();abort(signal);const key=JSON.stringify([item.sectionId,item.recordingId,item.chunkId]);const match=byKey.get(key);if(!match||done.has(key))throw Error('Unexpected or duplicate meeting audio archive entry');const rec=match.record,bytes=item.bytes;
   if(!(bytes instanceof Uint8Array)||item.mime!==rec.mime||item.size!==rec.size||item.sha256!==rec.sha256||bytes.byteLength!==rec.size||await sha256(bytes)!==rec.sha256)throw Error('Meeting archive audio integrity mismatch');
   const scope=await scopeHash({docId:newDocId,sectionId:item.sectionId,binding:null});await store.put(scope,rec.recordingId,rec,bytes);staged.set(JSON.stringify([item.sectionId,rec.recordingId]),{sectionId:item.sectionId,recordingId:rec.recordingId});done.add(key);
  }
  abort(signal);await authorize();return cleanup;
 }catch(e){await cleanup().catch(()=>{});throw e;}
}

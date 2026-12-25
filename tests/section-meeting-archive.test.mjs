import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {Library,sha256} from '../web/src/library.js';
import {InkStore} from '../web/src/ink.js';
import {DEFAULT_SECTION} from '../web/src/section-model.js';
import {MeetingStorage} from '../web/src/meeting-storage.js';
import {scopeHash} from '../web/src/meeting-model.js';
import {structuredSectionLines} from '../web/src/section-export.js';
import {createEditableArchive,inspectEditableArchive,importEditableArchive} from '../web/src/editable-archive.js';
function wave(){const bytes=new Uint8Array(44+32000),v=new DataView(bytes.buffer);for(const [p,t] of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']])bytes.set(new TextEncoder().encode(t),p);v.setUint32(4,32036,true);v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);v.setUint32(40,32000,true);return bytes;}
test('full meeting archive verifies and restores raw audio under a new private notebook scope; explicit omission and missing local bytes do not misrepresent archive',async()=>{
 const library=await new Library({name:crypto.randomUUID()}).open(),ink=await InkStore.open(),storage=new MeetingStorage(),auth={binding:null,lockTokens:[]};
 let d=await library.createNotebook('Review','ruled',{initialSectionType:'meeting',sectionTitle:'Meeting'});const recordingId='test-session',chunkId='test-session-0',sectionId=DEFAULT_SECTION,bytes=wave(),digest=await sha256(bytes);
 d=await library.putSectionRecord(d.id,sectionId,'meetingSessions',recordingId,{recordingId,state:'recording',elapsedMs:90000,deviceKey:'private-device-key'},auth);
 const rec={recordingId,index:0,startMs:0,durationMs:1000,mime:'audio/wav',size:bytes.length,sha256:digest};
 d=await library.putSectionRecord(d.id,sectionId,'meetingChunks',chunkId,rec,auth);
 d=await library.putSectionRecord(d.id,sectionId,'meetingSpeakers','speaker-a',{speakerId:'speaker-a',speakerName:'Alicia',createdAt:1},auth);
 d=await library.putSectionRecord(d.id,sectionId,'meetingTranscript','t0',{recordingId,chunkIndex:0,startMs:0,endMs:1000,speaker:'Unknown speaker',speakerId:'speaker-a',text:'Approve calibration',engine:'manual'},auth);
 const scope=await scopeHash({docId:d.id,sectionId,binding:null});
 await assert.rejects(createEditableArchive(d,{library,ink}),/not stored/);
 await storage.put(scope,recordingId,rec,bytes);
 const archive=await createEditableArchive(d,{library,ink}),snapshot=await inspectEditableArchive(archive);
 assert.equal(snapshot.meetingAudio.length,1);assert.deepEqual(snapshot.meetingAudio[0].bytes,bytes);
 const restored=await importEditableArchive(archive,{library,ink}),copyScope=await scopeHash({docId:restored.id,sectionId,binding:null});assert.notEqual(copyScope,scope);assert.equal(restored.sections[0].records.meetingSessions[recordingId].state,'interrupted');assert.equal(restored.sections[0].records.meetingSpeakers['speaker-a'].speakerName,'Alicia');assert.equal(restored.sections[0].records.meetingTranscript.t0.speakerId,'speaker-a');assert.ok(structuredSectionLines(restored.sections[0]).some(x=>x.includes('Alicia: Approve calibration')));assert.deepEqual(await storage.read(copyScope,recordingId,0),bytes);
 const omitted=await inspectEditableArchive(await createEditableArchive(d,{library,ink,includeMeetingAudio:false}));assert.equal(omitted.meetingAudio.length,0);assert.equal(omitted.sections[0].records.meetingSessions[recordingId].audioOmitted,true);assert.equal(omitted.sections[0].records.meetingTranscript.t0.text,'Approve calibration');
 const noAudio=await importEditableArchive(await createEditableArchive(d,{library,ink,includeMeetingAudio:false}),{library,ink});assert.equal(await storage.read(await scopeHash({docId:noAudio.id,sectionId,binding:null}),recordingId,0),null);ink.close();
});

test('recording PDF text shows correct elapsed time and deletion/omission, never internal IDs or raw metadata',()=>{const id='private-session-id',s={title:'Meeting',records:{meetingSessions:{[id]:{recordingId:id,elapsedMs:90000,state:'stopped',deviceKey:'private-device-id'}},meetingAudioDeletion:{[id]:{recordingId:id,text:'internal deletion marker'}},meetingTranscriptState:{internal:{text:'internal transcription state'}},meetingChunks:{c:{text:'raw bytes metadata'}}}};let lines=structuredSectionLines(s).join('\n');assert.match(lines,/Recording 1 — 0:01:30 \(audio deleted\)/);assert.doesNotMatch(lines,/private-session-id|private-device-id|internal deletion marker|internal transcription state|raw bytes metadata/);delete s.records.meetingAudioDeletion;s.records.meetingSessions[id].audioOmitted=true;lines=structuredSectionLines(s).join('\n');assert.match(lines,/0:01:30 \(audio omitted from archive\)/);});

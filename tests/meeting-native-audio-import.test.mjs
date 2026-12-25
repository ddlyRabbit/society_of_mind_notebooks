import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeMeetingImportCapability,chooseNativeMeetingImport} from '../web/src/meeting-native-audio-import.js';
import {sha256} from '../web/src/meeting-model.js';
const scope='a'.repeat(64),id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',token='11111111-2222-3333-4444-555555555555';
const cap=api=>({getPlatform:()=> 'android',isNativePlatform:()=>true,Plugins:{MeetingNative:api}});
function wave(){const b=new Uint8Array(46),v=new DataView(b.buffer);const tag=(p,s)=>b.set(new TextEncoder().encode(s),p);tag(0,'RIFF');v.setUint32(4,38,true);tag(8,'WAVE');tag(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,'data');v.setUint32(40,2,true);return b;}
test('pick, authorize again, then exact native journal provenance and integrity',async()=>{
 const bytes=wave(),digest=await sha256(bytes),calls=[],stored=[];
 const raw={recordingId:id,index:0,startMs:0,durationMs:1,mime:'audio/wav',source:'imported-recording',size:bytes.length,sha256:digest};
 const api={importAudioCapability:async()=>({available:true,maxDurationMs:5400000,maxBytes:1073741824}),pickImportAudio:async p=>{calls.push('pick');assert.equal(p.confirmed,true);return {selected:true,token}},startImportAudio:async p=>{calls.push('start');assert.equal(p.token,token);},cancelImportAudio:async()=>calls.push('cancel'),status:async()=>({scope,id,mode:'imported',state:'stopped',chunks:[raw],durationMs:1,elapsedMs:1}),readChunk:async()=>({base64:Buffer.from(bytes).toString('base64')})};
 assert.equal((await nativeMeetingImportCapability({cap:cap(api)})).available,true);
 const selected=await chooseNativeMeetingImport({scope,id,authorize:async()=>calls.push('auth'),cap:cap(api)});
 assert.equal(selected.selected,true);assert.equal(calls.includes('start'),false);
 const result=await selected.run({store:{list:async()=>[],put:async(s,i,r,b)=>{assert.equal(s,scope);assert.equal(i,id);assert.equal(r.source,'imported-recording');assert.deepEqual(b,bytes);stored.push(r);}}});
 assert.equal(result.state,'stopped');assert.equal(stored.length,1);assert.equal(calls.includes('cancel'),false);
});
test('revoked authority after picker never starts, clears token',async()=>{
 let allowed=true,started=false,cancelled=false;
 const api={pickImportAudio:async()=>{allowed=false;return {selected:true,token}},startImportAudio:async()=>{started=true},cancelImportAudio:async p=>{assert.equal(p.scope,scope);assert.equal(p.id,id);cancelled=true;}};
 await assert.rejects(chooseNativeMeetingImport({scope,id,authorize:async()=>{if(!allowed)throw Error('Account changed')},cap:cap(api)}));
 await Promise.resolve();assert.equal(started,false);assert.equal(cancelled,true);
});
test('abort while picker open cancels scope; late result cannot start',async()=>{
 const ctl=new AbortController();let complete,started=false,cancelled=false;
 const api={pickImportAudio:()=>new Promise(resolve=>complete=resolve),startImportAudio:async()=>{started=true},cancelImportAudio:async()=>{cancelled=true}};
 const selection=chooseNativeMeetingImport({scope,id,signal:ctl.signal,authorize:async()=>{},cap:cap(api)});
 while(!complete)await Promise.resolve();ctl.abort();await assert.rejects(selection);complete({selected:true,token});await Promise.resolve();
 assert.equal(started,false);assert.equal(cancelled,true);
});
test('explicit Stop drains committed chunks under unchanged authority',async()=>{
 const bytes=wave(),digest=await sha256(bytes);let started=false,cancelled=false,stored=0;
 const raw={recordingId:id,index:0,startMs:0,durationMs:1,mime:'audio/wav',source:'imported-recording',size:bytes.length,sha256:digest};
 const api={pickImportAudio:async()=>({selected:true,token}),startImportAudio:async()=>{started=true;},cancelImportAudio:async()=>{cancelled=true;},
  status:async()=>({scope,id,mode:'imported',state:cancelled?'interrupted':'starting',chunks:cancelled?[raw]:[],durationMs:100,elapsedMs:cancelled?1:0}),
  readChunk:async()=>({base64:Buffer.from(bytes).toString('base64')})};
 const chosen=await chooseNativeMeetingImport({scope,id,authorize:async()=>{},cap:cap(api)});
 const pending=chosen.run({store:{list:async()=>[],put:async()=>stored++}});
 while(!started)await Promise.resolve();await chosen.stop();const result=await pending;assert.equal(result.state,'interrupted');assert.equal(stored,1);
});
test('bad SHA cannot publish native data or completed session',async()=>{
 let stored=0,cancelled=false;const bytes=wave();
 const api={pickImportAudio:async()=>({selected:true,token}),startImportAudio:async()=>{},cancelImportAudio:async()=>{cancelled=true;},
  status:async()=>({scope,id,mode:'imported',state:'stopped',chunks:[{recordingId:id,index:0,startMs:0,durationMs:1,mime:'audio/wav',source:'imported-recording',size:bytes.length,sha256:'b'.repeat(64)}]}),readChunk:async()=>({base64:Buffer.from(bytes).toString('base64')})};
 const chosen=await chooseNativeMeetingImport({scope,id,authorize:async()=>{},cap:cap(api)});
 await assert.rejects(chosen.run({store:{list:async()=>[],put:async()=>stored++}}));await Promise.resolve();assert.equal(stored,0);assert.equal(cancelled,true);
});

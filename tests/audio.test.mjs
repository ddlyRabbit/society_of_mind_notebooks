import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {MAX_AUDIO_MS,pcmWav,isAudioBytes,recorderOptions,finalizeRecording} from '../web/src/audio.js';
import {createAudioObject,findPlacement,durationText} from '../web/src/objects.js';
import {cleanObject} from '../web/src/object-model.js';
import {Library,sha256} from '../web/src/library.js';
import {SyncEngine} from '../web/src/sync.js';
test('WAV uses exact mono PCM sample values and standard header; recorder prefers mp4',async()=>{
 const wav=pcmWav(Float32Array.of(-1,-.5,0,.5,1),16000),d=new DataView(wav.buffer);
 assert.equal(wav.length,54);assert.equal(d.getUint32(24,true),16000);assert.equal(d.getInt16(44,true),-32768);assert.equal(d.getInt16(52,true),32767);
 assert.ok(isAudioBytes(wav,'audio/wav'));assert.ok(!isAudioBytes(wav,'audio/mp4'));
 assert.equal(recorderOptions({isTypeSupported:v=>v.startsWith('audio/mp4')}).mimeType,'audio/mp4;codecs=mp4a.40.2');
 const result=await finalizeRecording([new Blob([wav])],'audio/wav',100);assert.deepEqual(result.bytes,wav);
 assert.throws(()=>cleanObject({id:'o',pageId:'p',...createAudioObject({...result,durationMs:MAX_AUDIO_MS+6000,assetHash:'a'.repeat(64)})}),/manifest/);
});
test('a voice note may last for hours; apps that know only ten minutes still accept it',async()=>{
 const wav=pcmWav(new Float32Array(16000)),clip=ms=>cleanObject({id:'o',pageId:'p',...createAudioObject({bytes:wav,mime:'audio/mp4',durationMs:ms,assetHash:'a'.repeat(64)})});
 const long=clip(3*3600_000+5*60_000+7000);assert.equal(long.durationMs,600_000);assert.equal(durationText(long.longMs),'3:05:07');assert.deepEqual(cleanObject(long),long);
 const short=clip(599_000);assert.equal(short.durationMs,599_000);assert.ok(!('longMs' in short));assert.equal(durationText(short.durationMs),'9:59');assert.throws(()=>cleanObject({...short,longMs:5}),/manifest/);
 // Longer than ten minutes it is kept as it was recorded, never turned into plain sound.
 const webm=Uint8Array.from([0x1a,0x45,0xdf,0xa3,...Array(40).fill(0)]),kept=await finalizeRecording([new Blob([webm])],'audio/webm;codecs=opus',3600_000);assert.deepEqual([kept.mime,kept.durationMs,kept.bytes.length],['audio/webm',3600_000,44]);
 assert.equal(recorderOptions({isTypeSupported:v=>v==='audio/mp4'}).audioBitsPerSecond,32000);
});
test('voice clips persist and sync as one private content-addressed asset',async()=>{
 const lib=await new Library({name:'voice-a'}).open(),other=await new Library({name:'voice-b'}).open(),bytes=pcmWav(new Float32Array(16000)),audio={bytes,mime:'audio/wav',durationMs:1000,assetHash:await sha256(bytes)};
 const map=new Map(),cloud={listConnections:async()=>[{provider:'google',accountId:'owner'}],listPrivate:async(p,prefix)=>[...map].filter(([path])=>path.startsWith(prefix)).map(([path,v])=>({path,hash:v.hash,size:v.bytes.length})),readPrivate:async(p,path)=>map.get(path)?.bytes,uploadPrivate:async(p,path,b)=>{const hash=await sha256(b);if(map.has(path))throw Error('duplicate');map.set(path,{hash,bytes:b});return {path,hash};}};
 const ink={pendingPages:async()=>[],mergeRemote:async()=>{}},a=new SyncEngine(lib,ink,{cloudAdapter:cloud}),b=new SyncEngine(other,ink,{cloudAdapter:cloud});
 const doc=await lib.createNotebook('Voice');await a.bindDoc(doc.id,'google');const updated=await lib.addObject(doc.id,doc.pages[0].id,createAudioObject(audio),{bytes});await a.sync('google');await b.sync('google');
 const remote=await other.get(doc.id),clip=remote.objects[0];assert.equal(clip.kind,'audio');assert.equal(clip.durationMs,1000);assert.deepEqual(await b.ensureAsset(doc.id,clip),bytes);assert.equal([...map.keys()].filter(k=>k.startsWith('a/')).length,1);
 assert.equal(updated.objects[0].assetSize,bytes.length);await a.sync('google');assert.equal([...map.keys()].filter(k=>k.startsWith('a/')).length,1);
});
test('automatic object placement avoids occupied boxes and detects page full',()=>{
 const first=findPlacement([], .78,.16),second=findPlacement([first],.75,.42),third=findPlacement([first,second],.78,.12);
 assert.ok(first.y+first.h<second.y);assert.ok(second.y+second.h<third.y);
 assert.equal(findPlacement([{x:0,y:0,w:1,h:1}],.3,.3),null);
 const left={x:.055,y:.055,w:.4,h:.8},right=findPlacement([left],.38,.2);assert.ok(right.x>left.x+left.w);assert.equal(right.y,.055);
});

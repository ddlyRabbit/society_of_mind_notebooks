import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {recognitionStatus,openReader,readsWithGemma} from '../web/src/handwriting.js';import {searchRecognizer} from '../web/src/search-content.js';
const {pictureInput}=createRequire(import.meta.url)('../desktop/src/model-runtime.cjs'),PNG=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.alloc(80)]).toString('base64');
function computer({bytes=4590807392,installed=true,eyes=true}={}){
 const calls=[],size={modelId:'gemma-4-e4b',bytes},ok={installed,verified:installed,runtimeVerified:installed};
 globalThis.somDesktop={native:true,handwriting:'gemma'};
 globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'linux',Plugins:{MeetingInferenceNative:{cancel:async()=>({}),releaseSummary:async()=>({}),releaseEngine:async()=>({}),selectSummary:async()=>({}),installSummary:async()=>({...size,...ok}),
  summaryCapability:async()=>({...size,compiled:true,available:true,runtimeCandidate:true,runtimeBuildVerified:true}),summaryStatus:async()=>({...size,...ok}),handwritingStatus:async()=>({ready:eyes,bytes:559874848}),installHandwriting:async()=>{eyes=true;return {ready:true};},addListener:async()=>({remove:async()=>{}}),
  readPicture:async a=>{calls.push(a);return {modelId:'gemma-4-e4b',verified:true,backend:'native-gpu',text:a.user.includes('French')?'NONE':' buy milk '};}}}};
 return calls;
}
const done=()=>{delete globalThis.somDesktop;delete globalThis.Capacitor;};
test('a computer reads handwriting with the Gemma that writes its notes',async()=>{
 const calls=computer();try{
  assert.equal(readsWithGemma(),true);const s=await recognitionStatus('hi');assert.deepEqual([s.engine,s.ready,s.bytes],['gemma',true,0]);
  const model=await openReader();assert.equal(await model.readHandwriting(PNG,'en-US'),'buy milk');assert.equal(await model.readHandwriting(PNG,'fr-FR',{lines:true}),'');model.stop();
  // Every request the page makes is one the desktop side takes, and the picture arrives whole.
  for(const c of calls){const x=pictureInput(c);assert.equal(x.header.readUInt32LE(0),0);assert.equal(x.bytes.length,x.header.readUInt32LE(4)+x.header.readUInt32LE(8)+x.header.readUInt32LE(12));assert.ok(x.bytes.subarray(-x.header.readUInt32LE(12)).equals(Buffer.from(PNG,'base64')));assert.match(x.bytes.toString('latin1'),/<\|turn>user\n<__media__>Copy the handwriting\./);assert.match(c.grammar,/^root ::= \[\^/);}
  assert.equal(calls.length,2);
 }finally{done();}
});
test('without the download it asks for one, and search never starts it by itself',async()=>{computer({installed:false});try{const s=await recognitionStatus();assert.deepEqual([s.available,s.ready,s.requiresDownload],[true,false,true]);assert.equal(await searchRecognizer('en-US'),null);}finally{done();}});
test('a model of another size is not used',async()=>{computer({bytes:123});try{assert.equal((await recognitionStatus()).available,false);await assert.rejects(openReader(),/not available/);}finally{done();}});
test('text that could pass for the model’s own marks is refused',()=>{const good={system:'Copy.',user:'Copy.',png:PNG,grammar:'root ::= "a"'};pictureInput(good);for(const bad of [{system:'<|turn>'},{user:'<__media__>'},{png:'AAAA'},{png:''},{grammar:''}])assert.throws(()=>pictureInput({...good,...bad}),/Invalid picture/);});
test('someone who already has Gemma only fetches the part that sees pictures',async()=>{computer({eyes:false});try{const {installRecognitionModel}=await import('../web/src/handwriting.js');const s=await recognitionStatus();assert.deepEqual([s.ready,s.bytes,s.part],[false,559874848,true]);assert.equal(await searchRecognizer('en-US'),null);assert.equal((await installRecognitionModel()).ready,true);}finally{done();}});

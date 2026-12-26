import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {choose,THRESHOLDS,VARIANTS,ENGINE} from '../web/trocr.mjs';import {ASSETS,modelReady,loadAssets,DOWNLOAD_SIZE} from '../web/trocr-assets.mjs';import {acceptedText,cleanReading} from '../web/src/page-cleanup.js';
const {HANDWRITING}=createRequire(import.meta.url)('../desktop/src/model-runtime.cjs');
test("same settings as Learn's main: three pen widths, use a sure reading, else the best above the floor",()=>{assert.deepEqual([...VARIANTS],[1,1.12,.88]);assert.deepEqual({...THRESHOLDS},{sure:.93,floor:.6});
 const r=(text,confidence)=>({text,confidence});assert.equal(choose([r('robot note',.7),r('robot notes',.8)]).text,'robot notes');assert.equal(choose([r('robot',.59)]).text,'');assert.equal(choose([r('robot',.6)]).accepted,true);});
test('desktop and browser use exactly the same model files',()=>{assert.deepEqual(ASSETS.map(a=>[a.name,a.size,a.sha,a.url]),Object.entries(HANDWRITING).map(([name,a])=>[name,a.bytes,a.sha,a.url]));assert.equal(DOWNLOAD_SIZE,262248639);});
test('page cleanup takes words, phrases and numbers in text, and leaves symbols and doubtful readings',()=>{const r=(text,confidence=.8)=>({text,confidence,engine:ENGINE,accepted:true}),g={strokes:[]};
 for(const t of ['robot notes','BUDGET','Day 12'])assert.equal(cleanReading(g,r(t)),t);for(const t of ['x = 2','12','#','a b'])assert.equal(cleanReading(g,r(t)),null);assert.equal(cleanReading(g,r('ok',.7)),null);assert.equal(acceptedText({text:'robot notes',confidence:.5}),null);});
test('desktop files come from the app, checked before use, and never without a request to download',async()=>{
 const small=[{name:'a',size:3,sha:'039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81',url:'x'}],calls=[];let bytes=new Uint8Array([1,2,3]);
 globalThis.somDesktop={native:true};globalThis.Capacitor={Plugins:{MeetingInferenceNative:{handwritingStatus:async()=>({ready:true}),addListener:async()=>({remove:async()=>{}}),readHandwritingFile:async a=>{calls.push(a.download);return bytes;}}}};
 try{assert.equal(await modelReady(),true);assert.deepEqual([...new Uint8Array((await loadAssets({assets:small})).a)],[1,2,3]);assert.deepEqual(calls,[false]);bytes=new Uint8Array([1,2,4]);await assert.rejects(loadAssets({assets:small}),/integrity/);}finally{delete globalThis.somDesktop;delete globalThis.Capacitor;}
});

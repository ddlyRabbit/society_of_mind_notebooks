import assert from 'node:assert/strict';
import test from 'node:test';
import {prepareRecognition, recognitionStatus, installRecognitionModel, recognizeHandwriting, HANDWRITING_FONT_FAMILY} from '../web/src/handwriting.js';
const stroke=(points,width=.004)=>({id:'abc',tool:'pen',color:'#111111',width,points:points.map(([x,y])=>({x,y,pressure:.5}))});
const letter=[stroke([[.2,.1],[.3,.3]]),stroke([[.25,.19],[.22,.28]])];
test('handwriting crop preserves geometric page ratio and order',()=>{
 const p=prepareRecognition(letter,{pageWidth:600,pageHeight:900});
 assert.equal(p.height,1600);assert.ok(p.width<1000);
 assert.equal(p.strokes.length,2);
 assert.ok(p.strokes[0].points[0].x<p.strokes[0].points[1].x);
 assert.ok(p.strokes[0].points[0].y<p.strokes[0].points[1].y);
 const a=p.strokes[0].points;
 assert.ok(Math.abs((a[1].x-a[0].x)/(a[1].y-a[0].y)-1/3)<1e-8);
 assert.ok(p.bounds.x<.2&&p.bounds.y<.1&&p.bounds.width>.1&&p.bounds.height>.2);
});
test('crop bounds point-only strokes at page boundaries',()=>{
 for (const point of [[0,0],[1,1]]) {
  const result=prepareRecognition([stroke([point])]);
  assert.ok(result.width>0&&result.height>0&&result.width<=1600&&result.height<=1600);
  assert.ok(result.bounds.x>=0&&result.bounds.y>=0&&result.bounds.x+result.bounds.width<=1+1e-9&&result.bounds.y+result.bounds.height<=1+1e-9);
 }
});
test('recognition rejects invalid or oversized vector input',()=>{
 assert.throws(()=>prepareRecognition([]),/handwriting first/);
 assert.throws(()=>prepareRecognition([stroke([[NaN,.2]])]),/Invalid handwriting points/);
 assert.throws(()=>prepareRecognition([stroke([[.1,2]])]),/Invalid handwriting points/);
 assert.throws(()=>prepareRecognition(new Array(1601).fill(letter[0])),/smaller area/);
 assert.throws(()=>prepareRecognition(letter,{pageWidth:50,pageHeight:5000}),/Invalid page size/);
});
test('without a phone the shared reader says so and never invents a result',async()=>{
 assert.deepEqual(await recognitionStatus('en-US'),{available:false,ready:false,requiresDownload:false,engine:'manual'});
 await assert.rejects(()=>recognizeHandwriting(letter),/unavailable/);
 await assert.rejects(()=>installRecognitionModel('en-US'),/unavailable/);
 assert.match(HANDWRITING_FONT_FAMILY,/Caveat/);
});
const PNG='iVBORw0KGgo';
/** A phone with a fake Gemma: what the app sends is real, the answers are not. */
async function phone(platform,answers,work,{installed=true}={}){
 const calls=[],row=ok=>({modelId:'gemma-4-e4b',bytes:3659530240,installed:ok,verified:ok,backend:ok?'gpu':null});let ready=installed;
 const api={probe:async()=>({available:true,modelId:'gemma-4-e4b',bytes:3659530240}),status:async()=>row(ready),install:async a=>{calls.push(['install',a]);ready=true;return row(true);},
  generate:async a=>{calls.push(['generate',a]);if(!ready)throw Error('Download Gemma 4 first.');return {...row(true),text:answers.shift()};},close:async a=>{calls.push(['close',a]);},addListener:async()=>({remove:async()=>{}})};
 const ctx=new Proxy({},{get:()=>()=>{},set:()=>true}),saved=[globalThis.Capacitor,globalThis.document];
 globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>platform,Plugins:{GemmaNative:api}};globalThis.document={createElement:()=>({getContext:()=>ctx,toDataURL:()=>'data:image/png;base64,'+PNG})};
 try{return await work(calls);}finally{[globalThis.Capacitor,globalThis.document]=saved;}
}
for(const platform of ['android','ios'])test('handwriting on '+platform+' is read by Gemma from the ink alone',()=>phone(platform,['Hello there'],async calls=>{
 const before=JSON.stringify(letter),result=await recognizeHandwriting(letter,{pageWidth:600,pageHeight:900,language:'hi'});await Promise.resolve();
 assert.equal(result.text,'Hello there');assert.equal(result.accepted,true);assert.equal(result.engine,'gemma');assert.equal(JSON.stringify(letter),before);
 const sent=calls.find(c=>c[0]==='generate')[1];assert.equal(sent.png,PNG);assert.match(sent.user,/Hindi/);assert.match(sent.system,/Do not correct/);
 assert.deepEqual(Object.keys(sent).sort(),['modelId','png','regex','session','system','user']);
 assert.equal(calls.at(-1)[0],'close');assert.equal(calls.some(c=>c[0]==='install'),false);
 await assert.rejects(()=>recognizeHandwriting(letter,{language:'not a tag'}),/Invalid handwriting language/);
}));
test('the model is downloaded only when asked for',()=>phone('android',['Hello'],async calls=>{
 const state=await recognitionStatus('en-US');assert.equal(state.ready,false);assert.equal(state.requiresDownload,true);assert.equal(state.bytes,3659530240);
 await assert.rejects(()=>recognizeHandwriting(letter),/Download Gemma 4 first/);assert.equal(calls.some(c=>c[0]==='install'),false);
 assert.equal((await installRecognitionModel('en-US')).ready,true);assert.equal(calls.filter(c=>c[0]==='install').length,1);assert.equal((await recognizeHandwriting(letter)).text,'Hello');
},{installed:false}));
test('a drawing or an unreadable line is not presented as text',()=>phone('ios',['NONE','  ','none.'],async()=>{
 for(let i=0;i<3;i++)await assert.rejects(()=>recognizeHandwriting(letter),/No handwriting was recognized/);
}));
test('native bridge wiring and bundled fonts are present',async()=>{
 const {readFileSync,statSync}=await import('node:fs');
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const android=read('android/app/src/main/java/co/societyofmind/notebooks/GemmaNative.java'),ios=read('ios/App/App/GemmaNative.swift');
 assert.match(android,/@CapacitorPlugin\(name="GemmaNative"\)/);
 for(const method of ['probe','status','install','generate','close']){assert.match(android,new RegExp('public void '+method+'\\('));assert.match(ios,new RegExp('@objc public func '+method+'\\('));}
 // One model, the same bytes, everywhere it is named.
 const {SMALL_PHONE_MODEL,PHONE_MODEL}=await import('../web/src/phone-gemma.js');
 for(const m of [PHONE_MODEL,SMALL_PHONE_MODEL])assert.match(android,new RegExp('new Model\\("'+m.id+'".*, ?'+m.bytes+'L'));assert.equal(ios.replaceAll('_','').includes('bytes: Int64 = '+PHONE_MODEL.bytes),true);
 const sha=/LARGE=new Model\(.*"([0-9a-f]{64})"/.exec(android)[1];assert.match(ios,new RegExp(sha));
 assert.match(read('android/app/src/main/java/co/societyofmind/notebooks/MainActivity.java'),/registerPlugin\(GemmaNative.class\)/);
 assert.match(read('ios/App/App/SceneDelegate.swift'),/registerPluginInstance\(GemmaNative\(\)\)/);
 assert.match(read('ios/App/App.xcodeproj/project.pbxproj'),/GemmaNative.swift in Sources/);
 // The old handwriting readers are gone from both phones.
 for(const f of ['android/app/build.gradle','android/app/src/main/java/co/societyofmind/notebooks/MainActivity.java','ios/App/App/SceneDelegate.swift','ios/App/App.xcodeproj/project.pbxproj'])assert.doesNotMatch(read(f),/mlkit:digital-ink|HandwritingNative/);
 assert.match(read('web/fonts/Caveat-OFL.txt'),/SIL OPEN FONT LICENSE/);
 for(const face of ['Caveat-Regular.ttf','Caveat-Bold.ttf'])assert.ok(statSync(new URL('../web/fonts/'+face,import.meta.url)).size>1000);
});

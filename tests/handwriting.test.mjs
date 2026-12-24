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
test('no browser recognition implies clear fallback, never simulated results',async()=>{
 assert.deepEqual(await recognitionStatus('en-US',null),{available:false,ready:false,requiresDownload:false,engine:'manual'});
 await assert.rejects(()=>recognizeHandwriting(letter,{bridge:null}),/unavailable/);
 await assert.rejects(()=>installRecognitionModel('en-US',null),/unavailable/);
 assert.match(HANDWRITING_FONT_FAMILY,/Caveat/);
});
test('model install is explicit, recognition does not auto-download',async()=>{
 let ready=false,installCount=0,recognitionCount=0;
 const bridge={status:async()=>({available:true,ready,requiresDownload:!ready,engine:'android-digital-ink'}),installModel:async()=>{installCount++;ready=true},recognizeInk:async()=>{recognitionCount++;return {candidates:['Hello','Halo','Hello']}}};
 await assert.rejects(()=>recognizeHandwriting(letter,{bridge}),/Install/);
 assert.equal(installCount,0);assert.equal(recognitionCount,0);
 assert.equal((await installRecognitionModel('en-US',bridge)).ready,true);
 const result=await recognizeHandwriting(letter,{bridge});
 assert.deepEqual(result.candidates,['Hello','Halo']);
 assert.equal(result.text,'Hello');
 assert.equal(installCount,1);assert.equal(recognitionCount,1);
});
test('recognition submits bounded vectors and never mutates the source',async()=>{
 const before=JSON.stringify(letter);let args;
 const bridge={status:async()=>({available:true,ready:true,engine:'android-digital-ink'}),recognizeInk:async(a)=>{args=a;return {candidates:['test']}}};
 await recognizeHandwriting(letter,{bridge,pageWidth:600,pageHeight:900});
 assert.equal(JSON.stringify(letter),before);
 assert.deepEqual(Object.keys(args).sort(),['language','strokes']);
 assert.equal(args.strokes.length,2);assert.ok(args.strokes[0].every(p=>p.x>=0&&p.x<=1600&&p.y>=0&&p.y<=1600));
 assert.equal(Object.hasOwn(args.strokes[0][0],'pressure'),false);
 await assert.rejects(()=>recognizeHandwriting(letter,{bridge,language:'not a tag'}),/Invalid handwriting language/);
});
test('empty recognition is not presented as successful transcription',async()=>{
 const bridge={status:async()=>({available:true,ready:true,engine:'android-digital-ink'}),recognizeInk:async()=>({candidates:[]})};
 await assert.rejects(()=>recognizeHandwriting(letter,{bridge}),/No handwriting was recognized/);
});
test('native bridge wiring and bundled fonts are present',async()=>{
 const {readFileSync,statSync}=await import('node:fs');
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const android=read('android/app/src/main/java/co/societyofmind/notebooks/HandwritingNative.java');
 const ios=read('ios/App/App/HandwritingNative.swift');
 assert.match(android,/@CapacitorPlugin\(name = "HandwritingNative"\)/);
 for(const method of ['status','installModel','recognizeInk'])assert.match(android,new RegExp('public void '+method+'\\('));
 for(const method of ['status','installModel','recognizeImage'])assert.match(ios,new RegExp('name: "'+method+'"'));
 assert.match(read('android/app/build.gradle'),/com.google.mlkit:digital-ink-recognition:19.0.0/);
 assert.match(read('android/app/src/main/java/co/societyofmind/notebooks/MainActivity.java'),/registerPlugin\(HandwritingNative.class\)/);
 assert.match(read('ios/App/App/SceneDelegate.swift'),/registerPluginInstance\(HandwritingNative\(\)\)/);
 assert.match(read('ios/App/App.xcodeproj/project.pbxproj'),/HandwritingNative.swift in Sources/);
 assert.match(ios,/VNImageRequestHandler/);
 assert.match(read('web/fonts/Caveat-OFL.txt'),/SIL OPEN FONT LICENSE/);
 for(const face of ['Caveat-Regular.ttf','Caveat-Bold.ttf'])assert.ok(statSync(new URL('../web/fonts/'+face,import.meta.url)).size>1000);
});

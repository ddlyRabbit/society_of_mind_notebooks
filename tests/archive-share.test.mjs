import test from 'node:test';
import assert from 'node:assert/strict';
import {shareOutput,exportResultMessage} from '../web/src/share-output.js';
const bytes=new Uint8Array(2*1024*1024+31);bytes.set([0x50,0x4b,3,4]);
test('editable archive native save/share stages bounded chunks, exact MIME and bytes, release after cancel',async()=>{
 const own={};own.parent=own;globalThis.window=own;
 for(const mode of ['save','share']){
  let stored=null,created=0,choosers=0,releases=0,discards=0,savedScope;
  globalThis.Capacitor={Plugins:{WorkspaceNative:{
   createTransfer:async({name,size})=>{assert.equal(name,'private.somnb');assert.equal(size,bytes.length);stored=new Uint8Array(size);created++;return {token:'fixture'}},
   writeChunk:async({token,offset,base64})=>{assert.equal(token,'fixture');const b=Buffer.from(base64,'base64');assert.ok(b.length<=1024*1024);stored.set(b,offset)},
   prepareTransferExport:async({token,name,mimeType,scope})=>{assert.equal(token,'fixture');assert.equal(name,'private.somnb');assert.equal(mimeType,'application/zip');assert.deepEqual(stored,bytes);savedScope=scope;return {token:'prepared'}},
   presentTransferExport:async({token,scope,mode:requested})=>{choosers++;assert.equal(token,'prepared');assert.equal(scope,savedScope);assert.equal(requested,mode);return {cancelled:true}},
   discardTransferExport:async({token,scope})=>{assert.equal(token,'prepared');assert.equal(scope,savedScope);discards++},
   releaseTransfer:async()=>{releases++}
  }}};
  const result=await shareOutput(bytes,{name:'private.somnb',mime:'application/zip',mode});assert.deepEqual([created,choosers,releases,discards],[1,1,1,1]);assert.equal(result.cancelled,true);assert.match(exportResultMessage(result),/cancelled/i);
 }
});
test('relock during native chunk staging closes transfer, no chooser',async()=>{
 let allowed=true,chooser=0,released=0,write=0;
 globalThis.Capacitor={Plugins:{WorkspaceNative:{
 createTransfer:async()=>({token:'fixture'}),writeChunk:async()=>{write++;allowed=false},prepareTransferExport:async()=>({token:'prepared'}),presentTransferExport:async()=>{chooser++;return {presented:true}},discardTransferExport:async()=>{},releaseTransfer:async()=>{released++}
 }}};
 await assert.rejects(shareOutput(bytes,{name:'private.somnb',mime:'application/zip',mode:'share',authorize:async()=>{if(!allowed)throw Error('Locked');}}),/Locked/);
 assert.equal(write,1);assert.equal(chooser,0);assert.equal(released,1);
});
test('same-origin Learn host must receive live authorize and cancellation and never reach chooser after relock',async()=>{
 let allowed=true,steps=0,chosen=0,released=0;
 const host={location:{origin:'https://learn.societyofmind.co'},tabletExportFile:async(file,{share,signal,authorize})=>{
  assert.equal(share,true);assert.ok(signal instanceof AbortSignal);assert.equal(typeof authorize,'function');
  try{await authorize();steps++;allowed=false;await authorize();chosen++;return {presented:true};}finally{released++;}
 }};
 globalThis.location={origin:'https://learn.societyofmind.co'};globalThis.window={parent:host};globalThis.Capacitor=undefined;
 const controller=new AbortController();
 await assert.rejects(shareOutput(bytes,{name:'private.somnb',mime:'application/zip',mode:'share',signal:controller.signal,authorize:async()=>{if(!allowed)throw Error('Locked');}}),/Locked/);
 assert.deepEqual([steps,chosen,released],[1,0,1]);
});

test('permission changes during native preparation cannot open a chooser, all stages released, subsequent valid export succeeds',async()=>{
 let allowed=true,hold=true,chooser=0,discards=0,releases=0,scope;
 const own={};own.parent=own;globalThis.window=own;
 globalThis.Capacitor={Plugins:{WorkspaceNative:{
 createTransfer:async()=>({token:'fixture'}),writeChunk:async()=>{},
 prepareTransferExport:async v=>{scope=v.scope;assert.ok(scope);if(hold)allowed=false;return {token:'prepared'}},
 presentTransferExport:async v=>{assert.equal(v.scope,scope);chooser++;return {presented:true}},
 discardTransferExport:async v=>{assert.equal(v.scope,scope);discards++},releaseTransfer:async()=>{releases++}
 }}};
 const options={name:'private.somnb',mime:'application/zip',mode:'share',authorize:async()=>{if(!allowed)throw Error('Locked');}};
 await assert.rejects(shareOutput(bytes,options),/Locked/);assert.deepEqual([chooser,discards,releases],[0,1,1]);
 hold=false;allowed=true;assert.equal((await shareOutput(bytes,options)).presented,true);assert.deepEqual([chooser,discards,releases],[1,2,2]);
});
test('legacy native export cannot fall back to unguarded chooser',async()=>{
 let called=0;globalThis.Capacitor={Plugins:{WorkspaceNative:{createTransfer:async()=>{called++},shareTransfer:async()=>{called++}}}};
 await assert.rejects(shareOutput(bytes,{name:'private.somnb',mime:'application/zip',mode:'share'}),/Update the app/);assert.equal(called,0);
});

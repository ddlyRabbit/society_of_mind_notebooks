'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{EventEmitter}=require('node:events');
const {WindowPlace}=require('../src/window-place.cjs'),screen={getAllDisplays:()=>[{workArea:{x:0,y:0,width:1920,height:1080}}]};
test('the window comes back as it was left, and in its usual size where that place is gone',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'som-window-'));try{
  const place=()=>new WindowPlace({screen,dir}),window=(bounds,max=false)=>Object.assign(new EventEmitter(),{max:0,isDestroyed:()=>false,isMinimized:()=>false,isMaximized:()=>max,getNormalBounds:()=>bounds,maximize(){this.max++;}});
  assert.deepEqual(place().options(),{},'the first start');
  let w=window({x:40,y:50,width:1100,height:780});const a=place();a.options();a.attach(w);w.emit('close');assert.equal(w.max,0);assert.deepEqual(place().options(),{x:40,y:50,width:1100,height:780});
  w=window({x:40,y:50,width:1100,height:780},true);const b=place();b.options();b.attach(w);w.emit('close');const c=place();c.options();const next=window({});c.attach(next);assert.equal(next.max,0);next.emit('show');assert.equal(next.max,1,'a window that filled the screen does so again');
  fs.writeFileSync(path.join(dir,'window-v1.json'),JSON.stringify({x:5000,y:50,width:1100,height:780}));assert.deepEqual(place().options(),{},'that screen is not connected any more');
  fs.writeFileSync(path.join(dir,'window-v1.json'),'not json');assert.deepEqual(place().options(),{});
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

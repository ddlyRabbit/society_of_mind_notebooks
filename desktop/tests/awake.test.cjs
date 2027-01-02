'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{Awake}=require('../src/awake.cjs');
test('Ubuntu and Windows stay awake while something is recorded, written or downloaded, and no longer',async()=>{
 const held=[];let jobs=0,answer=true;const powerSaveBlocker={start:kind=>{assert.equal(kind,'prevent-app-suspension');held.push(1);return 7;},stop:id=>{assert.equal(id,7);held.pop();}},a=new Awake({powerSaveBlocker,jobs:()=>jobs}),win={isDestroyed:()=>false,webContents:{executeJavaScript:async()=>answer}};
 await a.look(win);await a.look(win);assert.equal(held.length,1);answer=false;await a.look(win);assert.equal(held.length,0);
 jobs=1;await a.look(win);assert.equal(held.length,1);jobs=0;await a.look(win);assert.equal(held.length,0);
 a.progress({loaded:1,total:10});assert.equal(held.length,1);a.progress({loaded:10,total:10});assert.equal(held.length,0);
 // A page that does not answer is not asked twice at once.
 let asked=0;const slow={isDestroyed:()=>false,webContents:{executeJavaScript:()=>{asked++;return new Promise(()=>{});}}};void a.look(slow);void a.look(slow);assert.equal(asked,1);
});

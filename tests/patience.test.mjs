import test from 'node:test';import assert from 'node:assert/strict';import {patience} from '../web/src/patience.js';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test('an ordinary timer on every other platform',async()=>{for(const platform of ['android','macos','windows','linux','web']){let over=0;patience(20,()=>over++,{cap:{getPlatform:()=>platform},doc:{hidden:true}});await wait(45);assert.equal(over,1,platform);}let over=0;patience(10,()=>over++,{cap:undefined})();await wait(25);assert.equal(over,0,'stopped');});
test('on iPhone and iPad only the time on the screen counts',async()=>{
 let over=0,time=0;const doc={hidden:false},stop=patience(100,()=>over++,{cap:{getPlatform:()=>'ios'},doc,now:()=>time,step:5}),step=async(ms,n=1)=>{for(let i=0;i<n;i++){time+=ms;await wait(8);}};
 await step(5,4);assert.equal(over,0);doc.hidden=true;await step(1000,3);assert.equal(over,0,'hidden');doc.hidden=false;await step(3600000);assert.equal(over,0,'an hour asleep is one step');
 for(let i=0;i<40&&!over;i++)await step(5);assert.equal(over,1);await step(5,3);assert.equal(over,1,'once');stop();
});

import test from 'node:test';import assert from 'node:assert/strict';
import {stayAwake} from '../web/src/stay-awake.js';
const phone=calls=>({getPlatform:()=>'android',Plugins:{GemmaNative:{keepAwake:async({on})=>{calls.push(on);}}}});
test('the screen stays on until the last piece of work ends',async()=>{
 const calls=[],cap=phone(calls);let end;const long=stayAwake(()=>new Promise(r=>end=r),cap);
 assert.equal(await stayAwake(async()=>7,cap),7);assert.deepEqual(calls,[true]);end();await long;assert.deepEqual(calls,[true,false]);
});
test('failed work lets the screen go off again, and a computer is left alone',async()=>{
 const calls=[];await assert.rejects(stayAwake(async()=>{throw Error('no');},phone(calls)),/no/);assert.deepEqual(calls,[true,false]);
 assert.equal(await stayAwake(async()=>1,undefined),1);assert.equal(await stayAwake(async()=>1,{getPlatform:()=>'android',Plugins:{}}),1);
});

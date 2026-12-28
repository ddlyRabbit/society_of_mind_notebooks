import test from 'node:test';import assert from 'node:assert/strict';import {EditOrder} from '../web/src/edit-order.js';
test('undo follows the order things were made, a group comes back whole, and pages stay apart',async()=>{
 const ink={addStroke:async()=>({id:1}),addStrokes:async(d,p,s)=>s,erase:async(d,p,i)=>i,replaceStrokes:async()=>[]},states=new Map(),history={_state:(d,p)=>{const k=d+p;if(!states.has(k))states.set(k,{past:[]});return states.get(k);},record(d,p,a,b){if(a!==b)this._state(d,p).past.push({});}},e=new EditOrder({ink,history}),seen=[],go=(redo=false,page='p')=>e.step(redo,['d','ink-d'],page,async k=>{seen.push(k);});
 await ink.addStroke('ink-d','p',{});history.record('d','p',null,1);history.record('d','p',2,2);await ink.replaceStrokes('ink-d','p',[]);await ink.addStroke('ink-d','q',{});await e.together(async()=>{history.record('d','p',null,2);history.record('d','p',null,3);await ink.erase('ink-d','p',['a']);});
 assert.equal(await go(),true);assert.deepEqual(seen.splice(0),['ink','object','object']);await go();await go();assert.deepEqual(seen.splice(0),['object','ink']);assert.equal(await go(),false);await go(false,'q');assert.deepEqual(seen.splice(0),['ink']);
 await go(true);await go(true);await go(true);assert.deepEqual(seen.splice(0),['ink','object','object','object','ink']);await go();seen.length=0;await ink.addStroke('ink-d','p',{});assert.equal(await go(true),false,'a new change ends redo');});

test('a step that reached the next page comes back whole, and never past a later change there',async()=>{
 const ink={addStroke:async()=>({id:1}),addStrokes:async(d,p,s)=>s,erase:async(d,p,i)=>i,replaceStrokes:async()=>[]},states=new Map(),history={_state:(d,p)=>{const k=d+p;if(!states.has(k))states.set(k,{past:[]});return states.get(k);},record(d,p){this._state(d,p).past.push({});}},e=new EditOrder({ink,history}),seen=[],go=(redo=false,page='p')=>e.step(redo,['d','ink-d'],page,async(k,at)=>{seen.push((k.addedPage||k)+' '+at);});
 await e.together(async()=>{e.note({addedPage:'new'},'d','p');history.record('d','p');history.record('d','q');await ink.addStrokes('ink-d','q',[1]);await ink.erase('ink-d','p',[1]);});
 assert.equal(await go(),true);assert.deepEqual(seen.splice(0),['ink p','ink q','object q','object p','new p']);
 await go(true);assert.deepEqual(seen.splice(0),['new p','object p','object q','ink q','ink p']);
 await ink.addStroke('ink-d','q',{});await assert.rejects(go(),/later change/);assert.deepEqual(seen,[]);
 await go(false,'q');seen.length=0;await go();assert.equal(seen.splice(0).length,5);
 await ink.addStroke('ink-d','q',{});assert.equal(await go(true),false,'a change on either page ends redo');
});

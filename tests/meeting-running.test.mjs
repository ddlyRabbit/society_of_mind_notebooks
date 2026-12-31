// A crash while recording: what the recorder had given so far is there again, once, and nothing that was finished is touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {RunningPieces} from '../web/src/meeting-running.js';
import {MeetingStorage} from '../web/src/meeting-storage.js';
const scope='a'.repeat(64),id='11111111-1111-4111-8111-111111111111',wait=async()=>{},duration=async()=>4000,WEBM=[0x1a,0x45,0xdf,0xa3];
const part=(bytes)=>new Blob([Uint8Array.from(bytes)]),meta=(index,n,more={})=>({index,part:n,startMs:index*14750,mime:'audio/webm',...more});
const fresh=()=>new RunningPieces(new (globalThis.indexedDB.constructor)());
test('the seconds of an unfinished piece become one piece',async()=>{const r=fresh();for(let n=0;n<4;n++)await r.keep(scope,id,meta(2,n),part(n?[n,n,n,n,n,n,n,n]:[...WEBM,0,0,0,0,0,0,0,0]));
 const [one,...more]=await r.take(scope,id,{wait,duration});assert.equal(more.length,0);assert.equal(one.row.index,2);assert.equal(one.row.startMs,29500);assert.equal(one.row.durationMs,4000);assert.equal(one.bytes.length,36);assert.deepEqual([...one.bytes.slice(12,14)],[1,1]);
 const s=new MeetingStorage();await s.put(scope,id,one.row,one.bytes);assert.equal((await s.list(scope,id)).length,1);await r.drop(scope,id);assert.deepEqual(await r.take(scope,id,{wait,duration}),[]);});
test('a finished piece goes, the one after it stays; another recording is not touched',async()=>{const r=fresh(),other='22222222-2222-4222-8222-222222222222',head=part([...WEBM,...Array(20).fill(1)]);await r.keep(scope,id,meta(1,0),head);await r.keep(scope,id,meta(10,0),head);await r.keep(scope,other,meta(1,0),head);await r.drop(scope,id,1);assert.deepEqual((await r.take(scope,id,{wait,duration})).map(p=>p.row.index),[10]);assert.equal((await r.take(scope,other,{wait,duration})).length,1);});
test('while another window still records it, it is left alone',async()=>{const r=fresh(),head=part([...WEBM,...Array(20).fill(1)]);await r.keep(scope,id,meta(0,0),head);assert.equal(await r.take(scope,id,{duration,wait:async()=>{await new Promise(k=>setTimeout(k,5));await r.keep(scope,id,meta(0,1),head);}}),null);});
test('what cannot be played, or misses its beginning, is not made a part of it',async()=>{const r=fresh();await r.keep(scope,id,meta(0,1),part([1,2,3]));await r.keep(scope,id,meta(1,0),part([1,2,3,4,5,6,7,8,9,10,11,12,13]));await r.keep(scope,id,meta(2,0),part([...WEBM,...Array(20).fill(1)]));assert.deepEqual((await r.take(scope,id,{wait,duration:async()=>{throw Error('no');}})),[]);assert.deepEqual((await r.take(scope,id,{wait,duration})).map(p=>p.row.index),[2]);});
test('both sources of an online meeting',async()=>{const r=fresh(),head=part([...WEBM,...Array(20).fill(1)]);await r.keep(scope,id,meta(4,0,{source:'microphone'}),head);await r.keep(scope,id,meta(5,0,{source:'remote'}),head);assert.deepEqual((await r.take(scope,id,{wait,duration})).map(p=>[p.row.index,p.row.source]),[[4,'microphone'],[5,'remote']]);});

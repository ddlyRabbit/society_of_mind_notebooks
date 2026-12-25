import test from 'node:test';
import assert from 'node:assert/strict';
import { elapsed,transitionTimer,makeTask,moveTaskOrder,newTimeEntry,editCompletedEntry,parseDuration,formatDuration,normalizeDate,installationId } from '../web/src/tracker-section.js';
const t=Date.UTC(2026,11,25,8);
test('elapsed time spans reload/background and pause excludes idle time',()=>{
 let e=newTimeEntry({title:'Learning',origin:'a'},t);
 assert.equal(elapsed(e,t+90000),90000);
 e=transitionTimer(e,'pause','a',t+90000);
 assert.equal(elapsed(e,t+3600000),90000);
 e=JSON.parse(JSON.stringify(e));
 assert.equal(e.status,'paused');
 e=transitionTimer(e,'resume','a',t+3600000);
 e=transitionTimer(e,'stop','a',t+3660000);
 assert.equal(e.elapsedMs,150000);
 assert.equal(elapsed(e,t+99999999),150000);
 assert.throws(()=>transitionTimer(e,'stop','a',t+4000000),/already finished/);
});
test('different devices may run independent timers; cannot control remote session',()=>{
 const a=newTimeEntry({title:'A',origin:'a'},t);
 const b=newTimeEntry({title:'B',origin:'b'},t+30000);
 assert.throws(()=>transitionTimer(a,'pause','b',t+45000),/another device/);
 assert.equal(elapsed(a,t+60000)+elapsed(b,t+60000),90000);
 assert.equal(transitionTimer(b,'stop','b',t+60000).elapsedMs,30000);
 assert.equal(transitionTimer(a,'stop','a',t+120000).elapsedMs,120000);
});
test('clock changes are bounded and do not produce negative times',()=>{
 const e=newTimeEntry({title:'A',origin:'a'},t);
 assert.equal(elapsed(e,t-10000),0);
 assert.equal(elapsed({...e,elapsedMs:5000},t-10000),5000);
 assert.equal(elapsed(e,t+1e15),365*86400000);
});
test('manual durations and dates are strict, completed entries can be edited',()=>{
 assert.equal(parseDuration('1:02:03'),3723000);assert.equal(formatDuration(3723999),'1:02:03');
 for(const invalid of ['1:60:00','00:00:00','-1:00:00','1:30','8761:00:00'])assert.throws(()=>parseDuration(invalid));
 assert.throws(()=>normalizeDate('2026-02-30'));
 assert.equal(normalizeDate('2028-02-29'),'2028-02-29');
 const e=newTimeEntry({title:'Study',origin:'a',manualMs:1000,date:'2026-12-25'},t);
 const f=editCompletedEntry(e,{title:'Study 2',notes:'Note',recordDate:'2026-12-24',duration:'2:00:00'},t+100);
 assert.equal(f.elapsedMs,7200000);assert.equal(f.recordDate,'2026-12-24');assert.equal(f.origin,'a');assert.equal(f.createdAt,t);
 assert.throws(()=>editCompletedEntry({...e,status:'running'},{title:'x'},t));
 const short={...e,elapsedMs:123};
 assert.equal(editCompletedEntry(short,{title:'Rename',notes:'',recordDate:'2026-12-25',duration:'0:00:00'},t+200).elapsedMs,123);
 assert.equal(editCompletedEntry({...e,elapsedMs:1999},{title:'Rename',recordDate:'2026-12-25',duration:'0:00:01'},t+200).elapsedMs,1999);
});
test('tasks validate titles/dates, stable rank moved with one record',()=>{
 const rows=['a','b','c'].map((name,i)=>[name,makeTask({title:name,dueDate:'2026-12-25',order:(i+1)*1024},t)]);
 assert.equal(moveTaskOrder(rows,'b',-1),0);
 assert.equal(moveTaskOrder(rows,'a',1),2560);
 assert.equal(moveTaskOrder(rows,'c',1),null);
 assert.throws(()=>makeTask({title:'  '},t));
 assert.throws(()=>makeTask({title:'A',dueDate:'2026-02-30'},t));
 assert.equal(makeTask({title:'<script>alert(1)</script>'},t).title,'<script>alert(1)</script>');
});
test('installation identifier survives reload without credentials',()=>{
 const map=new Map(),fake={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 const a=installationId(fake),b=installationId(fake);
 assert.equal(a,b);assert.equal(map.size,1);assert.match(a,/^[-a-f0-9]{32,36}$/i);
 assert.throws(()=>installationId(null));
});

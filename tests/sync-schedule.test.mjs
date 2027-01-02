// What the button in the corner says, and that no change is ever left waiting.
import test from 'node:test';
import assert from 'node:assert/strict';
import {SyncSchedule,needsSignIn,SYNCING,SYNCED,LOCAL,FAILED,SIGN_IN} from '../web/src/sync-schedule.js';
const flush=()=>new Promise(r=>setImmediate(r));
function rig(){
 let t=0,n=0;const timers=new Map(),r={said:[],syncs:0,stop:null,busy:false,linked:true,told:[],answer:async()=>({})};
 r.s=new SyncSchedule({sync:()=>{r.syncs++;return r.answer();},show:(l,why)=>r.said.push(why?l+': '+why:l),stop:()=>r.stop,busy:()=>r.busy,linked:()=>r.linked,tell:m=>r.told.push(m),later:(fn,ms)=>{timers.set(++n,{fn,at:t+ms});return n;},now:()=>t,cancel:id=>timers.delete(id)});
 r.wait=async ms=>{const end=t+ms;for(;;){const next=[...timers].filter(([,x])=>x.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;timers.delete(next[0]);t=next[1].at;next[1].fn();await flush();}t=end;await flush();};
 r.ready=async()=>{r.s.ask({now:true});await r.wait(10);await r.wait(31000);r.said.length=0;r.syncs=0;};return r;
}
const pass=()=>{throw Error('Reconnect Google Drive in Storage connections. Unsynced work remains on this device.');};
test('coming back to the window with nothing changed looks for news and says nothing new',async()=>{
 const r=rig();await r.ready();for(let i=0;i<5;i++){r.s.ask({now:true,quiet:true});await r.wait(60000);}assert.equal(r.syncs,5);assert.deepEqual([...new Set(r.said)],[SYNCED]);
});
test('writing says Syncing, once done Synced',async()=>{
 const r=rig();await r.ready();for(let i=0;i<20;i++){r.s.ask();await r.wait(500);}await r.wait(3000);assert.equal(r.syncs,1);assert.deepEqual([...new Set(r.said)],[SYNCING,SYNCED]);assert.equal(r.s.label,SYNCED);
});
test('a pause that falls in the middle of a stroke is not forgotten',async()=>{
 const r=rig();await r.ready();r.s.ask();r.busy=true;await r.wait(5000);assert.equal(r.syncs,0);r.busy=false;await r.wait(500);assert.equal(r.syncs,1);assert.equal(r.s.label,SYNCED);
});
test('a change made during a sync is sent by another one before it says Synced',async()=>{
 const r=rig();await r.ready();let end;r.answer=()=>new Promise(ok=>end=()=>ok({}));r.s.ask();await r.wait(1800);assert.equal(r.syncs,1);
 r.s.ask();await r.wait(2500);assert.equal(r.syncs,1,'one at a time');end();await flush();await flush();assert.equal(r.s.label,SYNCING);await r.wait(10);assert.equal(r.syncs,2);end();await flush();await flush();assert.equal(r.s.label,SYNCED);
});
test('one lost connection is tried again; a second one is said, with its reason, until a sync works',async()=>{
 const r=rig();await r.ready();let fails=1;r.answer=async()=>fails-->0?{error:Error('Failed to fetch')}:{};
 r.s.ask({now:true,quiet:true});await r.wait(3100);assert.equal(r.syncs,2);assert(!r.said.some(x=>x.startsWith(FAILED)));assert.equal(r.s.label,SYNCED);
 r.said.length=0;fails=1e9;r.s.ask({now:true,quiet:true});await r.wait(3100);assert.equal(r.s.label,FAILED);assert(r.said.includes(FAILED+': Failed to fetch'));
 const from=r.said.length;r.s.ask();await r.wait(2000);r.s.ask({now:true,quiet:true});await r.wait(20000);assert.deepEqual([...new Set(r.said.slice(from))],[FAILED+': Failed to fetch'],'writing or coming back does not hide it');
 r.s.ask({now:true,asked:true});await r.wait(10);assert.deepEqual(r.told,['Failed to fetch'],'pressing it says why');fails=0;r.s.ask({now:true,quiet:true});await r.wait(10);assert.equal(r.s.label,SYNCED);
});
test('a sign-in that ran out says so at once, and stays until someone signs in',async()=>{
 const r=rig();await r.ready();r.answer=pass;r.s.ask({now:true,quiet:true});await r.wait(10);assert.equal(r.s.label,SIGN_IN);r.s.ask();await r.wait(5000);assert.equal(r.s.label,SIGN_IN);
 r.answer=async()=>({});r.s.ask({now:true});await r.wait(10);assert.equal(r.s.label,SYNCED);
});
test('offline, paused, and a notebook that lives only here',async()=>{
 const r=rig();await r.ready();r.stop='Offline';r.s.ask();await r.wait(5000);assert.equal(r.syncs,0);assert.equal(r.s.label,'Offline');r.stop=null;r.s.ask({now:true,quiet:true});await r.wait(10);assert.equal(r.s.label,SYNCED);
 let end;r.answer=()=>new Promise(ok=>end=ok);r.s.ask({now:true});await r.wait(10);r.stop='Sync paused';end({error:Error('stopped')});await flush();await flush();assert.equal(r.s.label,'Sync paused');
 const l=rig();l.linked=false;l.answer=async()=>({local:true});l.s.ask();await l.wait(3000);assert.deepEqual([...new Set(l.said)],[LOCAL]);
});
test('which faults need a person to sign in',()=>{
 for(const m of ['Reconnect Google Drive in Storage connections. Unsynced work remains on this device.','OneDrive session expired; reconnect to continue sync.','Google sign-in expired. Sign in again.','Connect your cloud account first','Google Drive access was not granted.'])assert(needsSignIn(Error(m)),m);
 assert(needsSignIn(Object.assign(Error('Cloud request failed (401)'),{status:401})));for(const m of ['Failed to fetch','Cloud request failed (403, userRateLimitExceeded)','Private cloud file failed integrity check','Conflicting metadata event','Cloud network request failed. Check your connection and retry.'])assert(!needsSignIn(Error(m)),m);
});
test('whoever keeps writing is sent about every half minute, or as soon as they rest, and a single change at once',async()=>{
 const r=rig();await r.ready();r.s.ask();await r.wait(1900);assert.equal(r.syncs,1,'the first change after a quiet while goes after a short pause');
 // Words with short breaths and a longer think, for three minutes.
 for(let i=0;i<60;i++){r.s.ask();await r.wait(i%6===5?4000:2800);}assert.ok(r.syncs>=6&&r.syncs<=8,'three minutes of writing: '+(r.syncs-1)+' more');
 const n=r.syncs;await r.wait(8100);assert.ok(r.syncs<=n+1);assert.equal(r.s.label,SYNCED,'after eight seconds of rest everything is there');
 // Without any pause at all it still goes, half a minute after the first change that waits.
 await r.wait(40000);r.syncs=0;for(let i=0;i<70;i++){r.s.ask();await r.wait(1000);}assert.ok(r.syncs>=1&&r.syncs<=3,'never put off for ever: '+r.syncs);
});
test('leaving the window sends what waits, and nothing when nothing waits',async()=>{
 const r=rig();await r.ready();r.s.ask();await r.wait(2000);r.s.ask();await r.wait(1000);assert.equal(r.syncs,1);r.s.hurry();await r.wait(10);assert.equal(r.syncs,2);r.s.hurry();await r.wait(5000);assert.equal(r.syncs,2);
});
test('a missing PDF is reported separately until its original arrives',async()=>{
 const r=rig();r.answer=async()=>({pendingPdfs:1});
 r.s.ask({asked:true,now:true});await r.wait(100);
 assert.equal(r.s.label,'Waiting for PDF');assert.match(r.told[0],/Other notebooks/);
 r.answer=async()=>({});r.s.ask({quiet:true,now:true});await r.wait(100);
 assert.equal(r.s.label,SYNCED);
});

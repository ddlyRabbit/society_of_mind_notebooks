import test from 'node:test';import assert from 'node:assert/strict';
import {createKeepGoing,worksHidden} from '../web/src/keep-going.js';
const phone=(platform='android')=>{const calls=[],ticks=[];let away=false;const cap={isNativePlatform:()=>true,getPlatform:()=>platform,Plugins:{WorkNative:{keep:async a=>{calls.push(['keep',a.title,a.done,a.total]);return {background:true};},rest:async a=>{calls.push(['rest',a.more]);}}}};
 return {calls,ticks,cap,hide:x=>{away=x;},going:createKeepGoing({cap:()=>cap,hidden:()=>away,every:f=>{ticks.push(f);return f;},stop:()=>{}})};};
const say=(t,detail)=>t.dispatchEvent(Object.assign(new Event('som-meeting-processing'),{detail}));
test('Android is told what a meeting needs, from the first one until the last one is done',()=>{
 const p=phone(),t=new EventTarget();let left=2;p.going.follow(t,()=>left);
 say(t,{active:false,queued:1,stage:'queued'});say(t,{active:true,queued:1,stage:'Checking Meeting AI'});say(t,{active:true,queued:1,stage:'Transcribing locally',completed:0,total:8});say(t,{active:true,queued:1,stage:'queued'});say(t,{active:true,queued:1,stage:'Transcribing locally',completed:4,total:8});
 say(t,{active:true,queued:1,stage:'Writing summary'});say(t,{active:true,queued:1,stage:'Complete'});assert.ok(!p.calls.some(c=>c[0]==='rest'));
 // Between two meetings nothing stops: it could not be started again with the app away.
 say(t,{active:false,queued:1,stage:'idle'});assert.ok(!p.calls.some(c=>c[0]==='rest'));p.hide(true);say(t,{active:false,queued:0,stage:'idle'});
 assert.deepEqual(p.calls,[['keep','Making notes',0,0],['keep','Transcribing meeting',0,100],['keep','Transcribing meeting',50,100],['keep','Writing summary',0,0],['rest',false]]);
});
test('once a minute the phone hears that the work goes on, and work that is gone holds nothing',()=>{
 const p=phone(),t=new EventTarget();let left=1;p.going.follow(t,()=>left);say(t,{active:true,queued:0,stage:'Writing summary'});p.ticks[0]();assert.equal(p.calls.length,2);left=0;p.ticks[0]();assert.deepEqual(p.calls.at(-1),['rest',false]);
});
test('a download counts too, gives way to a meeting, and lets what waited for it follow',async()=>{
 const p=phone(),t=new EventTarget();p.going.follow(t,()=>1);let end;const load=p.going.keepGoing('Downloading transcription',far=>{far(1,200);far(2,200);return new Promise(r=>end=r);});say(t,{active:true,queued:0,stage:'Transcribing locally',completed:1,total:2});say(t,{active:false,queued:0});p.hide(true);end(5);assert.equal(await load,5);
 assert.deepEqual(p.calls,[['keep','Downloading transcription',0,0],['keep','Downloading transcription',0,100],['keep','Downloading transcription',1,100],['keep','Transcribing meeting',50,100],['keep','Downloading transcription',1,100],['rest',true]]);
 await assert.rejects(p.going.keepGoing('x',async()=>{throw Error('no');}),/no/);assert.equal(p.calls.at(-1)[0],'rest');
});
test('nothing is asked of a computer, a browser or an iPhone, and only an app with its own AI begins while hidden',async()=>{
 for(const os of ['ios','linux','windows','macos']){const p=phone(os),t=new EventTarget();p.going.follow(t);say(t,{active:true,stage:'Writing summary'});assert.equal(await p.going.keepGoing('x',async()=>3),3);assert.deepEqual(p.calls,[]);assert.equal(worksHidden(p.cap),os!=='ios');}
 assert.equal(worksHidden(undefined),false);assert.equal(worksHidden(phone().cap),true);assert.equal(await createKeepGoing({cap:()=>undefined}).keepGoing('x',async()=>4),4);
});

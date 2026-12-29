import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../web/native-pencil-host.js',import.meta.url),'utf8');
function fixture(origin='capacitor:'){
 let currentKey='doc/page1',enabled=true;const posts=[],frames=[],handlers=new Map(),batches=[];
 const context={location:{protocol:origin,hostname:'localhost',port:'',pathname:'/'},innerWidth:400,innerHeight:800,
  crypto:{randomUUID:()=> 'test-session'},requestAnimationFrame:f=>frames.push(f),addEventListener(){},removeEventListener(){},visualViewport:{addEventListener(){},removeEventListener(){}},
  document:{visibilityState:'visible',addEventListener:(name,fn)=>handlers.set(name,fn)},
  ResizeObserver:class{observe(){}disconnect(){}},getComputedStyle:()=>({overflowX:'visible',overflowY:'visible'}),
  webkit:{messageHandlers:{learnPencil:{postMessage:async p=>{posts.push(p);return {ok:true,generation:p.generation};}}}}};
 context.window=context;context.top=context;
 const canvas={ownerDocument:{defaultView:context},tagName:'CANVAS',isConnected:true,hidden:false,parentElement:null,getBoundingClientRect:()=>({left:20,top:100,right:320,bottom:600,width:300,height:500})};
 vm.createContext(context);vm.runInContext(source,context);canvas.ownerDocument.defaultView=vm.runInContext('window',context);
 async function flush(){while(frames.length){frames.shift()();await new Promise(resolve=>setImmediate(resolve));} }
 const host=context.learnPencilHost;
 return{host,canvas,posts,batches,handlers,flush,context,setKey:key=>currentKey=key,setEnabled:v=>enabled=v,
  register:()=>host.register(canvas,b=>batches.push(b),{active:()=>enabled,key:()=>currentKey})};
}
const sample={x:.2,y:.3,pressure:.65,time:10,altitude:.6,azimuth:0};
test('native host only registers trusted app main frame and requires acknowledged geometry',async()=>{
 assert.equal(fixture('https:').host,undefined);
 const f=fixture();assert.ok(f.host);f.register();assert.equal(f.host.isCaptureEnabled(f.canvas),false);await f.flush();assert.equal(f.host.isCaptureEnabled(f.canvas),true,JSON.stringify(f.posts));
 const first=f.posts.at(-1);assert.equal(first.session,'test-session');assert.equal(first.regions.length,1);const {id,epoch}=first.regions[0];
 const batch={session:first.session,regionId:id,epoch,pointerId:-1001,phase:'begin',samples:[sample]};
 assert.equal(f.host.receive({...batch,session:'old-session'}),false);assert.equal(f.host.receive(batch),true);
 assert.equal(f.host.receive({...batch,phase:'move',samples:[{...sample,time:11}]}),true);
 f.setKey('doc/page2');f.host.refresh();await f.flush();assert.equal(f.batches.at(-1).phase,'cancel');
 assert.equal(f.host.receive({...batch,phase:'end'}),false);
 const next=f.posts.at(-1);assert.ok(next.regions[0].epoch>epoch);assert.equal(f.host.isCaptureEnabled(f.canvas),true);
 const second={...batch,epoch:next.regions[0].epoch,pointerId:-1002};
 assert.equal(f.host.receive(second),true);assert.equal(f.host.receive({...second,phase:'end'}),true);
 f.setEnabled(false);f.host.refresh();await f.flush();assert.equal(f.posts.at(-1).regions.length,0);assert.equal(f.host.isCaptureEnabled(f.canvas),false);
});
test('what the pencil is about to draw reaches the page beside the samples, and nothing malformed does',async()=>{
 const f=fixture();f.register();await f.flush();const {session,regions:[{id,epoch}]}=f.posts.at(-1),batch={session,regionId:id,epoch,pointerId:-1001,samples:[sample]};
 assert.equal(f.host.receive({...batch,phase:'begin'}),true);assert.equal(f.host.receive({...batch,phase:'move',samples:[{...sample,time:11}],predicted:[{...sample,x:.25,time:19},{...sample,x:4},null]}),true);
 assert.deepEqual(JSON.parse(JSON.stringify(f.batches.at(-1).predicted)).map(p=>p.x),[.25]);
});

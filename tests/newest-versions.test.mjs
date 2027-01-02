import test from 'node:test';import assert from 'node:assert/strict';import {clean,onRequestGet} from '../functions/api/versions.js';
const file={size:120790463,sha256:'a'.repeat(64)},list={android:{version:'1.0.0',files:{'Notebooks.apk':file}},ubuntu:{version:'1.0.2',files:{'Notebooks-ubuntu-amd64.deb':file}}};
test('the page gets versions, sizes and checksums, and nothing it did not expect',()=>{
 assert.deepEqual(clean(list),list);
 assert.deepEqual(clean({...list,other:list.android,ubuntu:{version:'<b>1</b>',files:list.ubuntu.files}}),{android:list.android});
 assert.deepEqual(clean({android:{version:'1.0.0',files:{'Notebooks.apk':{...file,sha256:'x'}, '../a':file,'Notebooks-b.apk':{...file,extra:1}}}}),{android:{version:'1.0.0',files:{'Notebooks-b.apk':file}}});
 assert.deepEqual(clean({ubuntu:{...list.ubuntu,tag:'notebooks-android-1.0.14'},android:{...list.android,tag:'../x'}}),{ubuntu:{...list.ubuntu,tag:'notebooks-android-1.0.14'},android:list.android});
 for(const bad of [null,{},[],{android:null},{android:{version:'1.0.0'}},{android:{version:'1.0.0',files:null}}])assert.deepEqual(clean(bad),{});
});
test('without the list the page is told so, and that answer is not kept',async()=>{
 const real=globalThis.fetch;try{
  globalThis.fetch=async()=>new Response('no',{status:404});let r=await onRequestGet();assert.equal(r.status,502);assert.equal(r.headers.get('cache-control'),'no-store');assert.deepEqual(await r.json(),{});
  globalThis.fetch=async()=>Response.json(list);r=await onRequestGet();assert.equal(r.status,200);assert.deepEqual(await r.json(),list);
 }finally{globalThis.fetch=real;}
});

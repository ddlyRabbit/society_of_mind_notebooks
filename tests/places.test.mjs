import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {createRequire} from 'node:module';
import {PLACES,TERMS,PRIVACY} from '../site-src/community/settings.js';import {offer,priced} from '../functions/_middleware.js';
import {placeLeft,countMe,firstYes,SINCE} from '../web/src/places.js';import {createAgreement,TEXTS,fileOf} from '../web/src/agreement.js';
const {signupPlaces}=createRequire(import.meta.url)('../desktop/src/places.cjs');
/** Cloudflare's database is SQLite; this is the part of its interface that the server uses. */
function database(){const d=new DatabaseSync(':memory:'),prepare=sql=>{let a=[];const s={bind:(...x)=>{a=x;return s;},first:async()=>d.prepare(sql).get(...a)??null,run:()=>d.prepare(sql).run(...a)};return s;};return {prepare,batch:async l=>l.map(s=>s.run()),total:()=>d.prepare('SELECT SUM(n) AS n FROM places').get().n,add:n=>d.exec(`CREATE TABLE IF NOT EXISTS places (day TEXT PRIMARY KEY, n INTEGER NOT NULL);INSERT INTO places VALUES ('2026-01-01',${n})`)};}
let turn=0;const server=async()=>(await import('../functions/api/places.js?'+(++turn))).onRequest;
const ask=(method,{ip,type='application/json'}={})=>new Request('https://notebooks.societyofmind.co/api/places',{method,headers:{...(type?{'content-type':type}:{}),...(ip?{'cf-connecting-ip':ip}:{})},...(method==='GET'?{}:{body:'{}'})});
const open=async r=>(await r.json()).open;
test('signups stop at 500, also when many come at the same moment',async()=>{
 const go=await server(),DB=database(),env={DB};assert.equal(PLACES,500);assert.equal(await open(await go({request:ask('GET'),env})),true);
 await Promise.all(Array.from({length:800},()=>go({request:ask('POST'),env})));assert.equal(DB.total(),500);
 assert.equal(await open(await go({request:ask('GET'),env})),false);
});
test('the 499th leaves one place, the 500th none',async()=>{
 const go=await server(),DB=database(),env={DB};DB.add(498);assert.equal(await open(await go({request:ask('POST'),env})),true);assert.equal(await open(await go({request:ask('POST'),env})),false);assert.equal(DB.total(),500);
});
test('without a database, or with a broken one, people get in',async()=>{
 const go=await server();assert.equal(await open(await go({request:ask('GET'),env:{}})),true);assert.equal(await open(await go({request:ask('POST')})),true);
 const broken={prepare(){throw Error('down');},batch(){throw Error('down');}};assert.equal(await open(await (await server())({request:ask('POST'),env:{DB:broken}})),true);
});
test('one address can’t use up the places, another site can’t send this',async()=>{
 const kept=new Map(),before=globalThis.caches;globalThis.caches={default:{match:async k=>kept.has(k)?new Response(kept.get(k)):undefined,put:async(k,r)=>{kept.set(k,await r.text());}}};
 try{const go=await server(),DB=database(),env={DB};for(let i=0;i<60;i++)await go({request:ask('POST',{ip:'203.0.113.7'}),env});assert.equal(DB.total(),20);
  for(let i=0;i<60;i++)await go({request:ask('POST',{ip:'2001:db8:1:2::'+i.toString(16)}),env});assert.equal(DB.total(),40);
  await go({request:ask('POST',{ip:'203.0.113.8'}),env});assert.equal(DB.total(),41);assert.ok(![...kept.keys()].some(k=>k.includes('203.0')||k.includes('2001:')));
  assert.equal((await go({request:ask('POST',{type:'text/plain'}),env})).status,415);assert.equal((await go({request:ask('DELETE'),env})).status,405);assert.equal(DB.total(),41);
 }finally{globalThis.caches=before;}
});
test('the pages say open, then full, in the visitor’s money',()=>{
 const html='<h1><!--open-->First 500<!--full Taken--></h1><p><!--open-->Then <span data-price="month">$0.99</span><!--full Later <span data-price="month">$0.99</span>--></p>';
 assert.equal(offer(html,true),'<h1>First 500</h1><p>Then <span data-price="month">$0.99</span></p>');assert.equal(priced(offer(html,false),'IN'),'<h1>Taken</h1><p>Later <span data-price="month">₹49</span></p>');
});
test('the app stops only when the server says full',async()=>{
 assert.equal(await placeLeft(async()=>({open:false})),false);assert.equal(await placeLeft(async()=>({open:true})),true);
 for(const bad of [async()=>{throw Error('offline');},async()=>null,async()=>'<html>'])assert.equal(await placeLeft(bad),true);await countMe(async()=>{throw Error('offline');});
});
test('everyone is counted once: new people and those from before, not a second device or a later text',async()=>{
 assert.equal(TEXTS.terms.version,TERMS);assert.equal(TEXTS.privacy.version,PRIVACY);assert.ok(TERMS>=SINCE);
 assert.ok(firstYes([]));assert.ok(firstYes(['accepted/terms-2026-12-27.json','accepted/privacy-2026-12-29.json']));assert.ok(!firstYes(['accepted/terms-2026-12-29.json']));assert.ok(!firstYes(['accepted/terms-2027-03-01.json']));
 const run=async({saved,yes=true,fails=false})=>{const files=new Set(saved),m=new Map();let n=0;const a=createAgreement({joined:()=>n++,store:{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)},ask:async()=>yes,cloud:{listPrivate:async()=>{if(fails)throw Error('offline');return [...files].map(path=>({path}));},uploadPrivate:async(_,p)=>{files.add(p);}}});await a.ensure('one');await a.ensure('one');return n;};
 assert.equal(await run({saved:[]}),1);assert.equal(await run({saved:['accepted/terms-2026-12-27.json']}),1);assert.equal(await run({saved:[],yes:false}),0);assert.equal(await run({saved:[fileOf('terms'),fileOf('privacy')]}),0);assert.equal(await run({saved:[fileOf('terms')]}),0);assert.equal(await run({saved:[],fails:true}),0);
});
test('the desktop app sends yes or no, nothing about the person',async()=>{
 const sent=[];const go=async(url,o)=>{sent.push([url,o.method,o.body]);return new Response('{"open":false}');};assert.deepEqual(await signupPlaces(false,go),{open:false});await signupPlaces(true,go);
 assert.deepEqual(sent,[['https://notebooks.societyofmind.co/api/places','GET',undefined],['https://notebooks.societyofmind.co/api/places','POST','{}']]);await assert.rejects(signupPlaces(false,async()=>new Response('',{status:503})));
});
test('the desktop window can reach that question, and only through the main process',async()=>{
 const {readFile}=await import('node:fs/promises'),at=f=>readFile(new URL('../desktop/src/'+f,import.meta.url),'utf8'),list=(s,start)=>JSON.parse(s.slice(s.indexOf('[',s.indexOf(start)),s.indexOf(']',s.indexOf(start))+1).replaceAll("'",'"'));
 const window=list(await at('preload.cjs'),"bridge('workspace',["),main=await at('main.cjs');assert.deepEqual(window,list(main,"ipc('workspace',["));assert.ok(window.includes('signupPlaces'));assert.match(main,/workspace\.signupPlaces=/);
});

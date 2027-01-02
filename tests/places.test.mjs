import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {createRequire} from 'node:module';
import {live} from '../functions/_middleware.js';
import {placeLeft} from '../web/src/places.js';
const {signupPlaces}=createRequire(import.meta.url)('../desktop/src/places.cjs');
/** Cloudflare's database is SQLite; this is the part of its interface that the server uses. */
function database(){const d=new DatabaseSync(':memory:'),prepare=sql=>{let a=[];const s={bind:(...x)=>{a=x;return s;},first:async()=>d.prepare(sql).get(...a)??null,run:()=>d.prepare(sql).run(...a)};return s;};return {prepare,batch:async l=>l.map(s=>s.run()),total:()=>d.prepare('SELECT SUM(n) AS n FROM places').get().n,add:n=>d.exec(`CREATE TABLE IF NOT EXISTS places (day TEXT PRIMARY KEY, n INTEGER NOT NULL);INSERT INTO places VALUES ('2026-01-01',${n})`)};}
let turn=0;const server=async()=>(await import('../functions/api/places.js?'+(++turn))).onRequest;
const ask=(method,{ip,type='application/json'}={})=>new Request('https://notebooks.societyofmind.co/api/places',{method,headers:{...(type?{'content-type':type}:{}),...(ip?{'cf-connecting-ip':ip}:{})},...(method==='GET'?{}:{body:'{}'})});
const open=async r=>(await r.json()).open;
test('without a database, or with a broken one, people get in',async()=>{
 const go=await server();assert.equal(await open(await go({request:ask('GET'),env:{}})),true);assert.equal(await open(await go({request:ask('POST')})),true);
 const broken={prepare(){throw Error('down');},batch(){throw Error('down');}};assert.equal(await open(await (await server())({request:ask('POST'),env:{DB:broken}})),true);
});
test('the sync card changes its invitation and count together',()=>{
 const html='<span data-live="invite"></span><span data-live="spots"></span>';
 for(const [signups,text] of [[0,'Only 500 spots remain.'],[341,'Only 159 spots remain.'],[499,'Only 1 spot remains.'],[500,'All 500 spots are taken.'],[501,'All 500 spots are taken.']]){
  const out=live(html,{signups});assert.ok(out.includes(text));assert.equal(out.includes('Connect Google Drive'),signups<500);
 }
 assert.equal(live(html,null),html);
});
test('the app stops only when the server says full',async()=>{
 assert.equal(await placeLeft(async()=>({open:false})),false);assert.equal(await placeLeft(async()=>({open:true})),true);
 for(const bad of [async()=>{throw Error('offline');},async()=>null,async()=>'<html>'])assert.equal(await placeLeft(bad),true);
});
test('the desktop app sends yes or no, nothing about the person',async()=>{
 const sent=[];const go=async(url,o)=>{sent.push([url,o.method,o.body]);return new Response('{"open":false}');};assert.deepEqual(await signupPlaces(false,go),{open:false});await signupPlaces(true,go);
 assert.deepEqual(sent,[['https://notebooks.societyofmind.co/api/places','GET',undefined],['https://notebooks.societyofmind.co/api/places','POST','{}']]);await assert.rejects(signupPlaces(false,async()=>new Response('',{status:503})));
});
test('the desktop window can reach that question, and only through the main process',async()=>{
 const {readFile}=await import('node:fs/promises'),at=f=>readFile(new URL('../desktop/src/'+f,import.meta.url),'utf8'),list=(s,start)=>JSON.parse(s.slice(s.indexOf('[',s.indexOf(start)),s.indexOf(']',s.indexOf(start))+1).replaceAll("'",'"'));
 const window=list(await at('preload.cjs'),"bridge('workspace',["),main=await at('main.cjs');assert.deepEqual(window,list(main,"ipc('workspace',["));for(const name of ['signupPlaces','siteServer']){assert.ok(window.includes(name));assert.ok(main.includes('workspace.'+name+'='));}
});

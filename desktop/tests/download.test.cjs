'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),{Readable}=require('node:stream');
const {download}=require('../src/model-runtime.cjs');
const body=crypto.randomBytes(90000),model={name:'m.bin',bytes:body.length,sha:crypto.createHash('sha256').update(body).digest('hex'),url:'https://huggingface.co/x'};
/** A server that breaks off after `cut` bytes, then goes on from where it is asked. */
const server=(cuts,{ranges=true,wrong=false}={})=>{const asked=[];return {asked,get:async(_u,_s,from)=>{asked.push(from);const start=ranges?from:0,cut=cuts.shift(),data=wrong?Buffer.alloc(body.length-start):body.subarray(start,cut);
 const r=Readable.from((async function*(){yield data;/* a slow disk needs a moment to write it */await new Promise(r=>setTimeout(r,600));if(cut!==undefined)throw Object.assign(Error('read ECONNRESET'),{code:'ECONNRESET'});})());r.statusCode=start?206:200;r.headers={'content-length':String(body.length-start)};return r;}};};
const inDir=async work=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'som-dl-'));try{await work(dir);}finally{await fs.rm(dir,{recursive:true,force:true});}};
test('a download that breaks off continues where it stopped',()=>inDir(async dir=>{
 const s=server([30000,60000]);for(let i=0;i<2;i++)await assert.rejects(download(dir,model,undefined,()=>{},s.get),/Check the connection.*continues where it stopped/);
 await download(dir,model,undefined,()=>{},s.get);assert.deepEqual(s.asked,[0,30000,60000]);assert.deepEqual(await fs.readFile(path.join(dir,'m.bin')),body);assert.deepEqual(await fs.readdir(dir),['m.bin']);
}));
test('a server that cannot continue starts again, and a damaged file is never used',()=>inDir(async dir=>{
 let s=server([30000],{ranges:false});await assert.rejects(download(dir,model,undefined,()=>{},s.get));await download(dir,model,undefined,()=>{},s.get);assert.deepEqual(await fs.readFile(path.join(dir,'m.bin')),body);
 await fs.rm(path.join(dir,'m.bin'));s=server([],{wrong:true});await assert.rejects(download(dir,model,undefined,()=>{},s.get),/damaged/);assert.deepEqual(await fs.readdir(dir),[]);
}));

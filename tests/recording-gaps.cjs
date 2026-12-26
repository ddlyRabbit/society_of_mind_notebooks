'use strict';
// node tests/recording-gaps.cjs. A recording is made of short pieces. This records a steady
// tone with the page's own recorder and checks that almost nothing is missing between them.
const {chromium}=require('../desktop/node_modules/playwright-core'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const web=path.join(__dirname,'../web'),SECONDS=Number(process.env.SECONDS||34),TYPES={'.js':'text/javascript','.mjs':'text/javascript'};
const server=http.createServer((q,r)=>{const file=path.join(web,new URL(q.url,'http://x').pathname);if(q.url==='/')return r.writeHead(200,{'content-type':'text/html'}).end('<!doctype html>');if(!file.startsWith(web)||!fs.existsSync(file))return r.writeHead(404).end();r.writeHead(200,{'content-type':TYPES[path.extname(file)]||'application/octet-stream'}).end(fs.readFileSync(file));});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
 try{
  const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port+'/');
  const rows=await page.evaluate(async seconds=>{
   const {beginCapture}=await import('/src/meeting-capture.js'),id=crypto.randomUUID(),rows=[],states=[];
   // The notebook is asked before each piece, which takes a moment on a busy computer.
   const capture=await beginCapture({scope:'a'.repeat(64),id,consent:true,mode:'in-person',authorize:()=>new Promise(r=>setTimeout(r,250)),store:{put:async(_s,_i,rec)=>{rows.push(rec);}},onState:s=>states.push(s.state)});
   await new Promise(r=>setTimeout(r,seconds*1000));await capture.stop();return {rows:rows.sort((a,b)=>a.index-b.index),state:capture.status().state,closed:capture.closed,mime:rows[0]?.mime};
  },SECONDS);
  const gaps=rows.rows.slice(1).map((r,i)=>r.startMs-rows.rows[i].startMs-rows.rows[i].durationMs);console.log(JSON.stringify({mime:rows.mime,pieces:rows.rows.map(r=>[r.index,r.startMs,r.durationMs]),gaps}));
  assert.equal(rows.state,'stopped');assert.ok(rows.closed);assert.deepEqual(rows.rows.map(r=>r.index),rows.rows.map((_,i)=>i));assert.ok(gaps.length>=1);assert.ok(Math.max(...gaps)<=110,'sound is missing between two pieces: '+gaps.join());
  const end=rows.rows.at(-1);assert.ok(end.startMs+end.durationMs>(SECONDS-1)*1000,'the end is there');console.log('PASS no gap between the pieces of a recording');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

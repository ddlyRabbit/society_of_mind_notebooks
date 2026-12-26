// Times page and ink drawing with the graphics chip and without it.
import {chromium,firefox,webkit} from 'playwright';import http from 'node:http';import fs from 'node:fs';import path from 'node:path';
const E=process.argv[2],root=path.resolve('site/app'),OUT=process.env.OUT;fs.mkdirSync(OUT,{recursive:true});
const s=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname));if(q.url==='/bench'){r.writeHead(200,{'content-type':'text/html'}).end('<!doctype html><body></body>');return;}if(!f.startsWith(root)||!fs.existsSync(f)){r.writeHead(404).end();return;}r.writeHead(200,{'content-type':/js$/.test(f)?'text/javascript':'application/octet-stream'}).end(fs.readFileSync(f));}).listen(8099);
const b=await {chromium,firefox,webkit}[E].launch(E==='chromium'?{channel:process.platform==='darwin'?'chromium':undefined,args:['--enable-gpu','--ignore-gpu-blocklist',...(process.platform==='darwin'?['--use-angle=metal']:[])]}:{});
const p=await b.newPage({viewport:{width:1280,height:900},deviceScaleFactor:2});p.setDefaultTimeout(240000);p.on('pageerror',e=>console.log('error',e.message));await p.goto('http://localhost:8099/bench');
const out=await p.evaluate(async()=>{
 const g=document.createElement('canvas').getContext('webgl'),x=g?.getExtension('WEBGL_debug_renderer_info'),res={chip:g?g.getParameter(x?x.UNMASKED_RENDERER_WEBGL:g.RENDERER):'none'};
 const {PDFDocument,StandardFonts,rgb}=await import('/vendor/pdf-lib.mjs'),pdfjs=await import('/vendor/pdfjs/pdf.min.mjs');pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/pdf.worker.min.mjs';
 let seed=7;const rnd=()=>(seed=seed*16807%2147483647)/2147483647;
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica);
 {const g=doc.addPage([595,842]);for(let y=800;y>30;y-=9)g.drawText('The quick brown fox writes a page of ordinary notes about pumps, tides and moons. '.slice(0,110),{x:30,y,size:8,font});}
 {const g=doc.addPage([595,842]);for(let i=0;i<9000;i++)g.drawLine({start:{x:rnd()*595,y:rnd()*842},end:{x:rnd()*595,y:rnd()*842},thickness:.3+rnd(),color:rgb(rnd(),rnd(),rnd())});}
 {const c=document.createElement('canvas');c.width=3000;c.height=2000;const k=c.getContext('2d');for(let i=0;i<400;i++){k.fillStyle=`hsl(${rnd()*360} 60% 60%)`;k.fillRect(rnd()*3000,rnd()*2000,300,300);}const im=await doc.embedJpg(await new Promise(r=>c.toBlob(async b=>r(new Uint8Array(await b.arrayBuffer())),'image/jpeg',.9))),g=doc.addPage([595,842]);for(let i=0;i<6;i++)g.drawImage(im,{x:20+i*10,y:20+i*130,width:540,height:200});}
 const bytes=await doc.save(),mid=a=>a.sort((x,y)=>x-y)[a.length>>1],flush=c=>c.getContext('2d').getImageData(1,1,1,1);
 const seen={};for(const hwa of [true,false,false,true]){const pdf=await pdfjs.getDocument({data:bytes.slice(),enableHWA:hwa,isEvalSupported:false,canvasMaxAreaInBytes:32*1024*1024}).promise;
  for(const [i,name] of ['text','drawing','photos'].entries()){const page=await pdf.getPage(i+1),t=[];for(let n=0;n<9;n++){const v=page.getViewport({scale:3}),c=document.createElement('canvas');c.width=v.width;c.height=v.height;const a=performance.now();await page.render({canvasContext:c.getContext('2d'),viewport:v}).promise;
    // Then put it on the screen's own canvas, as the app does.
    const d=document.createElement('canvas');d.width=c.width;d.height=c.height;d.getContext('2d').drawImage(c,0,0);flush(d);t.push(performance.now()-a);c.width=d.width=0;}
   const key='pdf '+name+(hwa?' chip':' processor');(seen[key]??=[]).push(+mid(t.slice(1)).toFixed(1));res[key]=seen[key].join(' and ');}}
 // Ink: a full page of handwriting redrawn, as on scroll, zoom and undo; and one live stroke growing.
 const strokes=Array.from({length:700},()=>{let x=rnd()*2300,y=rnd()*1700;return Array.from({length:60},()=>[x+=rnd()*8-2,y+=rnd()*10-5,1.5+rnd()*3]);});
 const draw=(c,list)=>{for(const s of list){for(let i=1;i<s.length;i++){c.lineWidth=s[i][2];c.beginPath();c.moveTo(s[i-1][0],s[i-1][1]);c.lineTo(s[i][0],s[i][1]);c.stroke();}}};
 for(const [name,opt] of [['default',undefined],['processor',{willReadFrequently:true}],['desynchronized',{desynchronized:true}]]){const c=document.createElement('canvas');c.width=2400;c.height=1800;c.style.width='1200px';document.body.replaceChildren(c);const k=c.getContext('2d',opt);k.lineCap='round';const t=[],l=[];
  for(let n=0;n<11;n++){const a=performance.now();k.clearRect(0,0,c.width,c.height);draw(k,strokes);k.getImageData(1,1,1,1);t.push(performance.now()-a);}
  res['ink page '+name]=+mid(t.slice(2)).toFixed(1);
  for(let n=2;n<60;n++){await new Promise(requestAnimationFrame);const a=performance.now();draw(k,[strokes[n].slice(0,n)]);k.getImageData(1,1,1,1);l.push(performance.now()-a);}res['ink stroke '+name]=+mid(l).toFixed(2);}
 return res;});
console.log(JSON.stringify(out,null,1));fs.writeFileSync(OUT+'/draw-'+E+'-'+process.platform+'.json',JSON.stringify(out,null,1));await b.close();s.close();process.exit(0);

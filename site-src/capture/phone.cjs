const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),L=require('./lib.cjs'),{scene,sleep,log,shot,Film}=L,WEB=path.resolve(process.env.WEB);
const T={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.ttf':'font/ttf','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,r)=>{const p=path.join(WEB,decodeURIComponent(new URL(q.url,'http://x').pathname));fs.readFile(p.endsWith('/')?p+'index.html':p,(e,b)=>{if(e||!p.startsWith(WEB)){r.writeHead(404).end();return;}r.writeHead(200,{'content-type':T[path.extname(p)||'.html']||'application/octet-stream'}).end(b);});});
(async()=>{
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+srv.address().port+'/',b=await chromium.launch();
 for(const [name,w,h,dsf] of [['phone',412,892,2.625],['tablet',834,1112,2]]){
  const c=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:dsf,isMobile:true,hasTouch:true,colorScheme:'light'}),page=await c.newPage();page.on('pageerror',e=>log('PAGEERROR',e.message));
  try{
   await page.goto(url);await page.waitForSelector('#newNotebook',{state:'attached'});await L.prime(page);await L.seed(page);await page.reload();await sleep(2500);
   const visible=await page.locator('#documents .document').first().isVisible().catch(()=>false);log(name,'list visible',visible);if(!visible)await page.locator('#libraryToggle').click().catch(()=>{});await sleep(700);
   for(const s of ['light','dark']){await page.emulateMedia({colorScheme:s});await shot(page,name+'-library-'+s);}await page.emulateMedia({colorScheme:'light'});
   await L.openDoc(page,'Backyard telescope');await L.drawer(page,false).catch(()=>{});
   for(const s of ['light','dark']){await page.emulateMedia({colorScheme:s});for(const [n,y] of [['top',0],['a',name==='phone'?170:330],['b',name==='phone'?480:900]]){await L.scroll(page,y);await sleep(300);await shot(page,name+'-notebook-'+n+'-'+s);}
    const sh=await page.evaluate(()=>document.querySelector('#pageArea').scrollHeight);for(const f of [.38,.44]){await L.scroll(page,sh*f);await sleep(300);await shot(page,name+'-moon-'+Math.round(f*100)+'-'+s);}}
   await page.emulateMedia({colorScheme:'light'});await L.openDoc(page,'Observing the Moon');await L.drawer(page,false).catch(()=>{});await sleep(1500);await L.scroll(page,0);await shot(page,name+'-pdf');
   await L.openDoc(page,'Backyard telescope');await L.drawer(page,false).catch(()=>{});
   if(name==='phone'){ // A thumb flicking through one long notebook.
    const film=new Film('film-phone');await L.scroll(page,0);await sleep(900);await film.frame(page,24);let y=0;const end=await page.evaluate(()=>{const a=document.querySelector('#pageArea');return a.scrollHeight-a.clientHeight;});
    for(const go of [330,360,420,460,end]){const from=y,to=Math.min(end,go===end?end:y+go);if(to<=from)break;for(let i=1;i<=26;i++){const t=i/26;y=from+(to-from)*(1-(1-t)**3);await L.scroll(page,y);await sleep(20);await film.frame(page);}y=to;await sleep(250);await film.frame(page,16);}film.end(620);
   }else{
   const film=new Film('film-'+name),cv=async()=>page.locator('#inkCanvas').boundingBox();await page.evaluate(()=>{const a=document.querySelector('#pageArea');a.scrollTop=a.scrollHeight;});await sleep(900);const k=await cv();log('canvas',k);await page.evaluate(y=>{document.querySelector('#pageArea').scrollTop+=y-64;},k.y);await sleep(900);log('canvas',await cv());
   await page.locator('#pen').click();await film.frame(page,20);await L.write(page,scene.live,film,8);await film.frame(page,45);film.end(name==='phone'?620:900);
   }
  }catch(e){log('FAILED',name,e.stack);await page.screenshot({path:path.join(L.OUT,'fail-'+name+'.png')}).catch(()=>{});process.exitCode=1;}
  await c.close();
 }
 // One tall picture of a whole notebook, for the scrolling section.
 for(const s of ['light','dark'])try{const c=await b.newContext({viewport:{width:940,height:4300},deviceScaleFactor:1.5,colorScheme:s}),page=await c.newPage();await page.goto(url);await page.waitForSelector('#newNotebook',{state:'attached'});await L.prime(page);await L.seed(page);await page.reload();await sleep(2500);await L.openDoc(page,'Backyard telescope');await L.drawer(page,false).catch(()=>{});await sleep(2500);await shot(page,'long-'+s);await c.close();}catch(e){log('FAILED long',e.stack);process.exitCode=1;}
 await b.close();srv.close();
})().catch(e=>{console.error(e);process.exit(1);});

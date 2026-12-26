const Module=require('node:module'),core=require('node:path').resolve(__dirname,'../../desktop/node_modules/playwright-core');const old=Module._resolveFilename;Module._resolveFilename=function(r,...a){return r==='playwright'?old.call(this,core,...a):old.call(this,r,...a);};
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),L=require('./demo/lib.cjs'),{sleep}=L,WEB=path.resolve(__dirname,'../../web');
const T={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.ttf':'font/ttf','.wasm':'application/wasm','.json':'application/json'};
const srv=http.createServer((q,r)=>{const p=path.join(WEB,decodeURIComponent(new URL(q.url,'http://x').pathname));fs.readFile(p.endsWith('/')?p+'index.html':p,(e,b)=>{if(e){r.writeHead(404).end();return;}r.writeHead(200,{'content-type':T[path.extname(p)]||'text/html'}).end(b);});});
const only=process.argv[2];
(async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']});
 for(const [name,w,h,d] of [['phone',432,768,2.5],['tablet10',800,1280,2],['tablet7',600,1024,2]].filter(x=>!only||x[0]===only)){
  const c=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:d,isMobile:true,hasTouch:true,colorScheme:'light'}),page=await c.newPage();await page.addInitScript({path:path.join(__dirname,'android.js')});page.on('pageerror',e=>console.log('ERR',e.message));
  await page.goto('http://127.0.0.1:'+srv.address().port+'/');await page.waitForSelector('#newNotebook',{state:'attached'});await L.prime(page);await L.seed(page);await page.reload();await sleep(1500);
  await L.drawer(page,true);await L.shot(page,name+'-1-notebooks');
  await page.locator('#localAIPanel').scrollIntoViewIfNeeded().catch(()=>{});await L.shot(page,name+'-7-localai');
  await L.openDoc(page,'Backyard telescope');await L.drawer(page,false).catch(()=>{});await L.scroll(page,0);await L.shot(page,name+'-2-page');
  for(const [i,f] of [[3,.2],[4,.4],[5,.62]]){const H=await page.evaluate(()=>document.querySelector('#pageArea').scrollHeight);await L.scroll(page,H*f);await L.shot(page,name+'-'+i+'-scroll');}
  await L.openDoc(page,'Observing the Moon');await L.drawer(page,false).catch(()=>{});await sleep(800);await L.scroll(page,0);await L.shot(page,name+'-6-pdf');await c.close();}
 await b.close();srv.close();})().catch(e=>{console.error(e);process.exit(1);});

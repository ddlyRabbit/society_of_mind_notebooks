// Actual DOM/browser entry point for the supplemental module. A synthetic host
// models account/section authority and compare-and-swap, not a live cloud provider.
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require('playwright');
const canonical=v=>JSON.stringify(v,Object.keys(v||{}).sort());
const stores=new Map(),keyFor=u=>u.searchParams.get('account')+'/'+u.searchParams.get('section');
const recordsFor=u=>{const key=keyFor(u);if(!stores.has(key))stores.set(key,{});return stores.get(key);};
let writes=0;
const html=`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/web/style.css"><style>body{overflow:auto}#root{width:min(700px,100%);margin:auto;padding:6px}</style><div id="root"></div>
<script type=module>
import {mount} from '/web/src/tracker-section.js';
let controller,records,readonly=false;
const root=document.querySelector('#root'),params=new URLSearchParams(location.search),scope='?'+params;
async function init(){
 controller?.abort();controller=new AbortController();
 records=await (await fetch('/state'+scope)).json();
 const write=async(collection,id,value,expected,remove)=>{
  if(readonly||controller.signal.aborted)throw Error('Read-only');
  const r=await fetch('/write'+scope,{method:'POST',body:JSON.stringify({collection,id,value,expected,remove})});
  const result=await r.json();if(!r.ok)throw Error(result.error);
  const target=(records[collection]??={});if(remove)delete target[id];else target[id]=result.value;
  return remove?true:result.value;
 };
 mount(root,{doc:{id:'synthetic'},section:{id:params.get('section'),type:params.get('section')},records,signal:controller.signal,canWrite:()=>!readonly&&!controller.signal.aborted,
 putRecord:(c,id,v,e)=>write(c,id,v,e,false),deleteRecord:(c,id,e)=>write(c,id,null,e,true),refresh:init,report:()=>{},notify:()=>{}});
 window.ready=true;
}
window.setReadOnly=x=>readonly=!!x;window.reopen=init;window.lockSection=()=>controller.abort();
window.getRecords=()=>structuredClone(records);
await init();
</script>`;
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost'),pathname=u.pathname;
  const json=(body,status=200)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body));};
  if(pathname==='/'){res.writeHead(200,{'content-type':'text/html'});res.end(html);return;}
  if(pathname==='/state'){json(recordsFor(u));return;}
  if(pathname==='/write'){
   let raw='';for await(const c of req)raw+=c;
   const b=JSON.parse(raw),r=recordsFor(u),c=(r[b.collection]??={}),actual=c[b.id]??null;
   if(canonical(actual)!==canonical(b.expected??null)){json({error:'Record changed on another device. Refresh and retry.'},409);return;}
   if(b.remove)delete c[b.id];else c[b.id]=b.value;writes++;json({value:b.value});return;
  }
  if(!['/web/style.css','/web/src/tracker-section.js','/web/src/tracker-section.css'].includes(pathname)){res.writeHead(404);res.end();return;}
  const data=await readFile(path.join(__dirname,'..',pathname));
  res.writeHead(200,{'content-type':pathname.endsWith('.js')?'text/javascript':'text/css'});res.end(data);
 }catch(e){res.statusCode=500;res.end(String(e));}
});
const wait=async(page,fn)=>page.waitForFunction(fn);
const ready=page=>page.waitForFunction(()=>window.ready===true);
const saved=async(page)=>page.getByRole('status').filter({hasText:'Saved.'}).waitFor();
const click=async(page,label)=>{await page.getByRole('button',{name:label,exact:true}).click();await saved(page);};
const noOverflow=async(page)=>assert.equal(await page.locator('.som-tracker').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',headless:true,args:['--no-sandbox']});
 const errors=[];
 try{
  const A=await browser.newContext({viewport:{width:1280,height:900},colorScheme:'light'});
  const B=await browser.newContext({viewport:{width:320,height:568},isMobile:true,hasTouch:true,colorScheme:'dark'});
  const a=await A.newPage(),b=await B.newPage();
  for(const p of [a,b])p.on('pageerror',e=>errors.push(String(e)));
  const open=async(p,section,account='alice')=>{await p.goto(base+'?account='+account+'&section='+section);await ready(p);await noOverflow(p);};
  await open(a,'task-tracker');
  const add=async(title,due,assignee)=>{await a.getByLabel('Task title',{exact:true}).fill(title);if(due)await a.getByLabel('Due date (optional)').fill(due);if(assignee)await a.getByLabel('Assignee (optional)').fill(assignee);await click(a,'Add task');};
  await add('Prepare robot', '2026-12-30','Abhinav');await add('Read paper','2026-12-27','');await add('<img src=x onerror=alert(1)>','','');
  assert.equal(await a.locator('.som-tracker-row').count(),3);assert.equal(await a.locator('.som-tracker-row img').count(),0);
  await click(a,'Move Read paper up');
  assert.equal(await a.locator('.som-tracker-row strong').first().textContent(),'Read paper');
  await a.getByLabel('Complete Read paper').check();await saved(a);
  assert.equal(await a.locator('.som-tracker-summary').textContent(),'1 of 3 completed');
  await a.getByLabel('Task status').selectOption('complete');assert.equal(await a.locator('.som-tracker-row').count(),1);
  await a.getByLabel('Task status').selectOption('all');
  await a.getByLabel('Task sorting').selectOption('due');assert.equal(await a.locator('.som-tracker-row strong').first().textContent(),'Read paper');
  await open(b,'task-tracker');
  assert.equal(await b.locator('.som-tracker-summary').textContent(),'1 of 3 completed');
  const rowB=b.locator('.som-tracker-row').filter({hasText:'Prepare robot'});
  await rowB.getByRole('button',{name:'Edit Prepare robot'}).tap();
  await rowB.getByLabel('Task title').fill('Stale edit');
  const rowA=a.locator('.som-tracker-row').filter({hasText:'Prepare robot'});
  await rowA.getByRole('button',{name:'Edit Prepare robot'}).click();
  await rowA.getByLabel('Task title').fill('Prepare sensor');await rowA.getByRole('button',{name:'Save changes'}).click();await saved(a);
  await rowB.getByRole('button',{name:'Save changes'}).tap();
  await b.getByRole('status').filter({hasText:'Record changed'}).waitFor();
  await b.reload();await ready(b);assert.equal(await b.locator('.som-tracker-row').filter({hasText:'Prepare sensor'}).count(),1);
  const remove=b.locator('.som-tracker-row').filter({hasText:'<img src'});
  await remove.getByRole('button',{name:'Remove <img src=x onerror=alert(1)>'}).tap();await remove.getByRole('button',{name:'Cancel'}).tap();
  assert.equal(await b.locator('.som-tracker-row').count(),3);
  await remove.getByRole('button',{name:'Remove <img src=x onerror=alert(1)>'}).tap();await remove.getByRole('button',{name:'Remove',exact:true}).tap();await saved(b);
  assert.equal(await b.locator('.som-tracker-row').count(),2);await noOverflow(b);
  const before=writes;
  await b.evaluate(()=>window.setReadOnly(true));
  await b.getByRole('button',{name:'Add task'}).waitFor();
  await b.waitForFunction(()=>document.querySelector('form button').disabled);
  assert.equal(await b.locator('.som-tracker-row').count(),2);assert.equal(writes,before);
  await b.evaluate(()=>window.lockSection());assert.equal(await b.locator('.som-tracker').count(),0);
  await open(b,'task-tracker','bob');assert.equal(await b.locator('.som-tracker-row').count(),0);
  // Exercise wall-clock background/reload with a controlled clock, but real UI.
  const clockStart=new Date('2026-12-25T09:00:00Z');await a.clock.install({time:clockStart});await b.clock.install({time:clockStart});
  await open(a,'time-tracker');await open(b,'time-tracker');
  await a.getByLabel('Activity or project').fill('Deep RL');await a.getByLabel('Notes (optional)').fill('Policy gradient');
  await click(a,'Start timer');await a.clock.fastForward(65000);
  assert.match(await a.getByLabel('Elapsed time for Deep RL').textContent(),/^0:01:0[5-9]$/);
  await a.reload();await ready(a);await a.getByRole('button',{name:'Pause'}).waitFor();
  await click(a,'Pause');
  const pause=(await a.evaluate(()=>Object.values(window.getRecords().timeEntries)[0])).elapsedMs;
  assert.ok(pause>=65000&&pause<75000);
  await a.clock.fastForward(120000);assert.equal((await a.evaluate(()=>Object.values(window.getRecords().timeEntries)[0])).elapsedMs,pause);
  await click(a,'Resume');await a.clock.fastForward(30000);
  await b.reload();await ready(b);
  const remote=b.locator('.som-tracker-row').filter({hasText:'Deep RL'});
  assert.match(await remote.textContent(),/Other device/);
  assert.equal(await remote.getByRole('button',{name:'Stop'}).count(),0);
  await b.getByLabel('Activity or project').fill('Robotics');await b.getByRole('button',{name:'Start timer'}).tap();await saved(b);
  await b.clock.fastForward(45000);
  await b.getByRole('button',{name:'Stop',exact:true}).tap();await saved(b);
  await click(a,'Stop');
  const exactA=await a.evaluate(()=>Object.values(window.getRecords().timeEntries).find(x=>x.title==='Deep RL'));
  assert.ok(exactA.elapsedMs>=pause+30000&&exactA.elapsedMs<pause+40000);
  await a.reload();await ready(a);assert.equal(await a.locator('.som-tracker-row').count(),2);
  await a.getByRole('button',{name:'Add manual entry'}).click();
  await a.getByLabel('Activity or project').fill('Deep RL');
  await a.getByLabel('Duration (H:MM:SS)').fill('1:30:00');await a.getByLabel('Date',{exact:true}).fill('2026-12-24');
  await click(a,'Save entry');
  assert.equal(await a.locator('.som-tracker-row').count(),3);
  const manual=a.locator('.som-tracker-row').filter({hasText:'2026-12-24'});
  await manual.getByRole('button',{name:'Edit Deep RL'}).click();
  await manual.getByLabel('Duration (H:MM:SS)').fill('2:00:00');
  await manual.getByRole('button',{name:'Save changes'}).click();await saved(a);
  const values=await a.evaluate(()=>Object.values(window.getRecords().timeEntries));
  assert.equal(values.find(x=>x.recordDate==='2026-12-24').elapsedMs,7200000);
  await b.reload();await ready(b);assert.equal(await b.locator('.som-tracker-row').count(),3);await noOverflow(b);
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log(JSON.stringify({ok:true,writes,taskCount:2,timeCount:3,crossDeviceCAS:true,readonly:true,lockAbort:true,accountIsolation:true,mobileDark:true,desktopLight:true,reloadPauseResume:true,remoteParallel:true,manualEdit:true,errors}));
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});

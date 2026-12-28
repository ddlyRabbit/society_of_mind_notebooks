// The first start in the web app. It has an account from the beginning, so whether someone is new shows only once
// their Drive has been read: a new person is welcomed, anyone with notebooks just finds them. Same stand-in Google.
import * as pw from 'playwright';import fs from 'node:fs';import {start,G,drawer} from './rig.mjs';
const OUT=process.env.OUT,E=process.argv[2],APP='https://notebooks.societyofmind.co/app/';fs.mkdirSync(OUT,{recursive:true});let bad=0;const lines=[],log=m=>{lines.push(m);console.log(m);fs.writeFileSync(OUT+'/welcome-'+E+'.txt',lines.join('\n')+'\n');},ok=(t,m)=>{if(!t)bad++;log((t?'pass ':'FAIL ')+m);};
const stop=await start({cert:process.env.CERT,key:process.env.KEY}),b=await pw[E].launch({...(process.env.BROWSER_FILE?{executablePath:process.env.BROWSER_FILE}:{}),...(process.env.BROWSER_ARGS?{args:process.env.BROWSER_ARGS.split('|')}:{}),...(E==='firefox'?{firefoxUserPrefs:{'dom.disable_open_during_load':false}}:{})});
const wait=ms=>new Promise(r=>setTimeout(r,ms)),until=async(f,ms=25000)=>{for(const end=Date.now()+ms;Date.now()<end;await wait(150))if(await f().catch(()=>false))return true;return false;};
const books=()=>[...G.files.values()].filter(f=>f.owner==='1001'&&!f.trashed&&/^n\//.test(f.app?.somPath||'')&&!/folders/.test(f.app.somPath)).map(f=>f.name.replace(/\.som$/,'')).sort();
async function visit(viewport){
 const c=await b.newContext({viewport,ignoreHTTPSErrors:true}),p=await c.newPage(),errs=[];p.setDefaultTimeout(25000);p.on('pageerror',e=>errs.push(e.message));await p.goto(APP);await p.waitForFunction(()=>document.querySelector('#door.ask')&&!document.querySelector('#doorGo').disabled);await p.locator('#doorGo').click();
 for(let i=0;i<100&&await p.locator('#door').count();i++){const t=p.locator('#doorTerms input');if(await t.count()===2&&await t.first().isVisible()){await t.nth(0).check();await t.nth(1).check();}await wait(100);}await p.locator('#door').waitFor({state:'detached'});
 const names=async()=>{await drawer(p);return (await p.locator('#documents .document strong').allInnerTexts()).sort();},synced=()=>until(async()=>/^Synced/.test(await p.locator('#networkState').innerText()));return {c,p,errs,names,synced,hello:p.locator('dialog.hello')};
}
for(const [tag,viewport,persona,some] of [['computer',{width:1280,height:860},'researcher','Paper reviews'],['phone',{width:390,height:844},'personal','Daily journal']]){G.files.clear();let d;
 try{
  d=await visit(viewport);await d.hello.waitFor();ok(true,tag+' someone new is welcomed once their Drive has been read');ok(!await d.p.getByRole('button',{name:'I already have notebooks'}).count(),tag+' and is not asked to sign in again');
  await d.p.screenshot({path:`${OUT}/welcome-${E}-${tag}-1.png`});await d.hello.getByRole('button',{name:'Get started'}).click();await d.p.screenshot({path:`${OUT}/welcome-${E}-${tag}-2.png`});await d.hello.locator('[data-persona='+persona+']').click();await d.hello.waitFor({state:'detached'});await d.p.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');
  const here=await d.names();ok(here.includes('Getting started')&&here.includes(some),tag+' the library is theirs: '+here.join(', '));await wait(400);await d.p.screenshot({path:`${OUT}/welcome-${E}-${tag}-3.png`});
  ok(await until(async()=>books().length===here.length),tag+' and in their Drive: '+books().length+' of '+here.length);ok(await d.synced(),tag+' synced');
  const words=await d.p.evaluate(async()=>{const {Library}=await import('./src/library.js');return (await (await new Library().open()).list()).find(d=>d.title==='Getting started').objects.map(o=>o.text).join(' ');});ok(/Android or Ubuntu app/.test(words)&&/signed in/.test(words),tag+' told what the web app does itself and what the installed apps do');
  await d.p.reload();await d.p.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await wait(4000);ok(!await d.hello.count()&&(await d.names()).length===here.length,tag+' not again after a reload');
  const q=await visit(viewport);ok(await until(async()=>(await q.names()).length===here.length),tag+' another browser gets the same notebooks');await wait(3000);ok(!await q.hello.count()&&books().length===here.length,tag+' with no welcome and no second set');ok(!q.errs.length,tag+' no errors there '+q.errs.join(' | '));await q.c.close();
  ok(!d.errs.length,tag+' no errors '+d.errs.join(' | '));
 }catch(e){ok(false,tag+' stopped: '+e.message.slice(0,400));await d?.p.screenshot({path:`${OUT}/welcome-${E}-${tag}-stopped.png`}).catch(()=>{});}await d?.c.close();}
ok(!G.odd.filter(x=>!/asked for DELETE/.test(x)).length,'no odd requests '+G.odd.slice(0,3).join(' | '));await b.close();stop();log(bad+' failures');process.exit(bad?1:0);

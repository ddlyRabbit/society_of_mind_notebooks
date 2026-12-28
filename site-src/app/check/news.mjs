// What an open web app costs at Google, and how soon it shows what another device did. Everybody shares one allowance
// there: an open window asks one small question every half minute, and looks at the whole workspace only when it must.
import * as pw from 'playwright';import fs from 'node:fs';import {start,G,quiet,drawer} from './rig.mjs';
const OUT=process.env.OUT,E=process.argv[2],U='https://notebooks.societyofmind.co/app/';fs.mkdirSync(OUT,{recursive:true});let bad=0;const lines=[],log=m=>{lines.push(m);console.log(m);fs.writeFileSync(OUT+'/news-'+E+'.txt',lines.join('\n')+'\n');},ok=(t,m)=>{if(!t)bad++;log((t?'pass ':'FAIL ')+m);};
const stop=await start({cert:process.env.CERT,key:process.env.KEY}),b=await pw[E].launch({...(process.env.BROWSER_FILE?{executablePath:process.env.BROWSER_FILE}:{}),...(E==='firefox'?{firefoxUserPrefs:{'dom.disable_open_during_load':false}}:E==='chromium'?{args:process.env.BROWSER_ARGS?.split('|')||['--ignore-certificate-errors']}:{})});
const errs=[],until=async(f,ms)=>{const from=Date.now();while(Date.now()-from<ms){if(await f().catch(()=>false))return Date.now()-from;await new Promise(r=>setTimeout(r,150));}return -1;};
async function device(size){
 const c=await quiet(b).newContext({viewport:size,ignoreHTTPSErrors:true}),p=await c.newPage();p.setDefaultTimeout(20000);p.on('pageerror',e=>{errs.push(e.message);log('page error '+e.message);});await p.goto(U);await p.waitForFunction(()=>document.querySelector('#door.ask')&&!document.querySelector('#doorGo').disabled);await p.locator('#doorGo').click();
 const t=p.locator('#doorTerms label:not([hidden]) input');await Promise.race([t.first().waitFor().catch(()=>{}),p.locator('#door').waitFor({state:'detached'})]);if(await p.locator('#door').count())for(let i=0;i<await t.count();i++)await t.nth(i).check();await p.locator('#door').waitFor({state:'detached'});
 return {c,p,synced:()=>until(async()=>/^Synced/.test(await p.locator('#networkState').textContent()),30000),names:()=>p.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{return (await l.list()).map(d=>d.title);}finally{l.db.close();}})};
}
const name=async(d,t)=>{await d.p.locator('#docName').fill(t);await d.p.locator('#docName').press('Enter');};
const one=await device({width:1280,height:820});await drawer(one.p);await one.p.locator('#newNotebook').click();await one.p.waitForFunction(()=>document.querySelector('#docName')?.value==='Untitled notebook'&&document.querySelector('#pageFrame')?.dataset.pageReady==='true');await name(one,'Harbour');await one.p.waitForTimeout(2500);ok(await one.synced()>=0,'synced');
const two=await device({width:1100,height:760});ok(await two.synced()>=0&&(await two.names()).includes('Harbour'),'the second device has it');
// Both settle: the look after their own last change is over.
await two.p.waitForTimeout(35000);const from=G.calls.length;await two.p.waitForTimeout(61000);const idle=G.calls.slice(from).map(x=>x.m+' '+x.p);log('info two open windows, one idle minute: '+idle.length+' requests: '+[...new Set(idle)].join(', '));
ok(idle.length>=2&&idle.length<=6&&idle.every(x=>x==='GET /drive/v3/changes'),'about two small questions a minute for each, and nothing else');
await name(one,'Harbour at night');const took=await until(async()=>(await two.names()).includes('Harbour at night'),75000);ok(took>=0&&took<75000,'a new name reaches the other window in '+Math.round(took/1000)+' s');
// Coming back to the window asks at once.
await two.p.waitForTimeout(1500);await name(one,'Harbour at dawn');await one.p.waitForTimeout(3500);await one.synced();await two.p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));const back=await until(async()=>(await two.names()).includes('Harbour at dawn'),12000);ok(back>=0,'and at once when someone comes back to it: '+Math.round(back/100)/10+' s');
ok(!G.odd.filter(x=>!/gstatic|google\.com\/async|ListAccounts/.test(x)).length,'no odd requests '+G.odd.slice(0,3).join(' | '));for(const x of new Set(errs))ok(/service.?worker|SSL|certificate/i.test(x),x);await b.close();stop();log(bad+' failures');process.exit(bad?1:0);

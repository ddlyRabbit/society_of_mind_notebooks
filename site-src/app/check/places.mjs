// Signing up stops at 500: a new person gets in and is counted once, a full house turns new people away
// and nobody else, and when our server is down people get in.   node places.mjs <engine>
import * as pw from 'playwright';import fs from 'node:fs';import {start,G,quiet} from './rig.mjs';import {forgetCounts} from '../../../functions/api/places.js';
const OUT=process.env.OUT,E=process.argv[2],U='https://notebooks.societyofmind.co/app/';fs.mkdirSync(OUT,{recursive:true});let bad=0;const lines=[],log=m=>{lines.push(m);console.log(m);fs.writeFileSync(OUT+'/places-'+E+'.txt',lines.join('\n')+'\n');},ok=(t,m)=>{if(!t)bad++;log((t?'pass ':'FAIL ')+m);};
G.secret='right';const total=()=>G.list.count('people'),devices=()=>G.list.count('devices');
Object.assign(G.people,{C:{permissionId:'3003',displayName:'Chitra Test',emailAddress:'chitra@example.test'}});
const stop=await start({cert:process.env.CERT,key:process.env.KEY}),b=await pw[E].launch({...(process.env.BROWSER_FILE?{executablePath:process.env.BROWSER_FILE}:{}),...(E==='firefox'?{firefoxUserPrefs:{'dom.disable_open_during_load':false}}:E==='chromium'?{args:process.env.BROWSER_ARGS?.split('|')||['--ignore-certificate-errors']}:{})});log('info '+E+' '+b.version());
const errs=[],until=async(f,ms=15000)=>{for(const end=Date.now()+ms;Date.now()<end;await new Promise(r=>setTimeout(r,100)))if(await f())return true;return false;},folders=id=>[...G.files.values()].filter(f=>f.owner===id).length;
const browser=async person=>{G.person=person;const c=await quiet(b).newContext({viewport:{width:1100,height:760},ignoreHTTPSErrors:true}),p=await c.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errs.push(e.message));await p.goto(U);await p.waitForFunction(()=>document.querySelector('#door.ask')&&!document.querySelector('#doorGo').disabled);return {c,p};};
/** Presses Sign in, says yes to the terms if they are asked. */
const enter=async p=>{await p.locator('#doorGo').click();const t=p.locator('#doorTerms label:not([hidden]) input');await Promise.race([t.first().waitFor().catch(()=>{}),p.locator('#door').waitFor({state:'detached'}).catch(()=>{}),p.locator('#doorMessage.bad').waitFor().catch(()=>{})]);let asked=0;if(await t.first().isVisible().catch(()=>false)){asked=await t.count();for(let i=0;i<asked;i++)await t.nth(i).check();}return asked;};
const inside=p=>p.locator('#door').waitFor({state:'detached'}).then(()=>true,()=>false);
try{
 let x=await browser('A');ok(await enter(x.p)===2&&await inside(x.p),'a new person signs up');ok(await until(()=>total()===1),'and is counted: '+total());ok(G.placed.join()==='GET ','asking for a place says nothing about who: '+G.placed.join(' then '));const j=G.joined[0];ok(Object.keys(j).sort().join()==='agreed,device,pass'&&j.device.kind==='Browser','the page sends no name, address or note: '+Object.keys(j));const row=G.list.d.prepare('SELECT * FROM people').get();ok(row.name==='Asha Test'&&row.email==='asha@example.test'&&row.news===0,'Google told our server who it is');
 await x.p.reload();ok(await inside(x.p),'back in after a reload');await x.c.close();
 await until(()=>[...G.files.values()].filter(f=>/^accepted\//.test(f.app?.path||f.name||'')||/terms-/.test(JSON.stringify(f.app||{}))).length>0,3000);
 x=await browser('A');await enter(x.p);ok(await inside(x.p),'the same person in another browser');ok(await until(()=>devices()===2),'is a second device: '+devices());ok(total()===1,'and is not counted again: '+total());await x.c.close();
 // Others take the places, and one person the last.
 {const add=G.list.d.prepare("INSERT INTO people (id,name,email,terms,privacy,agreed,joined,seen,stop) VALUES (?,'','','x','x',1,1,?,?)");for(let i=0;i<499;i++)add.run('p'+i,Date.now(),'s'+i);forgetCounts();}G.placed=[];const before=folders('2002');
 x=await browser('B');await enter(x.p);const said=await x.p.locator('#doorMessage').textContent();ok(said==='Signups are full. The apps work without signing in.','full, a new person reads: '+said);ok(folders('2002')===before&&before===0,'nothing was made in their Drive');ok(!(await x.c.cookies()).some(c=>/notebooks-pass/.test(c.name)&&c.value),'and no sign-in was kept');ok(total()===500,'the count stays: '+total());await x.p.screenshot({path:`${OUT}/${E}-full.png`});
 await x.p.reload();await x.p.waitForFunction(()=>document.querySelector('#door.ask')&&!document.querySelector('#doorGo').disabled);ok(await x.p.locator('#door').isVisible(),'after a reload they are still outside');
 // Whoever is in stays in.
 await x.c.close();
 x=await browser('A');await enter(x.p);ok(await inside(x.p),'full, somebody who is in already gets in');await x.c.close();
 // Ten devices. The eleventh browser asks which one makes room; no tap logs out, one tap lets it in.
 {const id=G.list.d.prepare("SELECT id FROM people WHERE email='asha@example.test'").get().id,add=G.list.d.prepare('INSERT INTO devices VALUES (?,?,?,1,?)');for(let n=G.list.d.prepare('SELECT COUNT(*) AS n FROM devices WHERE person=?').get(id).n;n<10;n++)add.run(id,String(n).repeat(32).slice(0,32),'Mac',Date.now()-n*864e5);}
 x=await browser('A');await enter(x.p);await inside(x.p);const rows=x.p.locator('.devices>div');await rows.first().waitFor();ok(await rows.count()===10,'the eleventh browser lists the ten');await x.p.screenshot({path:`${OUT}/${E}-ten.png`});await x.p.locator('#dialogClose').click();await x.p.waitForFunction(()=>document.querySelector('#door.ask'));ok(devices()===10,'closing it logs out');
 await enter(x.p);await inside(x.p);await rows.first().waitFor();await rows.first().getByRole('button').click();await x.p.waitForTimeout(1500);ok(devices()===10&&!await x.p.locator('#door').count()&&!await x.p.locator('dialog[open]').count(),'one tap makes room');await x.c.close();
 // Whoever said yes to an earlier version may leave the new one for later.
 x=await browser('A');await enter(x.p);await inside(x.p);await x.p.waitForTimeout(3500);if(await rows.count())await x.p.locator('.devices button').first().click().catch(()=>{});
 await x.p.evaluate(()=>{const v=JSON.parse(localStorage.getItem('som-web-agreed'));for(const k in v)v[k]={terms:'2026-12-29',privacy:'2026-12-29'};localStorage.setItem('som-web-agreed',JSON.stringify(v));});for(const f of [...G.files.values()])if(/accepted/.test(f.app?.somPath||Buffer.from(/^wk1-([\w-]+)-/.exec(f.name||'')?.[1]||'','base64url').toString()))G.files.delete(f.id);
 await x.p.reload();await x.p.locator('#doorLater').waitFor();await x.p.screenshot({path:`${OUT}/${E}-later.png`});await x.p.locator('#doorLater').click();ok(await inside(x.p),'not now opens the notebooks');await x.p.reload();ok(await inside(x.p),'and today it is not asked again');await x.c.close();
 // Our server is down.
 G.noPlaces=true;x=await browser('C');ok(await enter(x.p)===2&&await inside(x.p),'our server is down: a new person gets in');await x.c.close();
 ok(!errs.length,'no errors '+errs.join(' | ').slice(0,300));ok(!G.odd.length,'no odd requests '+G.odd.slice(0,3).join(' | ').slice(0,300));
}catch(e){ok(false,'stopped: '+String(e.stack).slice(0,500));}
await b.close();stop?.close?.();process.exit(bad?1:0);

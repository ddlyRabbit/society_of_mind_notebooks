// Signing up stops at 500: a new person gets in and is counted once, a full house turns new people away
// and nobody else, and when our server is down people get in.   node places.mjs <engine>
import * as pw from 'playwright';import fs from 'node:fs';import {DatabaseSync} from 'node:sqlite';import {start,G,quiet} from './rig.mjs';import {onRequest as places} from '../../../functions/api/places.js';
const OUT=process.env.OUT,E=process.argv[2],U='https://notebooks.societyofmind.co/app/';fs.mkdirSync(OUT,{recursive:true});let bad=0;const lines=[],log=m=>{lines.push(m);console.log(m);fs.writeFileSync(OUT+'/places-'+E+'.txt',lines.join('\n')+'\n');},ok=(t,m)=>{if(!t)bad++;log((t?'pass ':'FAIL ')+m);};
const d=new DatabaseSync(':memory:'),prepare=sql=>{let a=[];const s={bind:(...x)=>{a=x;return s;},first:async()=>d.prepare(sql).get(...a)??null,run:()=>d.prepare(sql).run(...a)};return s;};
G.places={prepare,batch:async l=>l.map(s=>s.run())};G.secret='right';const total=()=>{try{return d.prepare('SELECT COALESCE(SUM(n),0) AS n FROM places').get().n;}catch{return 0;}};
Object.assign(G.people,{C:{permissionId:'3003',displayName:'Chitra Test',emailAddress:'chitra@example.test'}});
const stop=await start({cert:process.env.CERT,key:process.env.KEY}),b=await pw[E].launch({...(process.env.BROWSER_FILE?{executablePath:process.env.BROWSER_FILE}:{}),...(E==='firefox'?{firefoxUserPrefs:{'dom.disable_open_during_load':false}}:E==='chromium'?{args:process.env.BROWSER_ARGS?.split('|')||['--ignore-certificate-errors']}:{})});log('info '+E+' '+b.version());
const errs=[],until=async(f,ms=15000)=>{for(const end=Date.now()+ms;Date.now()<end;await new Promise(r=>setTimeout(r,100)))if(await f())return true;return false;},folders=id=>[...G.files.values()].filter(f=>f.owner===id).length;
const browser=async person=>{G.person=person;const c=await quiet(b).newContext({viewport:{width:1100,height:760},ignoreHTTPSErrors:true}),p=await c.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errs.push(e.message));await p.goto(U);await p.waitForFunction(()=>document.querySelector('#door.ask')&&!document.querySelector('#doorGo').disabled);return {c,p};};
/** Presses Sign in, says yes to the terms if they are asked. */
const enter=async p=>{await p.locator('#doorGo').click();const t=p.locator('#doorTerms label:not([hidden]) input');await Promise.race([t.first().waitFor().catch(()=>{}),p.locator('#door').waitFor({state:'detached'}).catch(()=>{}),p.locator('#doorMessage.bad').waitFor().catch(()=>{})]);let asked=0;if(await t.first().isVisible().catch(()=>false)){asked=await t.count();for(let i=0;i<asked;i++)await t.nth(i).check();}return asked;};
const inside=p=>p.locator('#door').waitFor({state:'detached'}).then(()=>true,()=>false);
try{
 let x=await browser('A');ok(await enter(x.p)===2&&await inside(x.p),'a new person signs up');ok(await until(()=>total()===1),'and is counted: '+total());ok(G.placed.join()==='GET ,POST {}','our server hears no name, account or note: '+G.placed.join(' then '));
 await x.p.reload();ok(await inside(x.p),'back in after a reload');await x.c.close();
 await until(()=>[...G.files.values()].filter(f=>/^accepted\//.test(f.app?.path||f.name||'')||/terms-/.test(JSON.stringify(f.app||{}))).length>0,3000);
 x=await browser('A');await enter(x.p);ok(await inside(x.p),'the same person in another browser');await x.p.waitForTimeout(500);ok(total()===1,'is not counted again: '+total());await x.c.close();
 // Others take the places, and one person the last.
 d.exec("INSERT INTO places VALUES ('2026-01-01', 498)");await places({request:new Request('https://notebooks.societyofmind.co/api/places',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}),env:{DB:G.places}});G.placed=[];const before=folders('2002');
 x=await browser('B');await enter(x.p);const said=await x.p.locator('#doorMessage').textContent();ok(said==='Signups are full. The apps work without signing in.','full, a new person reads: '+said);ok(folders('2002')===before&&before===0,'nothing was made in their Drive');ok(!(await x.c.cookies()).some(c=>/notebooks-pass/.test(c.name)&&c.value),'and no sign-in was kept');ok(total()===500,'the count stays: '+total());await x.p.screenshot({path:`${OUT}/${E}-full.png`});
 await x.p.reload();await x.p.waitForFunction(()=>document.querySelector('#door.ask')&&!document.querySelector('#doorGo').disabled);ok(await x.p.locator('#door').isVisible(),'after a reload they are still outside');
 // Whoever is in stays in.
 await x.c.close();
 x=await browser('A');await enter(x.p);ok(await inside(x.p),'full, somebody who is in already gets in');await x.c.close();
 // Our server is down.
 G.noPlaces=true;x=await browser('C');ok(await enter(x.p)===2&&await inside(x.p),'our server is down: a new person gets in');await x.c.close();
 ok(!errs.length,'no errors '+errs.join(' | ').slice(0,300));ok(!G.odd.length,'no odd requests '+G.odd.slice(0,3).join(' | ').slice(0,300));
}catch(e){ok(false,'stopped: '+String(e.stack).slice(0,500));}
await b.close();stop?.close?.();process.exit(bad?1:0);

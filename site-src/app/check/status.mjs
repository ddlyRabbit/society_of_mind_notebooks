// What the button in the corner says while someone writes, leaves the window and comes back.
//   node status.mjs <engine> [only look]   "look" writes down what it says and judges nothing.
import {chromium,firefox,webkit} from 'playwright';import fs from 'node:fs';import {start,G,account,quiet} from './rig.mjs';
const OUT=process.env.OUT,E=process.argv[2],LOOK=process.argv[3]==='look';fs.mkdirSync(OUT,{recursive:true});let bad=0;const lines=[],log=m=>{lines.push(m);console.log(m);fs.writeFileSync(OUT+'/status-'+E+'.txt',lines.join('\n')+'\n');},ok=(t,m)=>{if(!t&&!LOOK)bad++;log((LOOK?'saw  ':t?'pass ':'FAIL ')+m);};
const stop=await start({cert:process.env.CERT,key:process.env.KEY}),b=await {chromium,firefox,webkit}[E].launch(E==='firefox'?{firefoxUserPrefs:{'dom.disable_open_during_load':false}}:{});
const c=await quiet(b).newContext({viewport:{width:1280,height:860},ignoreHTTPSErrors:true}),p=await c.newPage(),errs=[];p.setDefaultTimeout(20000);p.on('pageerror',e=>errs.push(e.message));
try{
 // The page's own clock runs as usual, and can jump: a computer that slept, or a tab left for an hour.
 await p.clock.install();
 await p.addInitScript(()=>{let away=false;Object.defineProperty(document,'visibilityState',{get:()=>away?'hidden':'visible'});Object.defineProperty(document,'hidden',{get:()=>away});globalThis.leave=()=>{away=true;document.dispatchEvent(new Event('visibilitychange'));};globalThis.comeBack=()=>{away=false;document.dispatchEvent(new Event('visibilitychange'));};
  globalThis.said=[];document.addEventListener('DOMContentLoaded',()=>{const n=document.querySelector('#networkState');new MutationObserver(()=>said.push(n.textContent)).observe(n,{childList:true,characterData:true,subtree:true});});});
 const wait=ms=>p.waitForTimeout(ms),label=()=>p.locator('#networkState').textContent(),until=async(f,ms=20000)=>{for(const end=Date.now()+ms;Date.now()<end;await wait(100))if(await f())return true;return false;},said=async()=>[...new Set(await p.evaluate(()=>said.splice(0)))],settled=()=>until(async()=>await label()==='Synced');
 await p.goto('https://notebooks.societyofmind.co/app/');await p.waitForFunction(()=>!document.querySelector('#doorGo').disabled);await p.locator('#doorGo').click();
 const t=p.locator('#doorTerms input');for(let i=0;i<60;i++){if(await t.count()===2&&await t.first().isVisible()){await t.nth(0).check();await t.nth(1).check();break;}if(!await p.locator('#door').count())break;await wait(100);}await p.locator('#door').waitFor({state:'detached'});await wait(1200);
 if(!await p.locator('#library').isVisible())await p.locator('#libraryToggle').click();await p.locator('#newNotebook').click();await p.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await wait(400);await p.locator('#docName').fill('Star party');await p.locator('#docName').press('Enter');
 await settled();await wait(3000);await settled();await said();
 // Nothing changed: away for ten seconds, or ten minutes, and back.
 for(const gone of [10,10,600,600]){await p.evaluate(()=>leave());await p.clock.fastForward(gone*1000);await p.evaluate(()=>comeBack());await wait(4000);}
 let s=await said();ok(s.every(x=>x==='Synced')&&await label()==='Synced','back at the window four times, nothing changed: '+(s.join(' > ')||'no change'));
 // Writing.
 const f=await p.locator('#pageFrame').boundingBox(),stroke=async(y,hold=0)=>{await p.mouse.move(f.x+100,f.y+y);await p.mouse.down();for(let i=0;i<20;i++)await p.mouse.move(f.x+100+i*5,f.y+y+12*Math.sin(i/2));if(hold)await wait(hold);await p.mouse.up();};
 await p.getByRole('button',{name:'Draw',exact:true}).first().click();for(let i=0;i<5;i++){await stroke(200+i*30);await wait(600);}await wait(500);await settled();await wait(500);s=await said();ok(s.every(x=>x==='Syncing…'||x==='Synced')&&await label()==='Synced','writing: '+s.join(' > '));
 // A sync that comes due in the middle of a long stroke.
 await stroke(380);await stroke(420,4000);const at=Date.now(),done=await until(async()=>await label()==='Synced',30000);await wait(300);ok(done&&Date.now()-at<15000,'after a stroke longer than the pause: '+await label()+' after '+Math.round((Date.now()-at)/1000)+' s');await until(async()=>await label()==='Synced',70000);await said();
 // Drive does not answer: once, then for longer.
 G.broken=1;await p.evaluate(()=>{leave();comeBack();});await wait(7000);s=await said();ok(!s.includes('Sync failed')&&await label()==='Synced','one request fails: '+s.join(' > '));await until(async()=>await label()==='Synced',70000);await said();
 G.broken=1e9;await p.evaluate(()=>{leave();comeBack();});await wait(7000);s=await said();ok(await label()==='Sync failed','Drive is down: '+s.join(' > ')+' ('+await p.locator('#networkState').getAttribute('title')+')');await p.screenshot({path:`${OUT}/status-${E}-failed.png`});
 G.broken=0;await account(p);await p.locator('#networkState').click();await until(async()=>await label()==='Synced',8000);ok(await label()==='Synced','and once it is back, one press: '+await label());await said();
 // Google's hour is over.
 await p.evaluate(()=>leave());await p.clock.fastForward(62*60*1000);await p.evaluate(()=>comeBack());await wait(6000);s=await said();ok(await label()==='Sign in to sync','back after the hour: '+s.join(' > ')+'; the bar '+(await p.locator('.again').isVisible()?'shows':'is hidden'));await p.screenshot({path:`${OUT}/status-${E}-hour.png`});
 await stroke(480);await wait(3000);ok(await label()==='Sign in to sync','writing does not hide it: '+await label());
 if(!LOOK){await account(p);await p.locator('#networkState').click();await settled();await wait(6000);ok(await label()==='Synced'&&!await p.locator('.again').isVisible(),'one press signs in and syncs: '+await label());}
 // Everything written is in Drive: a second browser gets it.
 if(!LOOK){const q=await (await quiet(b).newContext({viewport:{width:1280,height:860},ignoreHTTPSErrors:true})).newPage();await q.goto('https://notebooks.societyofmind.co/app/');await q.waitForFunction(()=>!document.querySelector('#doorGo').disabled);await q.locator('#doorGo').click();await q.locator('#door').waitFor({state:'detached'});if(!await q.locator('#library').isVisible())await q.locator('#libraryToggle').click();await q.locator('#documents .document',{hasText:'Star party'}).click();await q.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await q.waitForTimeout(2500);
  const ink=x=>x.evaluate(()=>{let n=0;for(const k of [document.querySelector('#inkCanvas'),document.querySelector('#baseInkCanvas')])if(k?.width){const d=k.getContext('2d').getImageData(0,0,k.width,k.height).data;for(let i=3;i<d.length;i+=4)if(d[i])n++;}return n;}),[x,y]=[await ink(p),await ink(q)];ok(x>200&&Math.abs(x-y)<x*.05,'a second browser has every stroke: '+x+' and '+y+' dots');}
}catch(e){ok(false,'stopped: '+e.message.slice(0,400));if(LOOK)log('stopped');await p.screenshot({path:`${OUT}/status-${E}-stopped.png`}).catch(()=>{});}
for(const x of new Set(errs))ok(false,'error '+x);await b.close();stop();log(bad+' failures');process.exit(bad?1:0);

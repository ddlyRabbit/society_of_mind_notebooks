// Every notebook opens with its heading in view: new ones, ones left and opened again, after a reload and on
// a device that gets them from Drive. The page a reader has scrolled to stays where it is.
import * as pw from 'playwright';import fs from 'node:fs';import {start,G} from './rig.mjs';
const OUT=process.env.OUT,E=process.argv[2];fs.mkdirSync(OUT,{recursive:true});let bad=0;const lines=[],log=m=>{lines.push(m);console.log(m);fs.writeFileSync(OUT+'/open-'+E+'.txt',lines.join('\n')+'\n');},ok=(t,m)=>{if(!t)bad++;log((t?'pass ':'FAIL ')+m);};
const stop=await start({cert:process.env.CERT,key:process.env.KEY}),b=await pw[E].launch({...(process.env.BROWSER_FILE?{executablePath:process.env.BROWSER_FILE,args:['--no-sandbox']}:{}),...(E==='firefox'?{firefoxUserPrefs:{'dom.disable_open_during_load':false}}:{})});
const APP='https://notebooks.societyofmind.co/app/';
async function device(viewport){
 const c=await b.newContext({viewport,ignoreHTTPSErrors:true}),p=await c.newPage(),wait=ms=>p.waitForTimeout(ms),errs=[];p.setDefaultTimeout(20000);p.on('pageerror',e=>errs.push(e.message));
 const signIn=async()=>{await p.waitForFunction(()=>{const d=document.querySelector('#door');return !d||d.classList.contains('ask')&&!document.querySelector('#doorGo').disabled;});if(await p.locator('#door').count()){await p.locator('#doorGo').click();const t=p.locator('#doorTerms input');for(let i=0;i<60;i++){if(await t.count()===2&&await t.first().isVisible()){await t.nth(0).check();await t.nth(1).check();break;}if(!await p.locator('#door').count())break;await wait(100);}}await p.locator('#door').waitFor({state:'detached'});await wait(600);};
 const drawer=async()=>{if(!await p.locator('#library').isVisible())await p.locator('#libraryToggle').click();await wait(300);},shut=async()=>{if(viewport.width<700&&await p.locator('#closeLibrary').isVisible()){await p.locator('#closeLibrary').click();await wait(300);}};
 // Still for ten frames: whatever moves the page after opening has happened.
 const settled=async title=>{await p.waitForFunction(t=>document.querySelector('#pageFrame')?.dataset.pageReady==='true'&&(t===null||document.querySelector('#docName')?.value===t),title);await p.evaluate(async()=>{const a=document.querySelector('#pageArea');for(let last=-1,n=0;n<10;){await new Promise(requestAnimationFrame);const now=a.scrollTop+'/'+a.scrollHeight;n=now===last?n+1:0;last=now;}});await wait(250);};
 const fresh=async title=>{await drawer();await p.locator('#newNotebook').click();await p.waitForFunction(()=>document.querySelector('#docName')?.value.startsWith('Untitled')||document.querySelector('#docName')?.value==='');await settled(null);const first=await top();await p.locator('#docName').fill(title);await p.locator('#docName').press('Enter');await wait(300);await shut();return first;};
 const open=async title=>{await drawer();await p.locator('#documents .document',{hasText:title}).first().click();await settled(title);await shut();return top();};
 const top=()=>p.evaluate(()=>{const a=document.querySelector('#pageArea'),r=a.getBoundingClientRect(),h=document.querySelector('#docName').getBoundingClientRect();return {scrolled:Math.round(a.scrollTop),hidden:h.top<r.top-1||h.bottom>r.bottom+1,height:document.querySelector('#titleBlock').offsetHeight};});
 const synced=async()=>{for(let i=0,k=0;i<600;i++){k=/^Synced/.test(await p.locator('#networkState').innerText())?k+1:0;if(k>12)return;await wait(100);}throw Error('not synced: '+await p.locator('#networkState').innerText());};
 return {c,p,wait,signIn,drawer,shut,settled,fresh,open,top,synced,errs,tab:async n=>{await p.getByRole('button',{name:n,exact:true}).first().click();await wait(250);},shot:n=>p.screenshot({path:`${OUT}/open-${E}-${viewport.width}-${n}.png`})};
}
const at=(v,m)=>ok(v.scrolled===0&&!v.hidden,m+(v.scrolled||v.hidden?` (moved ${v.scrolled} px, title block ${v.height} px)`:''));
for(const [tag,viewport] of [['desktop',{width:1280,height:860}],['phone',{width:390,height:844}]]){G.files.clear();const d=await device(viewport),{p}=d;let d2;
 try{
  await p.goto(APP);await d.signIn();
  at(await d.fresh('Plain'),tag+' a new notebook');
  at(await d.fresh('With headings'),tag+' a second new notebook');
  await d.tab('Insert');await p.locator('#insertText').click();let f=await p.locator('#pageFrame').boundingBox();await p.mouse.click(f.x+110,f.y+150);await d.wait(300);await p.locator('#heading1').click();await p.keyboard.type('First heading');await p.keyboard.press('Escape');await d.wait(900);
  at(await d.fresh('With meeting'),tag+' a third new notebook');await d.tab('Insert');await p.locator('#addMeeting').click();const t=p.getByPlaceholder('Meeting title');await t.waitFor();await t.fill('Garden plan');await d.wait(1200);
  await d.shot('made');
  await p.locator('#pdfInput').setInputFiles(new URL('../../capture/moon.pdf',import.meta.url).pathname);await p.waitForFunction(()=>/moon/i.test(document.querySelector('#docName')?.value||''));await d.settled(null);const pdf=await p.locator('#docName').inputValue();at(await d.top(),tag+' a PDF just imported');await d.shut();
  for(const n of ['Plain','With headings','With meeting',pdf,'With headings','Plain'])at(await d.open(n),tag+' opened from the list: '+n);await d.shot('opened');
  await p.reload();await d.signIn();await d.settled('Plain');at(await d.top(),tag+' after a reload');
  // The window changes size while the heading shows.
  await p.setViewportSize({width:viewport.width-90,height:viewport.height-120});await d.settled(null);at(await d.top(),tag+' in a narrower window');await p.setViewportSize(viewport);await d.settled(null);at(await d.top(),tag+' and wide again');
  await d.synced();d2=await device(viewport);await d2.p.goto(APP);await d2.signIn();await d2.synced();
  for(const n of ['With headings','With meeting','Plain',pdf])at(await d2.open(n),tag+' on another device, from Drive: '+n);
  // Someone who has begun to scroll is not moved when the part above the first page grows.
  const grow=()=>p.evaluate(()=>{const n=document.createElement('div');n.style.height='160px';document.querySelector('#titleBlock').append(n);}),first=()=>p.evaluate(()=>{const a=document.querySelector('#pageArea');return {page:Math.round(document.querySelector('#pageFrame').getBoundingClientRect().top),scrolled:Math.round(a.scrollTop)};}),to=async y=>{await p.evaluate(y=>{document.querySelector('#pageArea').scrollTop=y;},y);await d.wait(400);};
  await d.open(pdf);await p.evaluate(()=>{document.querySelector('#pageArea').scrollTop=300;});for(let i=0;i<8;i++){await d.wait(60);log('  probe '+JSON.stringify(await p.evaluate(()=>{const a=document.querySelector('#pageArea');return [a.scrollTop,a.scrollHeight,a.clientHeight,document.querySelector('#titleBlock').offsetHeight,document.querySelector('#pageFrame').getBoundingClientRect().top];})));}let was=await first();await grow();for(let i=0;i<8;i++){await d.wait(60);log('  grown '+JSON.stringify(await p.evaluate(()=>{const a=document.querySelector('#pageArea');return [a.scrollTop,a.scrollHeight,a.clientHeight,document.querySelector('#titleBlock').offsetHeight,document.querySelector('#pageFrame').getBoundingClientRect().top];})));}let now=await first();ok(was.scrolled===300&&now.scrolled>was.scrolled&&Math.abs(now.page-was.page)<=1,tag+` reading further down, the page stays put when the contents grow (${was.scrolled} to ${now.scrolled}, moved ${now.page-was.page} px)`);
  await to(30);was=await first();await grow();await d.wait(400);now=await first();ok(was.scrolled===30&&now.scrolled===30,tag+' and so does the heading when that is what is read');
 }catch(e){ok(false,tag+' stopped: '+e.message.slice(0,500));await d.shot('stopped').catch(()=>{});}
 for(const x of new Set([...d.errs,...d2?.errs||[]]))ok(false,tag+' error '+x);await d2?.c.close();await d.c.close();}
await b.close();stop();log(bad+' failures');process.exit(bad?1:0);

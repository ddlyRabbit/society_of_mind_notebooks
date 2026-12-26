// Walks the web app the way a person would, in three engines and two sizes.
import {chromium,firefox,webkit,devices} from 'playwright';import fs from 'node:fs';import {createRequire} from 'node:module';import {start,G} from './rig.mjs';
const {AxeBuilder}=createRequire(import.meta.url)('@axe-core/playwright');
const OUT=process.env.OUT,E=process.argv[2],U='https://notebooks.societyofmind.co/app/';fs.mkdirSync(OUT,{recursive:true});let bad=0;const lines=[],log=m=>{lines.push(m);console.log(m);fs.writeFileSync(OUT+'/web-'+E+'.txt',lines.join('\n')+'\n');},ok=(t,m)=>{if(!t)bad++;log((t?'pass ':'FAIL ')+m);};
const stop=await start({cert:process.env.CERT,key:process.env.KEY}),kind={chromium,firefox,webkit}[E],b=await kind.launch(E==='firefox'?{firefoxUserPrefs:{'dom.disable_open_during_load':false}}:{});log('info '+E+' '+b.version());
const sizes={desktop:{viewport:{width:1280,height:860}},phone:E==='firefox'?{viewport:{width:390,height:844}}:devices[E==='webkit'?'iPhone 14':'Pixel 7']};
for(const [size,opt] of Object.entries(sizes)){G.files.clear();G.person='A';G.deny=false;G.life=3600;G.asked=[];G.calls=[];G.odd=[];const tag=size;
 const c=await b.newContext({...opt,ignoreHTTPSErrors:true}),p=await c.newPage(),errs=[],shot=n=>p.screenshot({path:`${OUT}/${E}-${size}-${n}.png`});p.setDefaultTimeout(20000);
 p.on('pageerror',e=>errs.push('error '+e.message));p.on('console',m=>{if(m.type()==='error'||/Content.Security|refused/i.test(m.text()))errs.push('console '+m.text().slice(0,300));});const outside=new Set();c.on('request',r=>{const h=new URL(r.url()).hostname;if(h&&!['notebooks.societyofmind.co','accounts.google.com','www.googleapis.com'].includes(h))outside.add(h);});
 try{
  const dbs=()=>p.evaluate(async()=>indexedDB.databases?(await indexedDB.databases()).map(d=>d.name):[]),names=()=>p.locator('#documents .document').allInnerTexts();
  const drawer=async()=>{if(!await p.locator('#library').isVisible())await p.locator('#libraryToggle').click();await p.waitForTimeout(400);};
  await p.goto(U);const go=p.locator('#doorGo');await p.waitForFunction(()=>!document.querySelector('#doorGo').disabled);await shot('1-door');
  ok(await p.getByRole('button',{name:'Continue with Google'}).isVisible()&&!await p.locator('#library').isVisible()&&!await p.locator('#welcome').isVisible(),tag+' only the sign-in screen shows');
  ok(!(await dbs()).length&&!await p.evaluate(()=>performance.getEntriesByType('resource').some(r=>/src\/app\.js/.test(r.name)&&r.initiatorType!=='other')),tag+' no notebook store and no app before sign-in');
  ok(!G.calls.length,tag+' Drive not touched before sign-in');
  if(E!=='firefox'||size==='desktop'){const r=await new AxeBuilder({page:p}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();ok(!r.violations.length,tag+' sign-in screen accessibility '+r.violations.map(v=>v.id+' '+v.nodes[0].target).join(', '));}
  ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),tag+' sign-in screen fits');
  G.deny=true;await go.click();await p.waitForFunction(()=>/closed/.test(document.querySelector('#doorMessage').textContent));ok(!await p.locator('#library').isVisible()&&await go.isEnabled(),tag+' closing Google’s window keeps the app shut');await shot('2-closed');G.deny=false;
  await go.click();await p.locator('#door').waitFor({state:'detached'});ok(true,tag+' signed in');
  ok(G.asked.at(-1).scope==='https://www.googleapis.com/auth/drive.file',tag+' asks only for its own files');
  for(let i=0;i<4;i++){const d=p.locator('dialog[open]');if(!await d.isVisible().catch(()=>false)){await p.waitForTimeout(500);continue;}await shot('3-first-dialog');const en=d.getByRole('button',{name:'English',exact:true});if(await en.isVisible())await en.click();else await p.keyboard.press('Escape');await p.waitForTimeout(300);}
  await drawer();await shot('4-library');ok((await p.locator('#storagePanel').innerText()).includes('Google Drive'),tag+' library says where notes are saved');
  ok(!await p.locator('dialog[open],.tour').first().isVisible().catch(()=>false),size+' opens with nothing in the way');
  await p.locator('#newNotebook').click();await p.waitForTimeout(1500);if(await p.locator('dialog[open]').isVisible())await shot('5-new'),await p.locator('dialog[open]').getByRole('button').filter({hasText:/Blank|Create|Done/}).first().click().catch(()=>{});
  await p.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');for(let i=0;i<3&&await p.locator('.som-tour').isVisible().catch(()=>false);i++){await p.keyboard.press('Escape');await p.waitForTimeout(300);}
  const n=p.locator('#docName');await n.fill('Asha moon notes');await n.press('Enter');await p.waitForTimeout(300);
  const f=await p.locator('#pageFrame').boundingBox();await p.locator('#pen').click().catch(()=>{});await p.mouse.move(f.x+60,f.y+90);await p.mouse.down();for(let i=0;i<30;i++)await p.mouse.move(f.x+60+i*5,f.y+90+20*Math.sin(i/3));await p.mouse.up();
  for(let i=0;i<60&&[...G.files.values()].filter(x=>x.owner==='1001').length<3;i++)await p.waitForTimeout(500);ok([...G.files.values()].filter(x=>x.owner==='1001').length>=3,tag+' notes reach Drive: '+[...G.files.values()].length+' files');await shot('6-page');
  ok((await dbs()).every(x=>/~[0-9a-f]{24}$/.test(x)||/search/.test(x)),tag+' stores belong to this account '+(await dbs()).join(' '));
  const kept=await p.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage}));ok(!/t-1001|access_token/.test(kept),tag+' the Google pass is never saved');
  // Reload: one tap, no chooser.
  await p.reload();await p.waitForFunction(()=>!document.querySelector('#doorGo').disabled);ok(await p.getByRole('button',{name:'Continue as Asha Test'}).isVisible()&&!await p.locator('#library').isVisible(),tag+' reload asks again, by name');await shot('7-again');await go.click();await p.locator('#door').waitFor({state:'detached'});ok(G.asked.at(-1).prompt===''&&G.asked.at(-1).hint==='asha@example.test',tag+' second time skips the account list');
  await p.waitForTimeout(1200);await drawer();ok((await names()).some(x=>x.includes('Asha moon notes')),tag+' notebook is back');
  // Sign out, then someone else.
  await p.getByRole('button',{name:'Logout'}).click();await p.locator('#doorGo').waitFor();await p.waitForFunction(()=>!document.querySelector('#doorGo').disabled);ok(await p.getByRole('button',{name:'Continue with Google'}).isVisible()&&!await p.locator('#library').isVisible(),tag+' sign out returns to the sign-in screen');ok(!/asha/i.test(await p.locator('body').innerText()),tag+' nothing of theirs is left on screen');
  G.person='B';await go.click();await p.locator('#door').waitFor({state:'detached'});await p.waitForTimeout(1500);await drawer();const other=await p.locator('#library').innerText();ok(!/Asha/.test(other)&&!(await names()).length,tag+' the next person sees none of it');await shot('8-other-person');ok(![...G.files.values()].some(x=>x.owner==='2002'&&x.body&&x.name.length>200),tag+' nothing copied across');
  // Trash takes one press and asks nothing. Deleting for good asks once.
  await p.locator('#newNotebook').click();await p.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await drawer();const asked=[];p.on('dialog',d=>{asked.push(d.message());void d.accept();});
  await p.locator('#library').getByRole('button',{name:/Trash|Delete/}).filter({hasText:'×'}).first().click();await p.waitForFunction(()=>/Moved to Trash/.test(document.querySelector('#toast').textContent));await p.waitForTimeout(400);ok(!(await names()).length&&!asked.length&&!await p.locator('dialog[open]').isVisible(),tag+' one press moves a notebook to Trash');
  await drawer();await p.locator('#trashOpen').click();await p.getByRole('button',{name:'Delete for good'}).click();await p.getByText('Trash is empty.').waitFor();ok(asked.length===1,tag+' deleting for good asks once: '+asked);await shot('9-trash');await p.keyboard.press('Escape');
  // The first person on a fresh browser gets their notes from Drive.
  const c2=await b.newContext({...opt,ignoreHTTPSErrors:true}),q=await c2.newPage();q.setDefaultTimeout(20000);G.person='A';await q.goto(U);await q.waitForFunction(()=>!document.querySelector('#doorGo').disabled);await q.locator('#doorGo').click();await q.locator('#door').waitFor({state:'detached'});await q.waitForTimeout(3500);await q.keyboard.press('Escape');if(!await q.locator('#library').isVisible())await q.locator('#libraryToggle').click();await q.locator('#documents .document').filter({hasText:'Asha moon notes'}).waitFor();ok(true,tag+' notes arrive in another browser');await q.locator('#documents .document').filter({hasText:'Asha moon notes'}).click();await q.waitForTimeout(2500);await q.screenshot({path:`${OUT}/${E}-${size}-9-elsewhere.png`});await c2.close();
  // A pass that runs out while writing.
  G.person='B';await p.reload();G.life=95;await p.waitForFunction(()=>!document.querySelector('#doorGo').disabled);await go.click();await p.locator('#door').waitFor({state:'detached'});await p.locator('.again').waitFor({timeout:60000});await shot('10-ran-out');ok(await p.locator('#library,#editor,#welcome').first().isVisible(),tag+' writing goes on when the pass runs out');G.life=3600;await p.locator('.again button').click();await p.locator('.again').waitFor({state:'hidden'});ok(true,tag+' one tap carries on');
  ok(!outside.size,tag+' talks only to this site and Google '+[...outside]);ok(!G.odd.length,tag+' no odd requests '+G.odd.slice(0,4).join(' | '));
 }catch(e){ok(false,tag+' stopped: '+e.message.slice(0,500)+' odd '+G.odd.slice(0,3));await shot('stopped').catch(()=>{});}
 for(const x of new Set(errs))ok(/401|404/.test(x)||/service.?worker|SSL|certificate/i.test(x),tag+' '+x);
 await c.close();await new Promise(r=>setTimeout(r,2500));}
await b.close();stop();log(bad+' failures');process.exit(bad?1:0);

// Walks the web app the way a person would, in three engines and two sizes.
import {chromium,firefox,webkit,devices} from 'playwright';import fs from 'node:fs';import {createRequire} from 'node:module';import {start,G,drawer as openDrawer,account,linkField,trashFirst,quiet} from './rig.mjs';
const {AxeBuilder}=createRequire(import.meta.url)('@axe-core/playwright');
const TERMS=/TERMS="([^"]*)"/.exec(fs.readFileSync(new URL('../../../site/app/src/web-cloud-config.js',import.meta.url),'utf8'))[1];
const OUT=process.env.OUT,E=process.argv[2],U='https://notebooks.societyofmind.co/app/';fs.mkdirSync(OUT,{recursive:true});let bad=0;const lines=[],log=m=>{lines.push(m);console.log(m);fs.writeFileSync(OUT+'/web-'+E+'.txt',lines.join('\n')+'\n');},ok=(t,m)=>{if(!t)bad++;log((t?'pass ':'FAIL ')+m);};
const stop=await start({cert:process.env.CERT,key:process.env.KEY}),kind={chromium,firefox,webkit}[E],b=await kind.launch(E==='firefox'?{firefoxUserPrefs:{'dom.disable_open_during_load':false}}:{});log('info '+E+' '+b.version());
const sizes={desktop:{viewport:{width:1280,height:860}},phone:E==='firefox'?{viewport:{width:390,height:844}}:devices[E==='webkit'?'iPhone 14':'Pixel 7']};
for(const [size,opt] of Object.entries(sizes)){if(process.env.SIZE&&process.env.SIZE!==size)continue;G.files.clear();G.person='A';G.deny=false;G.life=3600;G.asked=[];G.calls=[];G.odd=[];const tag=size;
 const c=await quiet(b).newContext({...opt,ignoreHTTPSErrors:true}),p=await c.newPage(),errs=[],shot=n=>p.screenshot({path:`${OUT}/${E}-${size}-${n}.png`});p.setDefaultTimeout(20000);
 p.on('pageerror',e=>errs.push('error '+e.message));p.on('console',m=>{if(m.type()==='error'||/Content.Security|refused/i.test(m.text()))errs.push('console '+m.text().slice(0,300));});const outside=new Set();c.on('request',r=>{const h=new URL(r.url()).hostname;if(h&&!['notebooks.societyofmind.co','accounts.google.com','www.googleapis.com'].includes(h))outside.add(h);});
 try{
  const dbs=()=>p.evaluate(async()=>indexedDB.databases?(await indexedDB.databases()).map(d=>d.name):[]),names=()=>p.locator('#documents .document').allInnerTexts();
  const drawer=()=>openDrawer(p);
  await p.goto(U);const go=p.locator('#doorGo');await p.waitForFunction(()=>!document.querySelector('#doorGo').disabled);await shot('1-door');
  ok(await p.getByRole('button',{name:'Continue with Google'}).isVisible()&&!await p.locator('#library').isVisible()&&!await p.locator('#welcome').isVisible(),tag+' only the sign-in screen shows');
  ok(!(await dbs()).length&&!await p.evaluate(()=>performance.getEntriesByType('resource').some(r=>/src\/app\.js/.test(r.name)&&r.initiatorType!=='other')),tag+' no notebook store and no app before sign-in');
  ok(!G.calls.length,tag+' Drive not touched before sign-in');
  if(E!=='firefox'||size==='desktop'){const r=await new AxeBuilder({page:p}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();ok(!r.violations.length,tag+' sign-in screen accessibility '+r.violations.map(v=>v.id+' '+v.nodes[0].target).join(', '));}
  ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),tag+' sign-in screen fits');
  G.deny=true;await go.click();await p.waitForFunction(()=>/closed/.test(document.querySelector('#doorMessage').textContent));ok(!await p.locator('#library').isVisible()&&await go.isEnabled(),tag+' closing Google’s window keeps the app shut');await shot('2-closed');G.deny=false;
  await go.click();const terms=p.locator('#doorTerms input');const both=async()=>{await terms.first().waitFor();for(const i of [0,1])await terms.nth(i).check();};if(TERMS){await terms.first().waitFor();ok(await terms.count()===2&&!await terms.nth(0).isChecked()&&!await terms.nth(1).isChecked()&&!await p.locator('#library').isVisible(),tag+' the first sign-in shows two empty boxes');await shot('2-terms');await terms.nth(0).check();await p.waitForTimeout(700);ok(!await p.locator('#library').isVisible(),tag+' one box is not enough');await terms.nth(1).check();}await p.locator('#door').waitFor({state:'detached'});ok(true,tag+' signed in');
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
  const kept=await p.evaluate(()=>Object.entries({...localStorage,...sessionStorage}).filter(([,v])=>/t-1001|access_token/.test(v)).map(([k])=>k));ok(kept.join()==='som-web-account',tag+' the Google pass is kept in one place: '+kept);
  // Firefox rejects intermediate 308 responses as redirects. Exercise the
  // actual browser transport and lose the final reply after Drive saved it.
  if(E==='firefox'&&size==='desktop'){
   const transfer=await p.evaluate(async()=>{
    const {uploadPrivate,readPrivate,sha256}=await import('./src/cloud.js');
    const bytes=new Uint8Array(9*1024*1024);bytes[0]=19;bytes[bytes.length-1]=7;
    const path='a/'+await sha256(bytes)+'.bin',send=window.fetch;
    let puts=0;
    window.fetch=async(url,options)=>{
     const response=await send(url,options);
     if(options?.method==='PUT'&&String(url).includes('/upload/drive/')&&++puts===1)
      throw new TypeError('Upload response lost');
     return response;
    };
    try{
     const saved=await uploadPrivate('google',path,bytes);
     const read=await readPrivate('google',path,{entry:saved});
     return {puts,verified:await sha256(read)===await sha256(bytes)};
    }finally{window.fetch=send;}
   });
   ok(transfer.puts===1&&transfer.verified,tag+' large Drive upload survives a lost receipt without repeating the write');
  }
  // A pasted link becomes a PDF in the library, by way of our server.
  const link=await linkField(p);ok(await p.locator('.asidehead .mark').evaluate(i=>i.complete&&i.naturalWidth>0),tag+' the logo shows in the library');await link.fill('http://papers.skyclub.org/page');await p.locator('#linkSave').click();await p.waitForFunction(()=>/leads to a web page, not to a PDF/.test(document.querySelector('#linkStatus').textContent));await shot('6-link-page');
  await link.fill('papers.skyclub.org/moon.pdf');await p.locator('#linkSave').click();await p.waitForFunction(()=>/Imported/.test(document.querySelector('#toast').textContent)&&!document.querySelector('#linkStatus').textContent);ok((await names()).some(x=>/moon/i.test(x)&&!/Asha/.test(x)),tag+' a pasted link is in the library: '+(await names()).join(' / ').replace(/\s+/g,' '));ok(G.links.every(x=>x.startsWith('https://')),tag+' always over https');await drawer();await p.locator('#documents .document').filter({hasText:/^((?!Asha)[\s\S])*moon/i}).first().click();await p.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await p.waitForTimeout(1500);await shot('6-link');
  // Reload: the app just opens. signed-in.mjs has the rest.
  const taps=G.asked.length;await p.reload();await p.locator('#door').waitFor({state:'detached'});ok(G.asked.length===taps,tag+' a reload opens the app, no sign-in');await shot('7-again');
  await p.waitForTimeout(1200);await drawer();ok((await names()).some(x=>x.includes('Asha moon notes')),tag+' notebook is back');
  // Sign out, then someone else.
  await account(p);await p.getByRole('button',{name:'Logout'}).click();await p.locator('#doorGo').waitFor();await p.waitForFunction(()=>!document.querySelector('#doorGo').disabled);ok(await p.getByRole('button',{name:'Continue with Google'}).isVisible()&&!await p.locator('#library').isVisible(),tag+' sign out returns to the sign-in screen');ok(!/asha/i.test(await p.locator('body').innerText()),tag+' nothing of theirs is left on screen');ok(await p.evaluate(()=>localStorage.getItem('som-web-account')===null),tag+' signing out forgets the sign-in');
  G.person='B';await go.click();if(TERMS)await both();await p.locator('#door').waitFor({state:'detached'});await p.waitForTimeout(1500);await drawer();const other=await p.locator('#library').innerText();ok(!/Asha/.test(other)&&!(await names()).length,tag+' the next person sees none of it');await shot('8-other-person');ok(![...G.files.values()].some(x=>x.owner==='2002'&&x.body&&x.name.length>200),tag+' nothing copied across');
  // Trash takes one press and asks nothing. Deleting for good asks once.
  await p.locator('#newNotebook').click();await p.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await drawer();const asked=[];p.on('dialog',d=>{asked.push(d.message());void d.accept();});
  await trashFirst(p);await p.waitForFunction(()=>/Moved to Trash/.test(document.querySelector('#toast').textContent));await p.waitForTimeout(400);ok(!(await names()).length&&!asked.length&&!await p.locator('dialog[open]').isVisible(),tag+' one press moves a notebook to Trash');
  await account(p);await p.locator('#trashOpen').click();await p.getByRole('button',{name:'Delete for good'}).click();await p.getByText('Trash is empty.').waitFor();ok(asked.length===1,tag+' deleting for good asks once: '+asked);await shot('9-trash');await p.keyboard.press('Escape');
  // The first person on a fresh browser gets their notes from Drive.
  const c2=await quiet(b).newContext({...opt,ignoreHTTPSErrors:true}),q=await c2.newPage();q.setDefaultTimeout(20000);G.person='A';await q.goto(U);await q.waitForFunction(()=>!document.querySelector('#doorGo').disabled);await q.locator('#doorGo').click();await q.locator('#door').waitFor({state:'detached'});await q.waitForTimeout(3500);await q.keyboard.press('Escape');if(!await q.locator('#library').isVisible())await q.locator('#libraryToggle').click();await q.locator('#documents .document').filter({hasText:'Asha moon notes'}).waitFor();ok(true,tag+' notes arrive in another browser');await q.locator('#documents .document').filter({hasText:'Asha moon notes'}).click();await q.waitForTimeout(2500);await q.screenshot({path:`${OUT}/${E}-${size}-9-elsewhere.png`});
  // Taking the yes back: one sign-in, and the record is gone everywhere. The notes are not touched.
  if(TERMS){const mine=()=>[...G.files.values()].filter(x=>x.owner==='1001').length,had=mine(),w=await c2.newPage();w.setDefaultTimeout(20000);await w.goto(U+'#withdraw');await w.waitForFunction(()=>!document.querySelector('#doorGo').disabled);ok(await w.getByRole('heading',{name:'Withdraw your consent'}).isVisible(),tag+' the withdraw page says what it does');await w.locator('#doorGo').click();await w.getByText('Your consent is withdrawn').waitFor();await w.screenshot({path:`${OUT}/${E}-${size}-9-withdrawn.png`});ok(mine()===had-2,tag+' both records are gone from Drive, the notes are not: '+had+' to '+mine());
   await w.goto('about:blank');await w.goto(U);await w.waitForFunction(()=>!document.querySelector('#doorGo').disabled);await w.locator('#doorGo').click();const t=w.locator('#doorTerms input');await t.first().waitFor();ok(await t.count()===2,tag+' and the next sign-in asks for both again');await t.nth(0).check();await t.nth(1).check();await w.locator('#door').waitFor({state:'detached'});await w.waitForTimeout(1500);ok(mine()===had,tag+' and saves both again');}
  await c2.close();
  // A pass that runs out while writing.
  G.person='B';await p.evaluate(()=>localStorage.removeItem('som-web-account'));await p.reload();G.life=95;await p.waitForFunction(()=>!document.querySelector('#doorGo').disabled);await go.click();await p.locator('#door').waitFor({state:'detached'});await p.locator('.again').waitFor({timeout:60000});await shot('10-ran-out');ok(await p.locator('#library,#editor,#welcome').first().isVisible(),tag+' writing goes on when the pass runs out');G.life=3600;await p.locator('.again button').click();await p.locator('.again').waitFor({state:'hidden'});ok(true,tag+' one tap carries on');
  ok(!outside.size,tag+' talks only to this site and Google '+[...outside]);ok(!G.odd.length,tag+' no odd requests '+G.odd.slice(0,4).join(' | '));
 }catch(e){ok(false,tag+' stopped: '+e.message.slice(0,500)+' odd '+G.odd.slice(0,3));await shot('stopped').catch(()=>{});}
 for(const x of new Set(errs))ok(/401|404|415/.test(x)||/service.?worker|SSL|certificate/i.test(x),tag+' '+x);
 await c.close();await new Promise(r=>setTimeout(r,2500));}
await b.close();stop();log(bad+' failures');process.exit(bad?1:0);

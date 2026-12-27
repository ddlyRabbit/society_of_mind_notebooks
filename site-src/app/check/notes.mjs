// Everyday writing, and every fault people have reported, tried again in each engine and two sizes.
import {chromium,firefox,webkit} from 'playwright';import fs from 'node:fs';import {start,G} from './rig.mjs';
const {PDFDocument}=await import(new URL('../../../site/app/vendor/pdf-lib.mjs',import.meta.url));
const OUT=process.env.OUT,E=process.argv[2];fs.mkdirSync(OUT,{recursive:true});let bad=0;const lines=[],log=m=>{lines.push(m);console.log(m);fs.writeFileSync(OUT+'/notes-'+E+'.txt',lines.join('\n')+'\n');},ok=(t,m)=>{if(!t)bad++;log((t?'pass ':'FAIL ')+m);};
const stop=await start({cert:process.env.CERT,key:process.env.KEY}),b=await {chromium,firefox,webkit}[E].launch(E==='firefox'?{firefoxUserPrefs:{'dom.disable_open_during_load':false}}:{});
for(const [tag,viewport] of [['desktop',{width:1280,height:860}],['phone',{width:390,height:844}]]){G.files.clear();G.person='A';
 const c=await b.newContext({viewport,ignoreHTTPSErrors:true,acceptDownloads:true}),p=await c.newPage(),errs=[];p.setDefaultTimeout(20000);p.on('pageerror',e=>errs.push(e.message));
 // This computer has no microphone. WebKit on Linux has no recorder either, which real Safari does, so it gets a stand-in.
 await p.addInitScript(()=>{globalThis.MediaRecorder??=class{static isTypeSupported(){return true;}};Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:()=>Promise.reject(new DOMException('Requested device not found','NotFoundError')),enumerateDevices:async()=>[],addEventListener(){},removeEventListener(){}},configurable:true});});
 const shot=n=>p.screenshot({path:`${OUT}/notes-${E}-${tag}-${n}.png`}),wait=ms=>p.waitForTimeout(ms);
 const signIn=async()=>{await p.waitForFunction(()=>{const d=document.querySelector('#door');return !d||d.classList.contains('ask')&&!document.querySelector('#doorGo').disabled;});if(await p.locator('#door').count()){await p.locator('#doorGo').click();const t=p.locator('#doorTerms input');for(let i=0;i<60;i++){if(await t.count()===2&&await t.first().isVisible()){await t.nth(0).check();await t.nth(1).check();break;}if(!await p.locator('#door').count())break;await wait(100);}}await p.locator('#door').waitFor({state:'detached'});await wait(1200);};
 const drawer=async()=>{if(!await p.locator('#library').isVisible())await p.locator('#libraryToggle').click();await wait(400);},shut=async()=>{if(tag==='phone'&&await p.locator('#closeLibrary').isVisible()){await p.locator('#closeLibrary').click();await wait(400);}};
 const fresh=async title=>{await drawer();await p.locator('#newNotebook').click();await p.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await wait(400);await p.locator('#docName').fill(title);await p.locator('#docName').press('Enter');await wait(400);await shut();};
 const tab=async n=>{await p.getByRole('button',{name:n,exact:true}).first().click();await wait(250);},frame=()=>p.locator('#pageFrame').boundingBox(),boxes=()=>p.locator('.text-lines').count();
 const ink=()=>p.evaluate(()=>{let n=0;for(const k of [document.querySelector('#inkCanvas'),document.querySelector('#baseInkCanvas')])if(k?.width){const d=k.getContext('2d').getImageData(0,0,k.width,k.height).data;for(let i=3;i<d.length;i+=4)if(d[i])n++;}return n;});
 const stroke=async(x,y)=>{const f=await frame();await p.mouse.move(f.x+x,f.y+y);await p.mouse.down();for(let i=0;i<20;i++)await p.mouse.move(f.x+x+i*5,f.y+y+12*Math.sin(i/2));await p.mouse.up();await wait(500);};
 const save=async go=>{const [d]=await Promise.all([p.waitForEvent('download'),go()]),f=`${process.env.RUNNER_TEMP||OUT}/${E}-${tag}-${d.suggestedFilename().replace(/[^\w.-]/g,'_')}`;await d.saveAs(f);return fs.readFileSync(f);};
 try{
  await p.goto('https://notebooks.societyofmind.co/app/');await p.waitForFunction(()=>!document.querySelector('#doorGo').disabled);
  ok(await p.evaluate(()=>{const d=new DataTransfer();d.items.add(new File(['x'],'x.pdf'));return ['dragover','drop'].every(n=>!document.body.dispatchEvent(new DragEvent(n,{bubbles:true,cancelable:true,dataTransfer:d})));}),tag+' a file dropped before sign-in does not open in place of the page');
  await signIn();await fresh('Star party');
  // Numbers inside numbers.
  await tab('Insert');await p.locator('#insertText').click();let f=await frame();await p.mouse.click(f.x+110,f.y+150);await wait(300);await p.locator('#numberList').click();
  for(const k of ['First','Enter','Second','Enter','Tab','Inner','Enter','Shift+Tab','Third'])/^(Enter|Tab|Shift\+Tab)$/.test(k)?await p.keyboard.press(k):await p.keyboard.type(k);
  const marks=await p.evaluate(()=>[...document.activeElement.children].map(x=>x.dataset.mark).join(' '));ok(marks==='1. 2. a. 3.',tag+' Tab nests a numbered list: '+marks);await shot('list');
  // Back to drawing after typing.
  const before=await ink(),n=await boxes();await tab('Draw');await stroke(110,420);ok(await ink()>before+50&&await boxes()<=n,tag+' Draw after Text draws');
  // One used page is one page in the PDF, saved in one step.
  await tab('Page');const one=await save(async()=>{await p.locator('#exportPDF').click();await p.locator('dialog[open]').getByRole('button',{name:'Save PDF'}).click();});ok((await PDFDocument.load(one)).getPageCount()===1,tag+' a one-page notebook is a one-page PDF');ok(!await p.locator('dialog[open]').isVisible(),tag+' and nothing is left to press');
  // A meeting's name shows in the contents as it is typed.
  await tab('Insert');await p.locator('#addMeeting').click();const t=p.getByPlaceholder('Meeting title');await t.waitFor();await t.click();await t.pressSequentially('Garden plan',{delay:60});await wait(1800);
  ok(await t.inputValue()==='Garden plan'&&/Garden plan/.test(await p.locator('nav.contents').textContent()),tag+' the contents follow the meeting title');
  ok(await p.evaluate(()=>{const a=document.querySelector('.meeting-pad').getBoundingClientRect(),b=document.querySelector('.meeting-pad').closest('.meeting-fields').getBoundingClientRect();return a.right<=b.right+1&&a.right<=innerWidth;}),tag+' its line ends inside the page');
  // No microphone, no recording.
  for(let i=0;i<3;i++){await p.getByRole('button',{name:'● Record'}).click();await wait(900);}
  await p.getByText('No microphone found.').waitFor();ok(await p.getByRole('button',{name:'● Record'}).isVisible()&&!await p.getByRole('button',{name:'Delete audio'}).count(),tag+' three tries without a microphone leave nothing behind');await shot('meeting');
  await p.reload();await signIn();await drawer();await p.locator('#documents .document').first().click();await wait(2000);ok(/Garden plan/.test(await p.locator('nav.contents').textContent())&&!await p.getByRole('button',{name:/Resume|Delete audio/}).count(),tag+' also after a reload');
  // The size is there before the press.
  await drawer();const size=await p.locator('#exportAll').innerText();ok(/^Export all · (under 1|about \d+) MB$/.test(size),tag+' '+size);const zip=await save(()=>p.locator('#exportAll').click());ok(zip.subarray(0,2).toString()==='PK',tag+' and it saves a zip');
  // A PDF without marks is not a blank page.
  await p.locator('#pdfInput').setInputFiles(new URL('../../capture/moon.pdf',import.meta.url).pathname);await wait(3500);await shut();await tab('Page');await p.locator('#pages').click();await p.locator('dialog[open]').waitFor();await wait(500);ok(!/blank/i.test(await p.locator('dialog[open]').innerText()),tag+' PDF pages are not called blank');await shot('pages');
  // In Drive every notebook is one file, small files of an older version are taken in, and a fresh device gets it all.
  const synced=async q=>{for(let i=0,k=0;i<600;i++){k=/^Synced/.test(await q.locator('#networkState').innerText())?k+1:0;if(k>16)return;await q.waitForTimeout(100);}throw Error('not synced: '+await q.locator('#networkState').innerText());};
  const live=()=>[...G.files.values()].filter(f=>f.body&&!f.trashed),above=f=>{const u=G.files.get(f.parent);return (u?above(u)+'/':'')+f.name;},inDrive=()=>live().map(f=>f.app?.somPath||Buffer.from(/^wk1-([\w-]+)-/.exec(f.name)[1],'base64url').toString()),oneEach=()=>{const all=inDrive(),books=all.filter(x=>x.startsWith('n/')).map(x=>x.split('/')[1]);return !all.some(x=>/^[mif]\//.test(x))&&books.length>0&&new Set(books).size===books.length;};
  await p.keyboard.press('Escape');await drawer();await p.locator('.folder-new').click();await wait(900);await p.locator('#folderHead input').fill('Papers');await p.locator('#folderHead input').press('Enter');await wait(900);await p.locator('.folder-row',{hasText:'All notes'}).click();
  await p.locator('.folder-row',{hasText:'Papers'}).evaluate((row,pdf)=>{const d=new DataTransfer();d.items.add(new File([Uint8Array.from(atob(pdf),c=>c.charCodeAt(0))],'Dropped.pdf',{type:'application/pdf'}));for(const n of ['dragenter','dragover','drop'])row.dispatchEvent(new DragEvent(n,{bubbles:true,cancelable:true,dataTransfer:d}));},fs.readFileSync(new URL('../../capture/moon.pdf',import.meta.url)).toString('base64'));
  await p.waitForFunction(()=>document.querySelector('#docName')?.value==='Dropped');await wait(1500);
  await synced(p);ok(live().map(above).includes('Society of Mind Notebooks/Notebooks/Papers/Dropped.pdf'),tag+' a PDF dropped on a folder is in that folder, also in Drive');ok(oneEach(),tag+' one file per notebook in Drive: '+inDrive().filter(x=>x.startsWith('n/')).length);
  ok(live().map(above).every(x=>/^Society of Mind Notebooks\/(Notebooks\/.*\.(som|pdf)|Annotations\/.+)$/.test(x)&&!/Notebooks\/Notebooks\/.*wk1-/.test(x)),tag+' Drive shows names and folders: '+live().map(above).filter(x=>!/wk1-/.test(x)).map(x=>x.slice(26)).join(', '));
  const root=[...G.files.values()].find(f=>f.app?.soMWorkspacePrivateV1)?.id,id=inDrive().find(x=>x.startsWith('n/')&&!x.startsWith('n/folders')).split('/')[1],older=Buffer.from(JSON.stringify({id:'older-app',docId:id,kind:'patch',clock:Date.now()+1e6,payload:{title:'Named by an older app'}})),{createHash}=await import('node:crypto');
  G.files.set('older-file',{id:'older-file',owner:'1001',parent:root,mimeType:'application/octet-stream',name:'wk1-'+Buffer.from('m/'+id+'/older-app.json').toString('base64url')+'-'+createHash('sha256').update(older).digest('hex'),body:older});
  await drawer();await p.locator('#networkState').click();await p.waitForTimeout(2500);await synced(p);await p.locator('#documents .document',{hasText:'Named by an older app'}).waitFor();ok(oneEach()&&G.files.get('older-file').trashed===true,tag+' an older app’s small file is taken in and goes to Trash');
  const c2=await b.newContext({viewport,ignoreHTTPSErrors:true}),q=await c2.newPage();await q.goto('https://notebooks.societyofmind.co/app/');await q.waitForFunction(()=>!document.querySelector('#doorGo').disabled);await q.locator('#doorGo').click();await q.locator('#door').waitFor({state:'detached'});await synced(q);if(!await q.locator('#library').isVisible())await q.locator('#libraryToggle').click();
  const names=async x=>(await x.locator('#documents .document').allInnerTexts()).map(y=>y.trim()).sort().join(' / ');ok(await names(q)===await names(p),tag+' a fresh device has the same notebooks: '+await names(q));await c2.close();
 }catch(e){ok(false,tag+' stopped: '+e.message.slice(0,400));await shot('stopped').catch(()=>{});}
 for(const x of new Set(errs))ok(false,tag+' error '+x);await c.close();}
await b.close();stop();log(bad+' failures');process.exit(bad?1:0);

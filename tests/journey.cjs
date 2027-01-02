'use strict';
// One person's day in the app, on the real installed app. The same steps run on
// Ubuntu (desktop/tests/journey.cjs) and on Android (tests/android-journey.cjs).
// Every name and note in here is invented.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const LINES=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/handwriting-lines.json'),'utf8'));
const INK=()=>{const c=document.querySelector('#baseInkCanvas');return document.querySelector('#pageFrame')?.dataset.pageReady==='true'&&c?.width>0&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0);};
const log=(...a)=>console.log(new Date().toISOString().slice(11,19),...a);
async function shot(page,name){
 if(process.env.SHOTS&&process.env.ANDROID_SYSTEM_SHOTS==='1'){
  const png=require('node:child_process').execFileSync('adb',['exec-out','screencap','-p'],{maxBuffer:32*1024*1024,timeout:20000});
  assert.ok(png.length>100&&png.toString('ascii',1,4)==='PNG','Android screenshot missing');
  fs.writeFileSync(path.join(process.env.SHOTS,name+'-system.png'),png);
 }
 if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,name+'.png')}).catch(e=>log('no picture',name,String(e).slice(0,80)));}
async function firstStart(page,persona='student'){
 // Two screens and the library: a page that writes itself, one choice, and notebooks to work in.
 const hello=page.locator('dialog.hello');await hello.waitFor({timeout:60000});await shot(page,'welcome');await hello.getByRole('button',{name:'Get started'}).click();await shot(page,'welcome-choice');await hello.locator('[data-persona='+persona+']').click();await hello.waitFor({state:'detached',timeout:60000});
 const made=await page.evaluate(async()=>{const {Library}=await import('./src/library.js');return (await (await new Library().open()).list()).map(d=>d.title);});assert.equal(made[0],'Getting started');assert.ok(made.length>=6&&made.length<=9,made.join());assert.equal(await page.locator('.tour').count(),0);await shot(page,'welcome-library');log('PASS first start:',made.join(', '));
}
/** A version from before the welcome asks for a language. */
async function language(page){
 await page.getByRole('heading',{name:'Your language'}).waitFor({timeout:60000});assert.equal(await page.locator('dialog.hello').count(),0);await page.locator('#dialogBody').getByRole('button',{name:'English',exact:true}).click();await page.getByRole('heading',{name:'Your language'}).waitFor({state:'hidden'});
}
/** Someone who used Notebooks before is not welcomed, is asked nothing and gets no notebooks. */
async function updated(page){
 const titles=()=>page.evaluate(async()=>{const {Library}=await import('./src/library.js');return (await (await new Library().open()).list()).map(d=>d.title);}),before=await titles();assert.ok(before.length>0);await page.waitForTimeout(3000);assert.equal(await page.locator('dialog.hello,dialog[open]').count(),0);assert.deepEqual(await titles(),before);log('PASS after the update: no welcome, and nothing added to',before.join(', '));
}
/** On a phone the list is a drawer. While the app is still opening its last notebook, the first tap can come too early. */
async function library(page){for(let i=0;;i++){await skipTour(page,1);
 // Until the last notebook has opened the list shows by itself, and then it goes.
 for(let n=0;n<40&&await page.evaluate(()=>innerWidth<1200&&document.body.classList.contains('library-empty')&&!!document.querySelector('#documents .document'));n++)await page.waitForTimeout(500);
 const back=page.locator('#accountClose,#library.in-accounts #accountsMenu');if(await back.isVisible())await back.click();
 if(await page.locator('#newNotebook').isVisible())return;await page.locator('#libraryToggle').click();try{await page.locator('#newNotebook').waitFor({timeout:3000});return;}catch(e){if(i>3)throw e;}}}
/** Sign-in, the models, Trash and the rest. Use the desktop account button or the Android Accounts menu when present. */
async function account(page){
 // Startup can finish opening the last notebook and close the drawer
 // between finding the button and clicking it. Reopen only in that case.
 for(let i=0;;i++){
  if(await page.locator('#accountView,#library.in-accounts').isVisible())return;
  await library(page);const b=page.locator('#accountButton,#accountsMenu');
  if(!await b.count())return;
  try{await b.click({timeout:6000});return;}catch(e){if(i>=2||await b.isVisible())throw e;}
 }
}
async function ready(page){await page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true',null,{timeout:30000});}
/** The tour opens by itself with the first notebook. */
async function skipTour(page,tries=8){const skip=page.locator('.tour').getByRole('button',{name:'Skip'});for(let i=0;i<tries;i++){if(await skip.isVisible()){await skip.click({timeout:3000}).catch(()=>{});return;}if(i+1<tries)await page.waitForTimeout(300);}}
async function notebook(page,name){
 for(let i=0;;i++)try{await library(page);await page.locator('#newNotebook').click({timeout:6000});break;}catch(e){if(i>3)throw e;}
 await skipTour(page);
 await ready(page);await page.locator('#docName').fill(name);await page.locator('#docName').press('Enter');
 await page.waitForFunction(async n=>{const {Library}=await import('./src/library.js');return (await (await new Library().open()).list()).some(d=>d.title===n);},name);await page.waitForTimeout(400);
}
async function open(page,name){await library(page);const row=page.locator('#documents .document strong',{hasText:RegExp('^'+name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$')}).first();
 // The list is drawn again when the library has been read; a row can be replaced under the pointer.
 for(let i=0;;i++)try{await skipTour(page,1);await library(page);await row.scrollIntoViewIfNeeded();await row.click({timeout:8000});break;}catch(e){if(i>3)throw e;await page.waitForTimeout(500);}await ready(page);}
/** Ink on the open page, saved the way the pen saves it. */
async function write(page,lines,{color='#1b2a6b',name=null}={}){
 await page.evaluate(async({lines,color,name})=>{
  const {Library}=await import('./src/library.js'),{InkStore}=await import('./src/ink.js'),l=await new Library().open(),title=name||document.querySelector('#docName').value,doc=(await l.list()).find(d=>d.title===title),ink=await InkStore.open();
  for(const line of lines)for(const s of line.strokes)await ink.addStroke(doc.id,doc.pages[0].id,{tool:'pen',color,width:.0035,points:s.map(([x,y])=>({x,y,pressure:.5}))});
 },{lines,color,name});
}
const state=(page,name)=>page.evaluate(async name=>{
 const {Library}=await import('./src/library.js'),{InkStore}=await import('./src/ink.js'),l=await new Library().open(),doc=(await l.list()).find(d=>d.title===name);if(!doc)return null;const ink=await InkStore.open();
 return {objects:doc.objects.map(o=>o.text||o.kind),strokes:(await ink.getPage(doc.id,doc.pages[0].id)).length,pages:doc.pages.length};
},name);
/** Notes made in an earlier version, to be found again in the new one. An older
 * version has other screens, so there the notes are saved the way it saves them. */
async function seed(page,{older=false}={}){
 if(older)await page.evaluate(async()=>{const {Library}=await import('./src/library.js');await (await new Library().open()).createNotebook('Harbor cafe','ruled');});
 else{
  // This may be an earlier version, whose first question was the language.
  await page.locator('dialog.hello[open],#dialog[open]').first().waitFor({timeout:60000});if(await page.locator('dialog.hello').count())await firstStart(page);else await language(page);await notebook(page,'Harbor cafe');}
 await write(page,LINES.slice(0,2),{name:'Harbor cafe'});
 await page.evaluate(async()=>{
  const {Library}=await import('./src/library.js'),l=await new Library().open(),doc=(await l.list()).find(d=>d.title==='Harbor cafe'),page=doc.pages[0].id;
  const add=async o=>l.addObject?l.addObject(doc.id,page,o):l.putObject(doc.id,page,o);
  await add({kind:'text',x:.1,y:.42,w:.6,h:.05,text:'Typed before the update',color:'#252342',fontSize:.02,fontFamily:'sans',bold:false,italic:false,align:'left'});
  await add({kind:'text',x:.1,y:.5,w:.6,h:.05,text:'Handwriting turned into text earlier',color:'#1b2a6b',fontSize:.028,fontFamily:'handwriting',bold:false,italic:false,align:'left'});
 });
 const s=await state(page,'Harbor cafe');log('seeded',JSON.stringify(s));assert.equal(s.objects.length,2);assert.ok(s.strokes>10);return s;
}
async function kept(page,before){
 assert.equal(await page.locator('dialog.hello').count(),0,'welcomed again');
 await page.locator('#documents .document',{hasText:'Harbor cafe'}).first().waitFor({state:'attached',timeout:60000});const s=await state(page,'Harbor cafe');assert.deepEqual(s,before);
 await open(page,'Harbor cafe');await page.waitForFunction(INK);await shot(page,'after-update');log('PASS notes from the earlier version are all here',JSON.stringify(s));
}
const plain=t=>t.toLowerCase().replace(/[^\p{L}\p{N} ]/gu,'').trim();
/** The fewest letters to change so that a stands somewhere inside b. */
function within(a,b){let d=Array(b.length+1).fill(0);for(let i=1;i<=a.length;i++){const n=[i];for(let j=1;j<=b.length;j++)n[j]=Math.min(d[j]+1,n[j-1]+1,d[j-1]+(a[i-1]===b[j-1]?0:1));d=n;}return Math.min(...d);}
async function tab(page,name){const b=page.locator(`.bar-tabs [data-show=${name}]`);if(await b.isVisible())await b.click();}
/** Handwriting to text, through the button a person presses. */
async function handwriting(page,{name='Shop list',minutes=60,reading=null,elsewhere=false}={}){
 await notebook(page,name);await write(page,LINES);await page.reload();await page.waitForSelector('#newNotebook',{state:'attached'});await open(page,name);await page.waitForFunction(INK);await shot(page,'handwriting-before');
 // The first touch of a pen brings the drawing tools, on a phone as well.
 if(await page.locator('body.no-pen').count()){await page.evaluate(()=>document.querySelector('#inkCanvas').dispatchEvent(new PointerEvent('pointerover',{pointerType:'pen',bubbles:true})));await page.locator('body:not(.no-pen)').waitFor({state:'attached'});}
 await tab(page,'draw');await page.locator('#cleanInk').click();const download=page.locator('dialog[open]').getByRole('button',{name:/^Download · /}),label=()=>page.locator('#cleanInk').textContent().then(t=>t.trim()).catch(()=>'');
 await Promise.race([download.waitFor({timeout:15000}).then(()=>download.click()).catch(()=>{}),page.waitForFunction(()=>/Reading/.test(document.querySelector('#cleanInk')?.textContent||''),null,{timeout:15000}).catch(()=>{})]);
 const started=Date.now();let s,last='',beside=false;
 for(;;){s=await state(page,name);const toast=await page.locator('#toast').textContent().catch(()=>''),now=await label()+' | '+toast;if(now!==last){last=now;log('  '+now);if(/Reading 2 of/.test(now)){reading?.();reading=null;
   // Meanwhile the person looks at another notebook. The page is still read, and changed when it is done.
   if(elsewhere&&!beside){beside=true;await notebook(page,name+', beside');log('PASS another notebook opens while the page is read');}}}if(s.objects.length)break;if(/could not|unavailable|not enough|unchanged|Nothing was changed|No words/i.test(toast)&&Date.now()-started>5000)throw Error('Handwriting: '+toast);if(Date.now()-started>minutes*60000)throw Error('Handwriting took too long: '+toast);await page.waitForTimeout(1000);}
 await page.waitForTimeout(1500);if(beside)await open(page,name);s=await state(page,name);await shot(page,'handwriting-after');
 // Every piece must be somewhere on the page as written, and together the pieces must hold every letter.
 const got=s.objects.join('\n').split('\n'),page0=LINES.map(l=>plain(l.text)).join(' '),letters=t=>plain(t).replace(/ /g,'').length,total=letters(page0);
 const errors=got.reduce((n,g)=>n+within(plain(g),page0),0)+Math.abs(total-got.reduce((n,g)=>n+letters(g),0));
 const rate=errors/total;log('handwriting',JSON.stringify({got,letterErrors:+rate.toFixed(3),seconds:Math.round((Date.now()-started)/1000)}));assert.ok(rate<.1,'Too many letters were misread');return {got,rate};
}
/** A device without room for Gemma says so when handwriting should become text, and changes nothing. */
async function handwritingElsewhere(page,{name='Shop list'}={}){
 await notebook(page,name);await write(page,LINES.slice(0,1));await page.reload();await page.waitForSelector('#newNotebook',{state:'attached'});await open(page,name);await page.waitForFunction(INK);await tab(page,'draw');await page.locator('#cleanInk').click();
 await page.waitForFunction(()=>/need (8|12) GB of memory/.test((document.querySelector('#toast')?.textContent||'')+(document.querySelector('dialog[open]')?.textContent||'')),null,{timeout:60000});await shot(page,'handwriting-too-small');const s=await state(page,name);assert.equal(s.objects.length,0);assert.ok(s.strokes>0);log('PASS handwriting to text: the app says what it needs, and the ink stays');
}
/** Everything the app keeps about the meeting in a notebook. */
const meetingState=(page,name)=>page.evaluate(async name=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),doc=(await l.list()).find(d=>d.title===name),r=doc?.sections.find(s=>s.type==='meeting')?.records;if(!r)return null;const all=k=>Object.values(r[k]||{});return {summary:all('meetingSummary').at(-1)||null,transcript:Object.entries(r).filter(([k])=>/Transcript|TranscriptBlocks|meetingText/.test(k)).flatMap(([,v])=>Object.values(v)).map(x=>x.text).filter(Boolean).join(' '),sessions:all('meetingSessions').map(s=>[s.state,s.processing?.state,s.processing?.reason]),audio:all('meetingSessions').some(s=>s.syncAudio),chunks:all('meetingAudioChunks').length};},name);
const HEARD=['bank','menu','oven','second shop'];
function checkNotes(s){
 const heard=plain(s.transcript),notes=['keyPoints','actions'].map(k=>plain((s.summary[k]||[]).map(x=>x.text).join(' ')));
 for(const w of HEARD)assert.ok(heard.includes(w),'Not heard: '+w);
 const about=s.summary.suggestions||{};log('title',JSON.stringify(about));assert.ok(/shop|cafe|harbor|oven|menu/i.test(about.title||'')&&about.title.split(' ').length>1,'The title does not say what the meeting was about: '+about.title);
 assert.match(notes[1],/bank/);assert.match(notes[1],/menu/);assert.match(notes[0],/shop|may/);assert.match(notes[0]+notes[1],/oven/);
}
/** What the app says about its models, beside sign-in. */
/** Which chip was tried is told under "How fast it runs here", and is no failure. */
const broke=text=>/could not|did not|not enough|failed|cancelled/i.test(text.split('How fast it runs here')[0]);
const aiText=page=>page.evaluate(()=>(document.querySelector('#localAIPanel')?.textContent||'').replace(/\s+/g,' ').trim());
/** Waits until the panel says done, and prints what it says on the way. */
async function aiUntil(page,done,minutes){
 const started=Date.now();for(let last='';;){const text=await aiText(page),n=text.replace(/(\d)\d?%/g,(m,d)=>m.length>2?d+'0%':'under 10%');if(n!==last){last=n;log('  '+text.slice(0,200));}if(done.test(text)){return Math.round((Date.now()-started)/1000);}if(broke(text))throw Error('Models: '+text);if(Date.now()-started>minutes*60000)throw Error('Models took too long: '+text);await page.waitForTimeout(2000);}
}
/** Transcription downloads by itself after the first start; nobody presses anything. */
async function speechArrives(page,{minutes=30}={}){log('PASS transcription downloaded by itself and was checked, waited',await aiUntil(page,/Transcription is ready/,minutes),'s');}
/** The notes and handwriting models, with the button beside sign-in. */
async function installAI(page,{minutes=60}={}){
 await account(page);await page.locator('#localAIPanel').getByRole('button',{name:/^Download · /}).click();log('PASS downloaded, checked and tried in',await aiUntil(page,/writes summaries and turns handwriting into text \(/,minutes),'s');
}
/** Off and on are one press each. gone() looks on the disk. */
async function localAIOff(page,gone){
 await account(page);await page.locator('#localAIPanel input').click();await aiUntil(page,/Off\. Meetings still record and transcribe/,3);assert.equal(await page.locator('dialog[open]').count(),0,'nothing is asked');await shot(page,'local-ai-off');if(gone)await gone();assert.match(await aiText(page),/Transcription is ready/);log('PASS local AI is off and its models are deleted');
}
async function localAIOn(page,{minutes=60}={}){
 await account(page);await aiUntil(page,/Off\. Meetings/,1);await page.locator('#localAIPanel input').click();await page.waitForTimeout(3000);
 // On a connection that may cost money it waits for the button.
 const get=page.locator('#localAIPanel').getByRole('button',{name:/^Download · /});if(await get.isVisible())await get.click();log('PASS local AI is on again, downloaded in',await aiUntil(page,/writes summaries and turns handwriting into text \(/,minutes),'s');
}
/** Everything a meeting needs. Version 1.0.1 had one button for it, in the meeting itself. */
async function models(page,bar,minutes,writes=true){
 const old=bar.getByRole('button',{name:/Download meeting models/}),started=Date.now();
 // Recording is offered at once; the line beside it says while transcription is still on its way.
 for(let last='';!await bar.getByRole('button',{name:'Import audio'}).isVisible()||await bar.locator('.meeting-speech').isVisible()||await old.isVisible();){if(await old.isVisible())await old.click();const text=(await page.evaluate(()=>document.querySelector('.meeting-bar')?.innerText||document.querySelector('.meeting-bar')?.textContent||'')).replace(/\s+/g,' ').trim(),n=text.slice(0,120);if(broke(text))throw Error('Models: '+text);if(n!==last&&(/\d0%/.test(n)||!/%/.test(n))){last=n;log('  '+n);}if(Date.now()-started>minutes*60000)throw Error('Models took too long: '+text);await page.waitForTimeout(2000);}
 if(!writes)return;const get=page.locator('.meeting-help').getByRole('button',{name:/^Download Gemma 4 · /});if(!await get.isVisible())return;
 log(await get.textContent());await get.click();for(;;){if(!await page.locator('.meeting-help').isVisible())break;const text=await aiText(page);if(broke(text))throw Error('Models: '+text);if(Date.now()-started>minutes*60000)throw Error('Models took too long: '+text);await page.waitForTimeout(3000);}
 log('PASS models downloaded and checked in',Math.round((Date.now()-started)/1000),'s');
}
/** While one meeting is being transcribed another can be recorded; the first one is finished afterwards. */
async function recordWhileBusy(page,pick,{live=async()=>{},minutes=40}={}){
 const first='Earlier meeting',second='Next meeting';await notebook(page,first);await tab(page,'insert');await page.locator('#addMeeting').click();let bar=page.locator('.meeting-bar').first();await bar.waitFor();await models(page,bar,minutes,false);await pick(page);
 const until=async(what,test,ms)=>{const from=Date.now();for(;;){const s=await meetingState(page,first);if(test(s))return s;if(Date.now()-from>ms)throw Error(what+' took too long: '+JSON.stringify(s?.sessions));await page.waitForTimeout(500);}};
 await until('Starting to transcribe',s=>s?.sessions.some(x=>x[1]==='running'),300000);
 await notebook(page,second);await tab(page,'insert');await page.locator('#addMeeting').click();bar=page.locator('.meeting-bar').first();const record=bar.getByRole('button',{name:'● Record',exact:true});await record.waitFor({timeout:8000});assert.ok(await record.isEnabled());assert.doesNotMatch(await bar.innerText(),/verified|busy|did not answer/);await shot(page,'record-while-transcribing');
 log('  the other meeting is',JSON.stringify((await meetingState(page,first)).sessions));await record.click();await bar.locator('.meeting-live').waitFor({timeout:60000});await page.waitForTimeout(3000);
 // The app's own question comes with the first recording and does not hold it up.
 const top=page.locator('.ask-dialog',{hasText:'Show recordings at the top of the screen?'});if(await top.isVisible()){await shot(page,'record-question');await top.getByRole('button',{name:'Not now'}).click();}await live();
 await bar.getByRole('button',{name:'Stop',exact:true}).click();await bar.getByRole('button',{name:'● Resume',exact:true}).waitFor({timeout:30000});assert.equal((await meetingState(page,second)).sessions[0][0],'stopped');log('PASS a meeting was recorded while another was being transcribed');
 const s=await until('Finishing the first meeting',s=>s.sessions.every(x=>x[1]==='complete')&&s.transcript,minutes*60000);for(const w of HEARD)assert.ok(plain(s.transcript).includes(w),'Not heard: '+w);log('PASS the first one was finished afterwards');
}
/** A recording becomes a transcript and notes. pick(page) gives the app the sound file.
 * With notes false this is a device that cannot write the summary, and must say so. */
async function meeting(page,pick,{minutes=60,name='Harbor cafe meetings',notes:writes=true}={}){
 await notebook(page,name);await tab(page,'insert');await page.locator('#addMeeting').click();const bar=page.locator('.meeting-bar').first();await bar.waitFor();await shot(page,'meeting-empty');
 await models(page,bar,minutes,writes);let started,last='';
 await shot(page,'meeting-ready');await pick(page);started=Date.now();
 const read=()=>meetingState(page,name);
 let s,shown='';last='';for(;;){s=await read();const now=JSON.stringify(s.sessions);if(now!==last){last=now;log('  '+now);}if(s.summary||!writes&&s.sessions.some(x=>x[1]==='complete'))break;if(s.sessions.some(x=>x[1]==='failed'))throw Error('Notes failed: '+now);if(!s.sessions.length&&Date.now()-started>300000)throw Error('The recording never arrived: '+await bar.textContent());const doing=(await bar.textContent().catch(()=>'')).replace(/\s+/g,' ').slice(0,160);if(doing!==shown){shown=doing;log('  '+doing);}if(Date.now()-started>minutes*60000)throw Error('Notes took too long '+now);await page.waitForTimeout(2000);}
 if(!writes){for(const w of HEARD)assert.ok(plain(s.transcript).includes(w),'Not heard: '+w);assert.equal(s.summary,null);const help=await page.locator('.meeting-help').first().textContent();assert.match(help,/need \d+ GB of memory|Local AI is off/);assert.match(help,/Copy transcript for ChatGPT or Claude/);await page.locator('.meeting-help').first().getByRole('button',{name:'Copy transcript'}).waitFor({timeout:30000});await shot(page,'meeting-no-summary');log('PASS recording and transcript; the app says how to get the summary:',help);return s;}
 log('notes in',Math.round((Date.now()-started)/1000),'s',JSON.stringify(s.summary),'\n  transcript:',s.transcript.slice(0,900));await page.waitForTimeout(800);await shot(page,'meeting-notes');
 checkNotes(s);log('PASS recording, transcript and notes');return s;
}
/** After a restart the meeting and its notes are read back from storage, a moment after its notebook opens. */
/** Two languages in one half minute: nothing that was said is missing, and it is all in English where Gemma can write. */
async function twoLanguages(page,pick,{minutes=40,name='Harbor cafe, two languages',notes:writes=true}={}){
 await notebook(page,name);await tab(page,'insert');await page.locator('#addMeeting').click();await page.locator('.meeting-bar').first().waitFor();await pick(page);const started=Date.now();let s,last='';
 for(;;){s=await meetingState(page,name);const now=JSON.stringify(s?.sessions);if(now!==last){last=now;log('  '+now);}if(s?.sessions.some(x=>x[1]==='complete'))break;if(s?.sessions.some(x=>x[1]==='failed'))throw Error('Notes failed: '+now);if(Date.now()-started>minutes*60000)throw Error('Took too long '+now);await page.waitForTimeout(2000);}
 const read=await page.evaluate(async name=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),r=(await l.list()).find(d=>d.title===name).sections.find(s=>s.type==='meeting').records;return Object.values(r.meetingText||{}).sort((a,b)=>a.startMs-b.startMs).map(b=>b.text).join(' ');},name);
 log('  in',Math.round((Date.now()-started)/1000),'s:',read);for(const w of ['menu','oven'])assert.ok(plain(read).includes(w),'Not heard: '+w);assert.match(read,writes?/dinosaur/i:/dinosaur|ड[ाॉ][इय]ना/i,'The Hindi sentence is missing');const note=page.locator('.meeting-not-english');if(writes){assert.doesNotMatch(read,/\p{Script=Devanagari}/u);assert.equal(await note.count(),0);}else{assert.match(await note.first().textContent(),/Hindi parts are not in English yet/);log('  ',await note.first().textContent());}await shot(page,'two-languages');log('PASS both languages are in the transcript'+(writes?', in English':''));
}
async function reopened(page){await open(page,'Harbor cafe meetings');await page.locator('.meeting-bar').first().waitFor();await page.waitForFunction(()=>/bank/i.test(document.body.textContent));log('PASS the meeting is still here');}
/** Google Drive, through the button a person presses. The account is tests/drive-stand-in.cjs. */
async function connectDrive(page,{agreed=false,empty=false}={}){
 await account(page);await page.locator('#storagePanel').getByRole('button',{name:'Google Drive'}).click();
 if(agreed){
  // The yes given on another device is in the person's Drive, so nobody is asked twice.
  await page.locator('#storagePanel',{hasText:'Saved in Google Drive'}).waitFor({state:'attached',timeout:60000});assert.equal(await page.locator('dialog[open] .agreement').count(),0);log('PASS connected without asking again');await synced(page);await noSecondSet(page,{agreed});return;
 }
 // Two empty boxes at the first sign-in; ticking both goes on by itself.
 const boxes=page.locator('.agreement input');await boxes.first().waitFor({timeout:60000});assert.equal(await boxes.count(),2);assert.equal(await page.evaluate(()=>[...document.querySelectorAll('.agreement input')].filter(x=>x.checked).length),0);for(let i=0;i<2;i++)await boxes.nth(i).click();log('PASS terms and privacy, one box each');
 await page.locator('#storagePanel',{hasText:'Saved in Google Drive'}).waitFor({state:'attached',timeout:60000});log('PASS connected:',(await page.locator('#storagePanel').textContent()).slice(0,120));await synced(page);await noSecondSet(page,{empty});
}
/** An empty Drive takes the starters in the order they had. One with notebooks never gets them, or a second set. */
async function noSecondSet(page,{agreed=false,empty=false}={}){
 const all=await page.evaluate(async()=>{const {Library}=await import('./src/library.js');return (await (await new Library().open()).list()).map(d=>d.title);}),starters=['Getting started','This week','Week plan','Quick notes','Lecture notes','Homework','Revision','Dates and deadlines','Practice'];
 for(const t of starters)assert.ok(all.filter(x=>x===t).length<=1,'twice: '+t+' in '+all.join());
 if(empty){assert.deepEqual(all.filter(t=>starters.includes(t)),starters);log('PASS the starters joined an empty Drive, in their order');}
 else if(!agreed){assert.ok(!all.some(t=>starters.includes(t)),all.join());log('PASS starter notebooks nobody touched stayed out of a Drive with notebooks:',all.join(', '));}
}
/** Meetings recorded in the web app, in Chrome and in Firefox. Their sound comes from Drive in
 * tests/fixtures/web-meetings.json and is transcribed here, without a button. */
// The recording is another invented meeting: some people plan a star party.
const STARS=['telescope','astronomy club','principal','chocolate'];
async function webMeetings(page,{minutes=40}={}){
 for(const name of ['Meeting from Chrome','Meeting from Firefox']){
  await library(page);await page.locator('#documents .document',{hasText:name}).first().waitFor({state:'attached',timeout:120000});await open(page,name);await page.locator('.meeting-bar').first().waitFor();const started=Date.now();let s,last='';
  for(;;){s=await meetingState(page,name);const now=JSON.stringify(s.sessions)+' '+(await page.locator('.meeting-bar').first().textContent()).slice(0,160);if(now!==last){last=now;log('  '+now);}if(s.transcript&&s.sessions.some(x=>x[1]==='complete'))break;if(s.sessions.some(x=>x[1]==='failed'))throw Error('Not transcribed: '+now);if(Date.now()-started>minutes*60000)throw Error('Still not transcribed: '+now);await page.waitForTimeout(1000);}
  for(const w of STARS)assert.ok(plain(s.transcript).includes(w),'Not heard: '+w+' in '+s.transcript);await shot(page,'web-'+(name.split(' ').pop().toLowerCase()));log('PASS',name,'was transcribed here in',Math.round((Date.now()-started)/1000),'s',s.transcript.slice(0,200));
 }
}
/** A phone without the notes model: it records and transcribes, says how to get the summary,
 * and the notebook and every piece of its sound reach the person's own Drive. */
async function driveWithoutAI(page,pick,keepDrive){
 const name='Recorded on the phone';if(!/Saved in Google Drive/.test(await page.locator('#storagePanel').textContent()))await connectDrive(page);await meeting(page,pick,{name,notes:false});await synced(page);
 for(let i=0;;i++){const files=await keepDrive(),s=await meetingState(page,name),sound=files.filter(f=>/^r\//.test(Buffer.from(f.name.split('-')[1]||'','base64url').toString()));if(s.audio&&sound.length>=s.chunks){
   // In Drive a person sees one file per notebook, by its own name, and none of the small files the recordings came with.
   const live=files.filter(f=>!f.trashed),named=live.map(f=>f.name);for(const title of [name,'Meeting from Chrome','Meeting from Firefox'])assert.equal(named.filter(n=>n===title+'.som').length,1,title+' in '+named.join(', '));assert.ok(!live.some(f=>/^[mif]\//.test(Buffer.from(/^wk1-([\w-]+)-/.exec(f.name)?.[1]||'','base64url').toString())),'small files are left in Drive');
   log('PASS the recording is in Drive:',sound.length,'pieces,',files.length,'files in all');return;}if(i>60)throw Error('The recording did not reach Drive: '+sound.length+' of '+s.chunks);await page.waitForTimeout(2000);}
}
/** Logging out while a notebook is on its way to Drive, and Drive has not answered. It is over at once: nothing more is
 * asked of Drive, the notebook stays here, and after the next sign-in Drive has it, whole and once. */
async function logoutWhileSending(page){
 const name='Written while sending',panel=page.locator('#storagePanel'),here=()=>page.evaluate(async n=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{return (await l.list()).filter(d=>d.title===n).length;}finally{l.db.close();}},name);
 if(!/Saved in Google Drive/.test(await panel.textContent()))await connectDrive(page,{empty:await page.evaluate(()=>!globalThis.standInDrive.files.length)});await synced(page);
 await page.evaluate(()=>{const d=globalThis.standInDrive,real=d.request;globalThis.heldUpload=new Promise(begun=>{d.request=async a=>{const out=await real(a);if(a.method==='POST'&&a.url.includes('/upload/')){begun();await new Promise(go=>globalThis.letGo=go);}return out;};});globalThis.answerAgain=()=>{d.request=real;globalThis.letGo?.();};});
 await notebook(page,name);await page.evaluate(()=>globalThis.heldUpload);log('  a notebook is on its way');await account(page);await shot(page,'logout-sending');
 const began=Date.now();await panel.getByRole('button',{name:'Logout',exact:true}).click();await panel.getByRole('button',{name:'Google Drive',exact:true}).waitFor({timeout:15000});log('PASS logged out in',Date.now()-began,'ms, with the upload unanswered');assert.doesNotMatch(await panel.textContent(),/Keep connection|finishing/i);
 const asked=()=>page.evaluate(()=>globalThis.standInDrive.calls.length),after=await asked();await page.waitForTimeout(6000);assert.equal(await asked(),after,'Drive is left alone once logged out');assert.equal(await here(),1,'the notebook is still on the device');await shot(page,'logout-done');log('PASS nothing more is asked of Drive, and the notebook is still here');
 await page.evaluate(()=>globalThis.answerAgain());await connectDrive(page,{agreed:true});await synced(page);assert.equal(await here(),1);
 const files=await page.evaluate(async()=>Promise.all(globalThis.standInDrive.files.filter(f=>!f.trashed&&f.appProperties?.somHash).map(async f=>({name:f.name,whole:[...new Uint8Array(await crypto.subtle.digest('SHA-256',Uint8Array.from(atob(f.data),c=>c.charCodeAt(0))))].map(x=>x.toString(16).padStart(2,'0')).join('')===f.appProperties.somHash}))));
 assert.equal(files.filter(f=>f.name===name+'.som').length,1,files.map(f=>f.name).join());assert.ok(files.every(f=>f.whole),'a file in Drive is not whole');log('PASS signed in again: the notebook is in Drive, whole and once, among',files.length);
}
/** Asks for a sync and waits until there is nothing left to send. */
async function synced(page,{minutes=5}={}){
 const until=Date.now()+minutes*60000,text=()=>page.locator('#networkState').textContent();await page.evaluate(()=>document.querySelector('#networkState').click());await page.waitForTimeout(1500);
 for(let last='';;){const now=(await text()).trim();if(now!==last){last=now;log('  '+now);}if(/^Synced/.test(now))return;if(Date.now()>until)throw Error('Sync did not finish: '+now+' '+await page.locator('#toast').textContent().catch(()=>''));await page.waitForTimeout(1000);}
}
/** A meeting that came from the phone with only its transcript gets its notes on the computer. */
async function createNotes(page,{name='Recorded on the phone',minutes=60}={}){
 await synced(page);await page.locator('#documents .document',{hasText:name}).first().waitFor({state:'attached',timeout:60000});await open(page,name);const bar=page.locator('.meeting-bar').first();await bar.waitFor();
 const before=await meetingState(page,name);for(const w of HEARD)assert.ok(plain(before.transcript).includes(w),'Did not arrive: '+w);assert.equal(before.summary,null);await shot(page,'from-phone');log('PASS the meeting arrived with its transcript');
 await models(page,bar,minutes);await page.locator('.meeting-recording').first().getByRole('button',{name:'Create notes',exact:true}).click({timeout:60000});const started=Date.now();let s,last='';
 for(;;){s=await meetingState(page,name);const now=JSON.stringify(s.sessions);if(now!==last){last=now;log('  '+now);}if(s.summary)break;if(s.sessions.some(x=>x[1]==='failed'))throw Error('Notes failed: '+now);if(Date.now()-started>minutes*60000)throw Error('Notes took too long '+now);await page.waitForTimeout(1000);}
 checkNotes(s);assert.equal(s.transcript,before.transcript,'the transcript is not made again');log('PASS notes written on the computer in',Math.round((Date.now()-started)/1000),'s',JSON.stringify(s.summary));await page.waitForTimeout(800);await shot(page,'from-phone-notes');await synced(page);
}
module.exports={tab,updated,handwritingElsewhere,recordWhileBusy,speechArrives,installAI,localAIOff,localAIOn,aiText,meetingState,connectDrive,webMeetings,driveWithoutAI,logoutWhileSending,synced,createNotes,reopened,twoLanguages,account,skipTour,LINES,INK,log,shot,firstStart,notebook,open,seed,kept,state,handwriting,meeting,ready,library};

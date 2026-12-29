// The meeting card on a phone and a computer: dragging it never hides writing, text grows past it, the summary is
// three lists to type in, and Record is there whatever the speech engine is doing.
// CHROMIUM names the browser; PLAYWRIGHT the package, when it is not beside the tests.
const {chromium}=require(process.env.PLAYWRIGHT||'playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../web'),types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/json','.wasm':'application/wasm'};
const server=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(root)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
const shots=process.env.SHOTS,shot=(page,name)=>shots?page.screenshot({path:path.join(shots,name+'.png')}):null,ANDROID='Mozilla/5.0 (Linux; Android 16; CPH2653) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const seed=async ({summary=true,y=.45,rows=[]})=>{
 const {Library}=await import('./src/library.js'),l=await new Library().open(),a={binding:null,lockTokens:[]},d=await l.createNotebook('Field notes','ruled'),page=d.pages[0].id;
 for(const [text,y,h] of rows)await l.addObject(d.id,page,{kind:'text',text,x:.06,y,w:.88,h,color:'#000000',fontSize:.045,fontFamily:'calibri',bold:false,italic:false,align:'left'});
 const doc=await l.createSection(d.id,{title:'Meeting · Sunday',type:'meeting',afterPageId:page,replacePlaceholder:false},a),sec=doc.sections.find(s=>s.type==='meeting'),id='session1',put=(k,key,v)=>l.putSectionRecord(d.id,sec.id,k,key,v,a);await put('blockLayout','position',{pageId:page,y});
 if(summary){await put('meetingSessions',id,{recordingId:id,state:'stopped',startedAt:1700000000000,elapsedMs:61000,processing:{state:'complete'}});await put('meetingSummary',id,{recordingId:id,schema:3,generatedAt:1700000000000,keyPoints:[{text:'Ramp stability tests.',owner:'Mira'},{text:'The robot held a steady gait.'}],actions:[{text:'Test on gravel.'}],questions:[]});}
 l.db.close();
};
const read=page=>page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{const d=(await l.list())[0],s=d.sections.find(s=>s.type==='meeting');return {at:{page:d.pages.findIndex(p=>p.id===s.records.blockLayout.position.pageId),y:s.records.blockLayout.position.y},sessions:Object.values(s.records.meetingSessions||{}),summary:s.records.meetingSummary?.session1,texts:d.objects.map(o=>[o.text,o.y,o.h])};}finally{l.db.close();}});
async function open(browser,url,phone,data,before=()=>{},arg=null){
 const context=await browser.newContext({serviceWorkers:'block',...(phone?{viewport:{width:393,height:852},isMobile:true,hasTouch:true,userAgent:ANDROID}:{viewport:{width:1280,height:900}})});
 await context.addInitScript(()=>{globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');});await context.addInitScript(before,arg);
 const page=await context.newPage(),errors=[];page.setDefaultTimeout(9000);page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);await page.evaluate(seed,data);await page.reload();
 await page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await page.locator('.meeting-bar').first().waitFor({state:'attached'});await page.waitForTimeout(700);return {context,page,errors};
}
// Every slice of paper on the screen against the card that is being dragged.
const under=page=>page.evaluate(()=>{const card=document.querySelector('.page-inset.moving').getBoundingClientRect(),frame=document.querySelector('#pageFrame'),f=frame.getBoundingClientRect(),m=/inset\(([\d.]+)% 0(?:px|%)? ([\d.]+)%/.exec(frame.style.getPropertyValue('--slice')),rows=[...document.querySelectorAll('.continuous-preview')].map(e=>e.getBoundingClientRect()).map(r=>[r.top,r.bottom]);rows.push(m?[f.top+f.height*m[1]/100,f.bottom-f.height*m[2]/100]:[f.top,f.bottom]);return {covered:Math.max(...rows.map(([a,z])=>Math.min(z,card.bottom)-Math.max(a,card.top))),blank:[...document.querySelectorAll('.continuous-preview')].filter(e=>!e.classList.contains('rendered')).length};});
async function drag(browser,url,phone){
 const {context,page,errors}=await open(browser,url,phone,{summary:false,y:0,rows:[['A long note\nthat runs over\nmany lines',.04,.3],['After it',.4,.05]]}),name=phone?'phone':'computer';
 const grip=page.locator('.block-grip').first(),r=await grip.boundingBox(),x=r.x+12,y=r.y+14,paper=await page.locator('#inkCanvas').boundingBox();await page.mouse.move(x,y);await page.mouse.down();
 for(const by of [30,70,110]){await page.mouse.move(x+4,y+by,{steps:4});await page.waitForTimeout(60);const seen=await under(page);assert.ok(seen.covered<2,name+' covers '+seen.covered+'px at '+by);assert.equal(seen.blank,0,name+': no blank paper while dragging');}
 await shot(page,'drag-'+name);assert.equal((await read(page)).at.y,0);await page.mouse.up();await page.waitForTimeout(600);const now=await read(page);assert.ok(Math.abs(now.at.y-.34)<.002,name+' lands below the note: '+now.at.y);await shot(page,'dropped-'+name);
 await page.locator('#undo').click();await page.waitForTimeout(500);assert.equal((await read(page)).at.y,0);assert.deepEqual(errors,[]);await context.close();console.log('PASS '+name+': a dragged meeting hides nothing and lands below what it was held over');
}
async function grow(browser,url){
 const {context,page,errors}=await open(browser,url,true,{summary:false,y:.2,rows:[['Above',.05,.05]]});
 const paper=await page.locator('#inkCanvas').boundingBox();await page.touchscreen.tap(200,paper.y+paper.height*.15);await page.locator('.text-lines').waitFor();
 for(let i=0;i<8;i++){await page.keyboard.type('Line '+i);await page.keyboard.press('Enter');}await page.waitForTimeout(300);
 const gap=()=>page.evaluate(()=>document.querySelector('.meeting-sheet').getBoundingClientRect().top-document.querySelector('.text-box').getBoundingClientRect().bottom);
 assert.ok(await gap()>=-1,'the meeting moved down as the text grew: '+await gap());await shot(page,'grow');await page.locator('#phoneDone').click();await page.waitForTimeout(900);
 const now=await read(page),text=now.texts.find(t=>/^Line 0/.test(t[0]));assert.ok(now.at.y>=text[1]+text[2]-.002,JSON.stringify(now));assert.deepEqual(errors,[]);await context.close();console.log('PASS text that grows moves the meeting below it');
}
async function summary(browser,url,phone){
 const {context,page,errors}=await open(browser,url,phone,{y:0}),name=phone?'phone':'computer',list=n=>page.getByRole('textbox',{name:n,exact:true}),key=k=>page.keyboard.press(k),say=t=>page.keyboard.type(t);
 const saved=async()=>{const s=(await read(page)).summary;return [s.keyPoints,s.actions,s.questions].map(l=>l.map(p=>p.text));},save=()=>page.waitForTimeout(700);
 assert.equal(await page.locator('.meeting-detail').first().locator('[contenteditable]').count(),3);assert.equal(await page.getByRole('button',{name:/^(Edit|Add to|Remove point|Move point)/}).count(),0);assert.equal(await list('Open questions').evaluate(e=>getComputedStyle(e,'::before').content),'"No open questions."');
 await list('Key points').locator('li').first().click();await key('End');await say(' Edited');await key('Enter');await say('In between');await save();assert.deepEqual((await saved())[0],['Ramp stability tests. Edited','In between','The robot held a steady gait.']);assert.equal((await read(page)).summary.keyPoints[0].owner,'Mira');
 // Enter on an empty point stays in the list, Backspace takes it away again and joins two points.
 await key('Enter');await key('Enter');await key('Enter');assert.equal(await list('Key points').locator(':scope > :not(li)').count(),0);await key('Backspace');assert.equal(await list('Key points').locator('li').count(),3);
 await page.locator('.meeting-part[data-part=questions]').click({position:{x:60,y:12}});await say('Who books the hall?');await key('Enter');await page.evaluate(()=>{const d=new DataTransfer();d.setData('text/plain','- One\n- Two');document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));});await save();assert.deepEqual((await saved())[2],['Who books the hall?','One','Two']);await shot(page,'summary-'+name);
 await list('Action items').click();await key('ControlOrMeta+a');await key('Backspace');await save();assert.deepEqual((await saved())[1],[]);await say('Start over');await save();assert.deepEqual((await saved())[1],['Start over']);
 await page.reload();await list('Key points').waitFor();assert.deepEqual(await page.locator('.meeting-list li').allTextContents(),['Ramp stability tests. Edited','In between','The robot held a steady gait.','Start over','Who books the hall?','One','Two']);
 assert.deepEqual(errors,[]);await context.close();console.log('PASS '+name+': the summary is three lists, typed in directly');
}
// A phone whose speech engine is at work on another meeting, is still to be downloaded, or cannot run at all.
const phoneApp=mode=>{
 const id={pack:'native-thewhisper-turbo-q5_0',bytes:574925960,modelBytes:574040862,sha256:'fee6d43e3197c50f5561dd01fac580cf4636f22da77139cdfdc3abffa27d89d3',vadBytes:885098,vadVersion:'6.2.0',vadModelSHA256:'2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987'},on={addListener:async()=>({remove:async()=>{}})};window.live={allowed:mode==='ready',opened:0};
 const state=()=>{if(window.engine==='busy')throw Error('Native speech busy or closed');const ok=window.engine==='ready';return {...id,backend:'native-cpu',installed:ok,verified:ok,runtimeVerified:ok,vadVerified:ok};};window.engine=mode;
 window.Capacitor={getPlatform:()=>'android',isNativePlatform:()=>true,Plugins:{
  AndroidSpeechNative:{...on,probe:async()=>mode==='none'?{available:false}:{...id,available:true,runtimeCandidate:true,backend:'native-cpu',npu:false,gpuVerified:false,packs:[{id:id.pack,bytes:id.bytes,modelBytes:id.modelBytes,sha256:id.sha256}]},status:async()=>state(),install:async()=>new Promise(()=>{}),transcribe:async()=>new Promise((_,no)=>{window.heard=(window.heard||0)+1;window.letGo=()=>no(Error('Native speech cancelled'));}),close:async()=>{window.letGo?.();},nnapiStatus:async()=>({})},
  GemmaNative:{...on,probe:async()=>({available:false,reason:'memory',modelId:'gemma-4-e4b',bytes:3659530240}),network:async()=>({online:true,metered:mode==='missing'}),keepAwake:async()=>{},remove:async()=>({freed:0,left:0}),close:async()=>{}},
  MeetingNative:{...on,start:async x=>{window.recording={state:'recording',at:Date.now()};window.live.id=x.id;return {state:'starting'};},status:async()=>({state:window.recording?.state||'missing',startedAt:window.recording?.at,elapsedMs:window.recording?5000:0,chunks:window.recording?.state==='stopped'&&window.sound?[{recordingId:window.live.id,index:0,startMs:0,durationMs:1000,mime:'audio/wav',size:window.sound.size}]:[]}),readChunk:async()=>({base64:window.sound.base64}),stop:async()=>{window.recording.state='stopped';},pause:async()=>{window.recording.state='paused';},resume:async()=>{window.recording.state='recording';},invalidate:async()=>({}),liveUpdates:async()=>({supported:true,allowed:window.live.allowed}),openLiveUpdates:async()=>{window.live.opened++;}},
  WorkspaceNative:{...on,takeIncomingShare:async()=>({}),stylusSupport:async()=>({supported:false})}}};
};
// From the moment of Stop there is a bar, whatever has to happen before the notes; and it can be stopped.
async function progress(browser,url,mode){
 const {context,page,errors}=await open(browser,url,true,{summary:false,y:0},phoneApp,mode),bar=page.locator('.meeting-bar').first(),steps=bar.locator('.meeting-progress');
 await page.evaluate(async()=>{const {pcmWav}=await import('./src/audio.js'),wav=pcmWav(Float32Array.from({length:16000},(_,i)=>Math.sin(i/9)*.3));let t='';for(const b of wav)t+=String.fromCharCode(b);window.sound={size:wav.length,base64:btoa(t)};});
 await bar.getByRole('button',{name:'● Record',exact:true}).click();await page.locator('.ask-dialog').getByRole('button').first().click();const stop=bar.getByRole('button',{name:'Stop',exact:true});await stop.waitFor();await page.waitForTimeout(500);assert.equal(await steps.isVisible(),false);
 const began=Date.now();await stop.click();await steps.waitFor();assert.ok(Date.now()-began<1000,'the bar came after '+(Date.now()-began)+' ms');assert.match(await steps.innerText(),/^Transcribe 0%\s+Translate\s+Summarize$/);
 await bar.getByRole('button',{name:'● Resume',exact:true}).waitFor();await page.waitForTimeout(1500);assert.ok(await steps.isVisible(),'and it stays');
 if(mode==='missing')assert.match(await bar.locator('.meeting-wait').innerText(),/Transcription downloads on Wi-Fi|Getting transcription ready/);else await page.waitForFunction(()=>window.heard>0);
 if(mode==='ready')await bar.locator('.meeting-step.active',{hasText:'Transcribe'}).waitFor();await shot(page,'progress-'+mode);
 await bar.getByRole('button',{name:'Stop notes'}).click();await page.getByText('You stopped these notes.').waitFor();await page.waitForTimeout(2200);assert.equal(await steps.isVisible(),false,'nothing starts again by itself');assert.equal(await bar.getByRole('button',{name:'Stop notes'}).isVisible(),false);
 const s=(await read(page)).sessions[0];assert.equal(s.processing.state,'failed');assert.equal(s.state,'stopped','the recording is kept');
 if(mode==='ready'){const heard=await page.evaluate(()=>window.heard);await page.getByRole('button',{name:'Create notes'}).click();await steps.waitFor();await page.waitForFunction(n=>window.heard>n,heard);}
 assert.deepEqual(errors,[]);await context.close();console.log('PASS the bar is there from Stop, and notes can be stopped, with the engine '+mode);
}
// Notes go on while something is recorded, and a meeting that waits for another one says so.
async function meanwhile(browser,url){
 const {context,page,errors}=await open(browser,url,true,{summary:false,y:0},phoneApp,'ready'),bar=page.locator('.meeting-bar').first(),steps=bar.locator('.meeting-progress'),wait=bar.locator('.meeting-wait');
 await page.evaluate(async()=>{const {pcmWav}=await import('./src/audio.js'),wav=pcmWav(Float32Array.from({length:16000},(_,i)=>Math.sin(i/9)*.3));let t='';for(const b of wav)t+=String.fromCharCode(b);window.sound={size:wav.length,base64:btoa(t)};});
 await bar.getByRole('button',{name:'● Record',exact:true}).click();await page.locator('.ask-dialog').getByRole('button').first().click();const stop=bar.getByRole('button',{name:'Stop',exact:true});await stop.waitFor();await page.waitForTimeout(400);await stop.click();await page.waitForFunction(()=>window.heard===1);
 // Someone records again. What was being transcribed goes on, and its bar stays.
 await bar.getByRole('button',{name:'● Resume',exact:true}).click();await stop.waitFor();await page.waitForTimeout(1500);assert.equal(await page.evaluate(()=>window.heard),1,'it was not stopped and begun again');assert.ok(await steps.isVisible());assert.equal(await bar.getByRole('button',{name:'Stop notes'}).isVisible(),false,'only one Stop beside a recording');assert.match(await steps.innerText(),/^Transcribe/);assert.equal((await read(page)).sessions.filter(s=>s.processing?.state==='running').length,1);await shot(page,'recording-and-notes');
 // The queue tells another meeting that it comes after one, and after two.
 const at=await page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),d=(await l.list())[0];l.db.close();return {docId:d.id,sectionId:d.sections.find(s=>s.type==='meeting').id};}),say=d=>page.evaluate(d=>window.dispatchEvent(new CustomEvent('som-meeting-processing',{detail:d})),{...at,active:true,completed:0,total:0,...d});
 await say({recordingId:'other',stage:'queued',ahead:1});assert.equal(await wait.isVisible(),false,'a part of the same meeting that comes later changes nothing');
 await say({recordingId:'x',stage:'idle'});await say({recordingId:'other',stage:'queued',ahead:1});assert.equal(await wait.innerText(),'Waiting for the notes of another meeting to finish.');assert.match(await steps.innerText(),/^Transcribe 0%/);await say({recordingId:'other',stage:'queued',ahead:2});assert.equal(await wait.innerText(),'Waiting for the notes of 2 other meetings to finish.');await shot(page,'waiting');
 await say({recordingId:'other',stage:'Transcribing locally',completed:1,total:4});assert.equal(await wait.isVisible(),false);assert.match(await steps.innerText(),/^Transcribe 25%/);
 // At the end the bar gives way to the notes. It never goes back to its beginning.
 await page.evaluate(()=>{const seen=window.barSaid=[],note=()=>{const e=document.querySelector('.meeting-progress');if(e?.offsetWidth)seen.push(e.innerText.replace(/\s+/g,' '));};new MutationObserver(note).observe(document.querySelector('.meeting-card'),{subtree:true,childList:true,characterData:true,attributes:true});});
 await say({recordingId:'other',stage:'Writing summary',completed:9,total:10});assert.match(await steps.innerText(),/Summarize 90%/);
 await page.evaluate(async({docId,sectionId})=>{window.barSaid.length=0;const {Library}=await import('./src/library.js'),l=await new Library().open();try{const d=await l.get(docId),s=d.sections.find(s=>s.id===sectionId);for(const [id,r] of Object.entries(s.records.meetingSessions))await l.putSectionRecord(docId,sectionId,'meetingSessions',id,{...r,state:'stopped',processing:{...r.processing,state:'complete'}},{binding:null,lockTokens:[]});}finally{l.db.close();}},at);
 await say({recordingId:'other',stage:'Complete'});await page.waitForTimeout(1600);const last=await page.evaluate(()=>window.barSaid);assert.ok(!last.some(t=>/Transcribe 0%/.test(t)),'the bar began again at its end: '+last.join(' | '));
 assert.deepEqual(errors,[]);await context.close();console.log('PASS notes go on while something is recorded, and waiting for another meeting is said');
}
// A knock on the table is as loud as a recording can be. Converted for the engine it must stay within what that takes.
async function knock(browser,url){
 const page=await (await browser.newContext({serviceWorkers:'block'})).newPage();await page.goto(url);const [plain,made]=await page.evaluate(async()=>{
  const {decodeMono}=await import('./src/meeting-asr.js'),n=32000,wav=new DataView(new ArrayBuffer(44+2*n)),text=(at,s)=>{for(let i=0;i<4;i++)wav.setUint8(at+i,s.charCodeAt(i));};text(0,'RIFF');wav.setUint32(4,36+2*n,true);text(8,'WAVE');text(12,'fmt ');for(const [at,v,b] of [[16,16,4],[20,1,2],[22,1,2],[24,n,4],[28,2*n,4],[32,2,2],[34,16,2]])b===4?wav.setUint32(at,v,true):wav.setUint16(at,v,true);text(36,'data');wav.setUint32(40,2*n,true);for(let i=0;i<n;i++)wav.setInt16(44+2*i,i%74<37?32767:-32768,true);
  const top=a=>a.reduce((m,v)=>Math.max(m,Math.abs(v)),0),c=new OfflineAudioContext(1,16000,16000),b=await new AudioContext().decodeAudioData(wav.buffer.slice(0)),s=c.createBufferSource();s.buffer=b;s.connect(c.destination);s.start();return [top((await c.startRendering()).getChannelData(0)),top(await decodeMono(new Uint8Array(wav.buffer)))];});
 assert.ok(plain>1.01,'this knock would have been refused: '+plain);assert.equal(made,1);await page.context().close();console.log('PASS a knock on the table does not cost the meeting ('+plain.toFixed(2)+' is kept within 1)');
}
// Sound that is still on its way is counted, and the line goes when it is there. Notes made elsewhere say so.
async function sound(browser,url){
 const {context,page,errors}=await open(browser,url,true,{y:0},phoneApp,'ready');
 await page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),d=(await l.list())[0],s=d.sections.find(s=>s.type==='meeting'),r=s.records.meetingSessions.session1;for(let i=0;i<4;i++)await l.putSectionRecord(d.id,s.id,'meetingChunks','session1-000'+i,{recordingId:'session1',index:i,startMs:i*15000,durationMs:15000,mime:'audio/mp4',size:9,sha256:'a'.repeat(64)},{binding:null,lockTokens:[]});await l.putSectionRecord(d.id,s.id,'meetingSessions','session1',{...r,syncAudio:true,deviceKey:'the-other',processing:{state:'running',origin:'the-other'}},{binding:null,lockTokens:[]});l.db.close();});
 await page.reload();const row=page.locator('.meeting-recording');await row.getByText('Notes are being made on your other device.').waitFor();const ids=await page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),d=(await l.list())[0];l.db.close();return {docId:d.id,sectionId:d.sections.find(s=>s.type==='meeting').id,recordingId:'session1'};});
 const say=p=>page.evaluate(d=>window.dispatchEvent(new CustomEvent('som-meeting-audio',{detail:d})),{...ids,...p}),line=page.locator('.meeting-audio');await say({done:1,total:4});assert.equal(await line.innerText(),'Audio is on its way · 1 of 4');await say({done:3,total:4});assert.equal(await line.innerText(),'Audio is on its way · 3 of 4');await shot(page,'sound');
 await say({done:4,total:4});await line.waitFor({state:'hidden'});assert.deepEqual(errors,[]);await context.close();console.log('PASS sound on its way is counted and then gone');
}
async function record(browser,url,mode){
 const {context,page,errors}=await open(browser,url,true,{summary:false,y:0},phoneApp,mode),bar=page.locator('.meeting-bar').first();
 const go=bar.getByRole('button',{name:'● Record',exact:true});await go.waitFor();assert.ok(await go.isEnabled(),mode);assert.ok(!/could not be verified|busy or closed|did not answer/.test(await bar.innerText()),await bar.innerText());await shot(page,'record-'+mode);
 await go.click();await bar.getByRole('button',{name:'Stop',exact:true}).waitFor();
 // Asked once, while the recording already runs, and also when Android says it is allowed: a phone may have a switch of its own.
 const ask=page.locator('.ask-dialog',{hasText:'Show recordings at the top of the screen?'});await ask.waitFor();assert.ok(await bar.locator('.meeting-live').isVisible());await shot(page,'recording-'+mode);const go2=mode!=='none';await ask.getByRole('button',{name:go2?'Open settings':'Not now',exact:true}).click();await ask.waitFor({state:'detached'});assert.equal(await page.evaluate(()=>window.live.opened),go2?1:0);
 let s=(await read(page)).sessions[0];if(mode==='none'||mode==='missing'){assert.equal(s.awaitsNotes,true,mode);assert.equal(s.processing,undefined);}
 await bar.getByRole('button',{name:'Stop',exact:true}).click();await bar.getByRole('button',{name:'● Resume',exact:true}).waitFor();await bar.getByRole('button',{name:'● Resume',exact:true}).click();await bar.getByRole('button',{name:'Stop',exact:true}).waitFor();await page.waitForTimeout(400);assert.equal(await ask.count(),0,'asked only once');await bar.getByRole('button',{name:'Stop',exact:true}).click();await bar.getByRole('button',{name:'● Resume',exact:true}).waitFor();s=(await read(page)).sessions[0];assert.equal(s.state,'stopped');assert.deepEqual(errors,[],mode);await context.close();console.log('PASS record with the engine '+mode);
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/',browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox']}),only=process.env.PART;
 const parts={drag:[()=>drag(browser,url,true),()=>drag(browser,url,false)],grow:[()=>grow(browser,url)],summary:[()=>summary(browser,url,true),()=>summary(browser,url,false)],record:['busy','missing','none','ready'].map(m=>()=>record(browser,url,m)),progress:['missing','ready'].map(m=>()=>progress(browser,url,m)),sound:[()=>sound(browser,url)],meanwhile:[()=>meanwhile(browser,url)],knock:[()=>knock(browser,url)]};
 const done=await Promise.allSettled(Object.entries(parts).filter(([n])=>!only||only===n).flatMap(([,list])=>list.map(run=>run())));await browser.close();server.close();
 const failed=done.filter(d=>d.status==='rejected');for(const f of failed)console.error(f.reason);process.exit(failed.length?1:0);
})();

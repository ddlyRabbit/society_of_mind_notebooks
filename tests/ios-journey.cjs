'use strict';
// node tests/ios-journey.cjs seed|update|kept|share|speech|install|handwriting|meeting|record|paused|restart|reopen …
// The shared journey on the app that tests/ios-journey.sh built, in the booted Simulator.
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
process.env.SHOTS??='/tmp/shots';const J=require('./journey.cjs'),{Page,files}=require('./ios-page.cjs'),APP='co.societyofmind.notebooks',MEMO='/tmp/journey-seed.json',BUILT='/tmp/notebooks-ios/Build/Products/Debug-iphonesimulator/App.app',SIM=process.env.SIM||'booted';
const sim=(...a)=>execFileSync('xcrun',['simctl',...a],{encoding:'utf8',timeout:180000}).trim(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 fs.mkdirSync(process.env.SHOTS,{recursive:true});const picture=async f=>{sim('io',SIM,'screenshot',f);};let page;
 const start=async()=>{try{sim('terminate',SIM,APP);}catch{}const ask=files('/tmp/notebooks-journey');sim('launch',SIM,APP);page=new Page(ask,picture);await page.waitForSelector('#newNotebook',{state:'attached',timeout:90000});await sleep(1500);
  await page.evaluate(()=>{globalThis.journeyErrors=[];addEventListener('error',e=>journeyErrors.push(e.message));addEventListener('unhandledrejection',e=>journeyErrors.push(String(e.reason?.message||e.reason)));});};
 try{await start();
  for(const step of process.argv.slice(2)){J.log('—',step);
   if(step==='seed')fs.writeFileSync(MEMO,JSON.stringify(await J.seed(page)));
   else if(step==='update'){sim('terminate',SIM,APP);sim('install',SIM,BUILT);await start();}
   else if(step==='kept')await J.kept(page,JSON.parse(fs.readFileSync(MEMO,'utf8')));
   else if(step==='restart')await start();
   // Share in Safari, then Notebooks: once while the app is closed, and once while it waits behind Safari. Needs tests/ios-share.sh.
   else if(step==='share'){
    const run=execFileSync('sh',['-c','ls /tmp/share-ui/Build/Products/*.xctestrun'],{encoding:'utf8'}).trim(),dialog=page=>page.locator('#dialog'),body=()=>page.evaluate(()=>{const d=document.querySelector('#dialog');return d.open?d.innerText+' | '+[...d.querySelectorAll('input,textarea')].map(x=>x.value).join(' | '):'';});
    const share=async(url,name)=>{const to=process.env.SHOTS+'/'+name;fs.mkdirSync(to,{recursive:true});sim('openurl',SIM,url);await sleep(8000);execFileSync('xcodebuild',['test-without-building','-xctestrun',run,'-destination','id='+SIM],{stdio:'inherit',timeout:900000,env:{...process.env,TEST_RUNNER_SHOTS:to}});};
    const onPage=()=>page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{return (await l.list()).flatMap(d=>(d.objects||[]).filter(o=>o.kind==='text'&&o.text.includes('https://')).map(o=>o.text));}finally{l.db.close();}});
    const kept=()=>page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{return (await l.list()).flatMap(d=>(d.study?.references||[]).map(r=>[d.title,r.kind,r.title,r.url]));}finally{l.db.close();}});
    const asked=()=>page.getByRole('heading',{name:'Shared to Notebooks'}).waitFor({timeout:30000});
    sim('terminate',SIM,APP);await share('https://example.com/','closed');await start();await asked();await picture(process.env.SHOTS+'/shared-link.png');assert.match(await body(),/https:\/\/example\.com/);
    await page.getByRole('button',{name:'Add to page'}).click();for(let n=0;n<40&&!(await onPage()).length;n++)await sleep(250);const now=await kept(),text=await onPage();J.log('  in the notebook:',JSON.stringify(now),JSON.stringify(text));assert.deepEqual(now.map(r=>r.slice(1)),[['web','Example Domain','https://example.com/']]);assert.deepEqual(text,['Example Domain\nhttps://example.com/']);await picture(process.env.SHOTS+'/shared-link-kept.png');
    await share('https://www.iana.org/help/example-domains','behind');sim('launch',SIM,APP);await asked();assert.match(await body(),/iana\.org\/help\/example-domains/);await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await start();await sleep(3000);assert.equal(await body(),'','it came twice');assert.equal((await kept()).length,1);J.log('PASS a link shared in Safari arrives in the notebook');}
   else if(step==='speech')await J.speechArrives(page);
   else if(step==='install')await J.installAI(page);
   else if(step==='local-ai-off')await J.localAIOff(page,async()=>{const home=sim('get_app_container',SIM,APP,'data'),kept=()=>execFileSync('find',[home,'-type','f','-size','+1000k'],{encoding:'utf8'});const left=kept();J.log('  on the device:',left.replaceAll(home,'').trim().replace(/\n/g,' '));assert.doesNotMatch(left,/gemma/i);assert.match(left,/whisper/i);});
   else if(step==='local-ai-on')await J.localAIOn(page);
   else if(step==='handwriting')await J.handwriting(page);
   else if(step==='meeting')await J.meeting(page,p=>p.locator('.meeting-bar input[type=file]').first().setInputFiles(process.env.AUDIO));
   // Without Gemma, which is often too slow on the computers these tests run on. What is heard does not depend on it.
   else if(step==='two-languages'){if(!/Off\. Meetings/.test(await J.aiText(page)))await J.localAIOff(page);await J.twoLanguages(page,p=>p.locator('.meeting-bar input[type=file]').first().setInputFiles(process.env.AUDIO.replace(/\.wav$/,'-two-languages.wav')),{notes:false});}
   else if(step==='meeting-away'){
    // The person leaves the app while it transcribes and again while it writes the summary. Both go on afterwards.
    const plain=page.waitForTimeout.bind(page),left=new Set();page.waitForTimeout=async ms=>{
     await plain(ms);const doing=(await page.evaluate(()=>document.querySelector('.meeting-bar')?.textContent||'')).replace(/\s+/g,' '),now=/Transcribe \d+%/.test(doing)?'the transcript':/Summarize \d+%/.test(doing)?'the summary':'';
     if(!now||left.has(now))return;left.add(now);await plain(4000);J.log('  leaving during',now);sim('launch',SIM,'com.apple.mobilesafari');await sleep(25000);sim('launch',SIM,APP);J.log('  back');await sleep(3000);};
    await J.meeting(page,p=>p.locator('.meeting-bar input[type=file]').first().setInputFiles(process.env.AUDIO),{name:'Left twice'});page.waitForTimeout=plain;
    assert.deepEqual([...left],['the transcript','the summary']);J.log('PASS transcript and summary, though the app was left during both');}
   else if(step==='drive-without-ai'){const drive='/tmp/shots/drive.json',Drive=require('./drive-stand-in.cjs');fs.copyFileSync(path.join(__dirname,'fixtures/web-meetings.json'),drive);const keep=await Drive.onPhone(page,drive);await J.connectDrive(page);await J.webMeetings(page);await J.driveWithoutAI(page,p=>p.locator('.meeting-bar input[type=file]').first().setInputFiles(process.env.AUDIO),keep);}
   // Forty-five seconds from a microphone, twenty of them with another app in front.
   else if(step==='record'){
    const name='Spoken here',chunks=()=>page.evaluate(async name=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),r=(await l.list()).find(d=>d.title===name)?.sections.find(s=>s.type==='meeting')?.records;return Object.values(r?.meetingChunks||{}).map(c=>[c.index,c.startMs,c.durationMs]).sort((a,b)=>a[0]-b[0]);},name);
    sim('privacy',SIM,'grant','microphone',APP);await start();/* iOS closes an app whose permissions change */await J.notebook(page,name);await J.tab(page,'insert');await page.locator('#addMeeting').click();const bar=page.locator('.meeting-bar').first(),press=n=>bar.getByRole('button',{name:n,exact:true}).click();
    await bar.getByRole('button',{name:'● Record',exact:true}).waitFor({timeout:60000});await press('● Record');await bar.locator('.meeting-live').waitFor({timeout:60000});await sleep(10000);await picture(process.env.SHOTS+'/recording.png');
    sim('launch',SIM,'com.apple.mobilesafari');await sleep(4000);await picture(process.env.SHOTS+'/recording-away.png');await sleep(16000);sim('launch',SIM,APP);await sleep(15000);await press('Stop');await bar.getByRole('button',{name:'● Resume',exact:true}).waitFor({timeout:30000});
    let c=await chunks();for(let n=0;n<30&&(c.at(-1)?.[1]??0)+(c.at(-1)?.[2]??0)<40000;n++){await sleep(1000);c=await chunks();}/* they are brought into the notebook after Stop */J.log('  pieces',JSON.stringify(c));assert.ok(c.length>=3&&c.every((x,i)=>!i||Math.abs(x[1]-c[i-1][1]-c[i-1][2])<=1),'a gap between pieces');assert.ok(c.at(-1)[1]+c.at(-1)[2]>40000,'it stopped while away');J.log('PASS a recording without gaps, also while another app was in front');
    const from=Date.now();for(;;){const m=await J.meetingState(page,name),said=m?.transcript||'';/* with Gemma here, the summary comes after the transcript and is not waited for */if(said&&(m.sessions.every(x=>x[1]==='complete')||/Summarize \d+%/.test(await bar.textContent()))){J.log('  transcript:',said);assert.ok(/cafe|bank|oven|printer|mondays/i.test(said),'Other words were heard');break;}if(Date.now()-from>600000)throw Error('No transcript: '+JSON.stringify(m)+await bar.textContent());await sleep(3000);}J.log('PASS what was recorded here was transcribed here');
   }
   // Two pauses and one right before Stop. The timer, the saved length and the pieces leave them out.
   else if(step==='paused'){
    const name='With pauses',saved=()=>page.evaluate(async name=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{const r=(await l.list()).find(d=>d.title===name).sections.find(s=>s.type==='meeting').records;return {session:Object.values(r.meetingSessions||{})[0],pieces:Object.values(r.meetingChunks||{}).map(c=>[c.index,c.startMs,c.durationMs]).sort((a,b)=>a[0]-b[0])};}finally{l.db.close();}},name);
    sim('privacy',SIM,'grant','microphone',APP);await start();await J.notebook(page,name);await J.tab(page,'insert');await page.locator('#addMeeting').click();const bar=page.locator('.meeting-bar').first(),button=n=>bar.getByRole('button',{name:n,exact:true}),timer=async()=>(await bar.locator('.meeting-timer').textContent()).trim().split(':').reduce((n,x)=>n*60+Number(x),0);
    await button('● Record').waitFor({timeout:60000});await button('● Record').click();await bar.locator('.meeting-live').waitFor({timeout:60000});let heard=0,last=0;
    for(const [say,rest] of [[6,12],[17,8],[3,6]]){
     if(heard){await button('Resume').click();await button('Pause').waitFor();}
     await sleep(say*1000);heard+=say;await button('Pause').click();await button('Resume').waitFor();await sleep(2500);/* the page asks the recorder every two seconds */
     last=await timer();await sleep(rest*1000);const later=await timer();J.log('  recorded about',heard,'s; timer',last,'s at the pause and',later,'s after',rest,'more');if(heard===6)await picture(process.env.SHOTS+'/recording-paused.png');assert.equal(later,last,'the timer went on during a pause');assert.ok(last>=heard-1&&last<=heard+6,'timer '+last);
    }
    await button('Stop').click();await button('● Resume').waitFor({timeout:30000});let s=await saved();for(let n=0;n<30&&(s.session.state!=='stopped'||s.pieces.length<4);n++){await sleep(1000);s=await saved();}
    J.log('  saved',s.session.elapsedMs,'pieces',JSON.stringify(s.pieces));assert.equal(s.session.state,'stopped');assert.ok(Math.abs(s.session.elapsedMs/1000-last)<=1,'the saved length is not what the timer showed');
    assert.ok(s.pieces.length>=4&&s.pieces.every((x,i)=>{const gap=i?x[1]-s.pieces[i-1][1]-s.pieces[i-1][2]:0;return gap>=-1&&gap<1500;}),'a pause between the pieces');const end=s.pieces.at(-1);assert.ok(Math.abs(end[1]+end[2]-s.session.elapsedMs)<1500,'the sound does not end with the recording');J.log('PASS the timer stands still through three pauses, and the saved length and the sound agree with it');
   }
   else if(step==='reopen')await J.reopened(page);
   else throw Error('Unknown step '+step);
   assert.deepEqual(await page.evaluate(()=>globalThis.journeyErrors||[]),[]);
  }
 }catch(e){try{await picture(process.env.SHOTS+'/failed.png');fs.writeFileSync(process.env.SHOTS+'/log.txt',sim('spawn',SIM,'log','show','--last','3m','--style','compact','--predicate','eventMessage CONTAINS "co.societyofmind.notebooks" OR process == "App"').slice(-200000));}catch{}throw e;}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{/* another simulator must not answer for this one */try{sim('terminate',SIM,APP);}catch{}process.exit();});

'use strict';
// node tests/ios-journey.cjs seed|update|kept|speech|install|handwriting|meeting|restart|reopen …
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
   else if(step==='speech')await J.speechArrives(page);
   else if(step==='install')await J.installAI(page);
   else if(step==='local-ai-off')await J.localAIOff(page,async()=>{const home=sim('get_app_container',SIM,APP,'data'),kept=()=>execFileSync('find',[home,'-type','f','-size','+1000k'],{encoding:'utf8'});const left=kept();J.log('  on the device:',left.replaceAll(home,'').trim().replace(/\n/g,' '));assert.doesNotMatch(left,/gemma/i);assert.match(left,/whisper/i);});
   else if(step==='local-ai-on')await J.localAIOn(page);
   else if(step==='handwriting')await J.handwriting(page);
   else if(step==='meeting')await J.meeting(page,p=>p.locator('.meeting-bar input[type=file]').first().setInputFiles(process.env.AUDIO));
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
   else if(step==='reopen')await J.reopened(page);
   else throw Error('Unknown step '+step);
   assert.deepEqual(await page.evaluate(()=>globalThis.journeyErrors||[]),[]);
  }
 }catch(e){try{await picture(process.env.SHOTS+'/failed.png');fs.writeFileSync(process.env.SHOTS+'/log.txt',sim('spawn',SIM,'log','show','--last','3m','--style','compact','--predicate','eventMessage CONTAINS "co.societyofmind.notebooks" OR process == "App"').slice(-200000));}catch{}throw e;}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{/* another simulator must not answer for this one */try{sim('terminate',SIM,APP);}catch{}process.exit();});

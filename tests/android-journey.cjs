'use strict';
// node tests/android-journey.cjs seed-older|first|kept|install|handwriting|meeting|offline|restart|reopen …
// Drives the installed test app through its own web view, with adb for the parts
// that belong to Android. For a disposable emulator only.
const {_android}=require('../desktop/node_modules/playwright-core'),{execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
process.env.ANDROID_SYSTEM_SHOTS='1';process.env.SHOTS??='/tmp/shots';const Drive=require('./drive-stand-in.cjs'),DRIVE='/tmp/shots/drive.json';const J=require('./journey.cjs'),APP='co.societyofmind.notebooks',MEMO='/tmp/journey-seed.json';
const adb=(...a)=>execFileSync('adb',a,{encoding:'utf8',timeout:60000}).trim(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 let device,page;const errors=[],within=(p,ms,what)=>Promise.race([p,sleep(ms).then(()=>{throw Error(what+' took too long');})]);
 // A fresh connection each time: an old one still offers the web view of the app that was just stopped.
 const start=async()=>{await device?.close();adb('shell','am','force-stop',APP);await sleep(1000);adb('shell','am','start','-W','-n',APP+'/.MainActivity');
  for(let i=0;;i++)try{[device]=await _android.devices();device.setDefaultTimeout(30000);page=await within(device.webView({pkg:APP}).then(v=>v.page()),40000,'Reaching the app');break;}catch(e){J.log('  '+e.message.split('\n')[0]);await device?.close().catch(()=>{});if(i>5)throw e;await sleep(1500);}
  page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));await page.waitForSelector('#newNotebook',{state:'attached',timeout:60000});await sleep(1500);};
 const memory=()=>{const m=/TOTAL PSS:\s*(\d+)/.exec(adb('shell','dumpsys','meminfo',APP));J.log('  memory in use',m?Math.round(m[1]/1024)+' MB':'?');};
 // What is on the screen outside the web view, as Android itself describes it.
 const nodes=()=>{try{adb('shell','uiautomator','dump','/sdcard/window.xml');return [...adb('shell','cat','/sdcard/window.xml').matchAll(/<node [^>]*?\btext="([^"]*)"[^>]*?\bbounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)].filter(m=>m[1]);}catch{return [];}},seen=()=>nodes().map(m=>m[1]).join(' | ').slice(0,400);
 const tap=async(text,tries)=>{for(let i=0;i<tries;i++){const m=nodes().filter(m=>text.test(m[1])).at(-1);if(m){adb('shell','input','tap',String((+m[2]+ +m[4])>>1),String((+m[3]+ +m[5])>>1));return true;}await sleep(1500);}return false;};
 // Android's own file picker gives the app the sound file.
 const picks=name=>async page=>{
     await page.locator('.meeting-bar').first().getByRole('button',{name:'Import audio'}).click();await sleep(1500);const yes=page.locator('dialog[open]').getByRole('button',{name:/Import|Choose|Continue/}).first();if(await yes.isVisible())await yes.click();
     await sleep(3000);await device.screenshot({path:'/tmp/shots/picker.png'});if(!await tap(name,4)){adb('shell','input','tap','70','170');await sleep(1500);if(!await tap(/^Downloads$/,4))throw Error('No Downloads in the picker: '+seen());await sleep(1500);if(!await tap(name,4))throw Error('The recording is not in the picker: '+seen());}await sleep(2000);
 };
 const pick=picks(/^harbor-cafe-meeting/);
 const allowed=()=>{for(const p of ['RECORD_AUDIO','POST_NOTIFICATIONS'])adb('shell','pm','grant',APP,'android.permission.'+p);};
 // Minimised, locked and in the deepest sleep a phone has. From here on only Android is asked, so that nothing wakes the page.
 const away=()=>{adb('shell','input','keyevent','KEYCODE_HOME');adb('shell','input','keyevent','KEYCODE_SLEEP');adb('shell','dumpsys','battery','unplug');J.log('  locked:',adb('shell','dumpsys','deviceidle','force-idle'));},
  back=async()=>{adb('shell','dumpsys','deviceidle','unforce');adb('shell','dumpsys','battery','reset');adb('shell','input','keyevent','KEYCODE_WAKEUP');adb('shell','wm','dismiss-keyguard');adb('shell','am','start','-n',APP+'/.MainActivity');await sleep(2500);},
  working=()=>{const s=adb('shell','dumpsys','activity','services',APP);return /WorkService/.test(s)&&/isForeground=true[^\n]*foregroundId=8214/.test(s);},
  says=()=>{const mine=adb('shell','dumpsys','notification','--noredact').split(/(?=NotificationRecord\()/).find(n=>n.includes('pkg='+APP)&&/ id=8214 /.test(n))||'';return (/android\.title=\w+ \((.*)\)/.exec(mine)?.[1]||'')+(/android\.progressMax=Integer \(100\)/.test(mine)&&!/android\.progressIndeterminate=Boolean \(true\)/.test(mine)?' '+(/android\.progress=Integer \((\d+)\)/.exec(mine)?.[1]||'')+'%':'');},
  begun=async()=>{for(let i=0;!working();i++){if(i>60)throw Error('Android was not told of the work: '+adb('shell','dumpsys','activity','services',APP).slice(0,1500));await sleep(1000);}},
  over=async minutes=>{const from=Date.now(),told=[];let last='';while(working()){const now=says();if(now&&now!==last){last=now;told.push(now);J.log('  '+now);}const power=adb('shell','dumpsys','power');assert.match(power,/mWakefulness=(Asleep|Dozing)/,'the screen came on');if(Date.now()-from>minutes*60000)throw Error('Still at work: '+last);await sleep(3000);}
   J.log('  over after',Math.round((Date.now()-from)/1000),'s, locked all along;',/mDeviceIdleMode=(\w+)/.exec(adb('shell','dumpsys','power'))?.[1]==='true'?'in deep sleep':'');assert.equal(says(),'','the notification stayed');return told;};
 let failed,keepDrive;try{await start();
  for(const step of process.argv.slice(2)){J.log('—',step);
   if(step==='seed-older')fs.writeFileSync(MEMO,JSON.stringify(await J.seed(page,{older:true})));
   else if(step==='first'){await J.firstStart(page);await J.skipTour(page);}
   else if(step==='updated'){await J.updated(page);await J.skipTour(page);}
   else if(step==='kept')await J.kept(page,JSON.parse(fs.readFileSync(MEMO,'utf8')));
   else if(step==='restart')await start();
   else if(step==='offline'){adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');await sleep(3000);assert.equal(await page.evaluate(()=>Promise.race([fetch('https://huggingface.co',{mode:'no-cors'}).then(()=>true,()=>false),new Promise(r=>setTimeout(()=>r(false),8000))])),false);J.log('no internet');}
   else if(step==='speech'){await J.speechArrives(page);/* the chips are tried afterwards, once nobody has touched the screen for a while */let tried;for(let i=0;i<120&&!tried;i++){tried=/chip (gpu|cpu) .*/.exec(adb('logcat','-d','-s','NotebooksSpeech'))?.[0];if(!tried)await sleep(5000);}assert.ok(tried,'the app never tried the graphics chip');J.log('PASS both chips were tried:',tried);}
   else if(step==='install'){await J.installAI(page);memory();}
   // The test app lets adb look at its own files.
   else if(step==='local-ai-off'){const kept=()=>adb('shell','run-as',APP,'find','no_backup','-type','f','-size','+1000k').split('\n').filter(Boolean);const before=kept();assert.ok(before.some(f=>/gemma/.test(f)),before.join());await J.localAIOff(page,async()=>{const left=kept();J.log('  on the phone:',left.join(' '));assert.ok(!left.some(f=>/gemma/.test(f)));assert.ok(left.some(f=>/whisper/i.test(f)));});}
   else if(step==='still-off'){await sleep(3000);assert.match(await J.aiText(page),/Off\. Meetings/);J.log('PASS still off after a restart');}
   else if(step==='local-ai-on')await J.localAIOn(page);
   else if(step==='handwriting'){
    // Nobody touches the screen while a page is read. With a 30 second limit the phone
    // would turn it off, and that stops the reading.
    const limit=ms=>adb('shell','settings','put','system','screen_off_timeout',String(ms));
    await J.handwriting(page,{elsewhere:true,reading:()=>limit(30000)});J.log('  the screen is',/mWakefulness=(\w+)/.exec(adb('shell','dumpsys','power'))?.[1]);limit(2147483647);adb('shell','input','keyevent','KEYCODE_WAKEUP');memory();}
   else if(step==='handwriting-again')await J.handwriting(page,{name:'Shop list, no internet'});
   else if(step==='two-languages')await J.twoLanguages(page,picks(/^two-languages/));
   else if(step==='meeting'){try{J.log('  speech engine:',[...new Set(adb('logcat','-d','-s','nativeloader').match(/libsom_native_speech\w*\.so/g)||[])].join(' '));}catch{}await J.meeting(page,pick);memory();}
   // A download, and then a whole meeting, with the phone locked from a moment after the press until it is done.
   else if(step==='download-locked'){allowed();await J.account(page);await page.locator('#localAIPanel').getByRole('button',{name:/^Download · /}).click();await begun();await sleep(3000);away();const told=await over(40);assert.ok(told.some(t=>/^Downloading Gemma 4 \d+%/.test(t)),told.join());await back();await page.waitForFunction(()=>/writes summaries and turns handwriting into text \(/.test(document.querySelector('#localAIPanel')?.textContent),null,{timeout:20000});J.log('PASS the model was downloaded and tried with the phone locked');}
   else if(step==='meeting-locked'){allowed();
    await J.meeting(page,async page=>{
     // Google Play asks for a film of this kind of work: a person begins it, leaves the app, and the phone says that it goes on.
     const film=require('node:child_process').spawn('adb',['shell','screenrecord','--size','720x1520','--bit-rate','4M','--time-limit','75','/sdcard/work.mp4'],{stdio:'ignore'}),filmed=new Promise(r=>film.on('exit',r));await sleep(2000);
     await pick(page);await begun();await sleep(12000);adb('shell','input','keyevent','KEYCODE_HOME');await sleep(2500);adb('shell','cmd','statusbar','expand-notifications');await sleep(4000);await device.screenshot({path:'/tmp/shots/work-shade.png'});await sleep(4000);adb('shell','cmd','statusbar','collapse');await filmed;try{adb('pull','/sdcard/work.mp4','/tmp/shots/work.mp4');}catch{J.log('  no film');}away();
     const told=await over(75);await back();const s=await J.meetingState(page,'Harbor cafe meetings');J.log('  on coming back:',JSON.stringify(s.sessions));assert.ok(s.summary,'the summary was not there on coming back');for(const t of [/^Transcribing meeting/,/^Writing summary/])assert.ok(told.some(x=>t.test(x)),told.join());J.log('PASS transcribed and summed up with the phone locked');});memory();}
   // Stop on the recording's own notification, with the app minimised: its notes are made at once, not when the app is opened.
   else if(step==='stop-locked'){allowed();const name='Stopped from outside';
    await J.notebook(page,name);await J.tab(page,'insert');await page.locator('#addMeeting').click();const bar=page.locator('.meeting-bar').first(),record=bar.getByRole('button',{name:'● Record',exact:true});await record.waitFor({timeout:30000});await record.click();await bar.locator('.meeting-live').waitFor({timeout:60000});await sleep(6000);
    const top=page.locator('.ask-dialog',{hasText:'Show recordings at the top of the screen?'});if(await top.isVisible())await top.getByRole('button',{name:'Not now'}).click();
    // Paused, because a running clock in the shade never lets Android describe what is on the screen.
    await bar.getByRole('button',{name:'Pause',exact:true}).click();await bar.getByRole('button',{name:'Resume',exact:true}).waitFor({timeout:15000});
    adb('shell','input','keyevent','KEYCODE_HOME');await sleep(20000);adb('shell','cmd','statusbar','expand-notifications');await sleep(2500);if(!await tap(/^Stop$/i,8)){await device.screenshot({path:'/tmp/shots/no-stop.png'});throw Error('No Stop on the notification: '+seen());}
    await begun();adb('shell','cmd','statusbar','collapse');J.log('PASS the work begins with that press');away();await over(40);await back();const s=await J.meetingState(page,name);J.log('  on coming back:',JSON.stringify(s.sessions));assert.equal(s.sessions[0][0],'stopped');assert.ok(!['queued','running'].includes(s.sessions[0][1]),'still waiting');J.log('PASS a recording stopped from outside was worked on while locked');}
   // The recording shows in Android's own status area: the notification asks to be a live one, and is.
   else if(step==='record-while-busy'){
    for(const p of ['RECORD_AUDIO','POST_NOTIFICATIONS'])adb('shell','pm','grant',APP,'android.permission.'+p);
    await J.recordWhileBusy(page,pick,{live:async()=>{
     const all=adb('shell','dumpsys','notification','--noredact'),mine=all.split(/(?=NotificationRecord\()/).find(n=>n.includes('pkg='+APP)&&/Recording meeting/.test(n))||'';assert.ok(mine,'the recording has no notification');
     assert.match(mine,/requestPromotedOngoing=Boolean \(true\)/);J.log('  live notification:',/flags=[^\n]*/.exec(mine)?.[0].slice(0,160),'| allowed',JSON.stringify(await page.evaluate(()=>Capacitor.Plugins.MeetingNative.liveUpdates())));
     adb('shell','input','keyevent','KEYCODE_HOME');await sleep(2500);await device.screenshot({path:'/tmp/shots/recording-home.png'});adb('shell','cmd','statusbar','expand-notifications');await sleep(2000);await device.screenshot({path:'/tmp/shots/recording-shade.png'});adb('shell','cmd','statusbar','collapse');
     adb('shell','am','start','-n',APP+'/.MainActivity');await sleep(2500);
    }});}
   // A phone without Gemma, because it was turned off: it records and transcribes, says how to get the
   // summary, and its meeting goes to the person's own Drive.
   else if(step==='drive-without-ai'){
    fs.copyFileSync(path.join(__dirname,'fixtures/web-meetings.json'),DRIVE);keepDrive=await Drive.onPhone(page,DRIVE);await J.connectDrive(page);await J.webMeetings(page);await J.driveWithoutAI(page,pick,keepDrive);
   }
   else if(step==='logout-while-sending'){keepDrive??=await Drive.onPhone(page,DRIVE);await J.logoutWhileSending(page);}
   // One press on Share, and Android's own menu is there with the notebook as a PDF.
   else if(step==='share'){
    const exports=()=>adb('shell','run-as',APP,'find','cache/exports','-name','*.pdf').split('\n').map(x=>x.trim()).filter(Boolean),title=await page.locator('#docName').inputValue();let before=[];try{before=exports();}catch{}
    const tab=page.locator('[data-show=page]'),press=page.locator('#exportPDF');if(!await press.isVisible())await tab.click();assert.equal((await press.innerText()).trim(),'Share');await press.click();
    let top='';for(let i=0;i<30&&!/Chooser|Resolver/.test(top);i++){await sleep(1000);top=(adb('shell','dumpsys','activity','activities').match(/(?:topResumedActivity|mResumedActivity)[^\n]*/)||[''])[0];}await sleep(1500);await device.screenshot({path:'/tmp/shots/share-menu.png'});assert.match(top,/Chooser|Resolver/,'the share menu did not open: '+top);J.log('  in the menu:',seen());
    const [file]=exports().filter(x=>!before.includes(x));assert.ok(file?.endsWith('/'+title.replace(/[\\/:*?"<>|]/g,'_')+'.pdf'),file);assert.equal(adb('shell','run-as',APP,'head','-c','5',"'"+file+"'"),'%PDF-');
    adb('shell','input','keyevent','KEYCODE_BACK');await sleep(2000);assert.equal(await page.locator('dialog[open]').count(),0);await page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');J.log('PASS Share opens the menu of the phone with',file.split('/').at(-1));
   }
   // Camera opens the camera of the phone, not its gallery, and a photo taken there is on the page.
   else if(step==='camera'){
    const top=()=>(adb('shell','dumpsys','activity','activities').match(/(?:topResumedActivity|mResumedActivity)[^\n]*/)||[''])[0],pictures=()=>page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{return (await l.list()).flatMap(d=>(d.objects||[]).filter(o=>o.kind==='image'&&!o.paperBackground)).length;}finally{l.db.close();}});
    for(const p of ['CAMERA','ACCESS_FINE_LOCATION'])for(const a of ['com.android.camera2','com.google.android.GoogleCamera'])try{adb('shell','pm','grant',a,'android.permission.'+p);}catch{}
    if(await page.locator('#library.open').isVisible())await page.locator('#documents .document').first().click();await page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await sleep(1500);const before=await pictures();await page.locator('#phoneAdd').click();await page.locator('.phone-insert[open]').getByRole('button',{name:'Camera',exact:true}).click();
    let now='';for(let i=0;i<20&&(!now||now.includes(APP));i++){await sleep(1000);now=top();}await sleep(2500);await device.screenshot({path:'/tmp/shots/camera.png'});assert.match(now,/camera/i,'not the camera: '+now);J.log('PASS Camera opens',/ u\d+ (\S+)/.exec(now)?.[1]);
    // The emulator's camera shows a made-up room. Its buttons have names for people who cannot see them.
    const press=async(words,tries)=>{for(let i=0;i<tries;i++){try{adb('shell','uiautomator','dump','/sdcard/window.xml');const m=[...adb('shell','cat','/sdcard/window.xml').matchAll(/<node [^>]*>/g)].map(x=>x[0]).find(n=>words.test((/content-desc="([^"]*)"/.exec(n)||[])[1]||'')||words.test((/ text="([^"]*)"/.exec(n)||[])[1]||'')),b=m&&/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(m);if(b){adb('shell','input','tap',String((+b[1]+ +b[3])>>1),String((+b[2]+ +b[4])>>1));return true;}}catch{}await sleep(1200);}return false;};
    await press(/^(next|got it|ok|no thanks|not now)$/i,2);if(!await press(/^(shutter|take photo)/i,6))adb('shell','input','keyevent','KEYCODE_CAMERA');await sleep(3000);await press(/^(done|ok|use photo)$/i,8);await sleep(4000);if(!top().includes(APP)){await device.screenshot({path:'/tmp/shots/camera-stuck.png'});adb('shell','input','keyevent','KEYCODE_BACK');throw Error('The photo was not handed back: '+top());}
    for(let i=0;i<20&&await pictures()===before;i++)await sleep(1000);assert.equal(await pictures(),before+1,'the photo is on the page');await sleep(1000);await device.screenshot({path:'/tmp/shots/camera-photo.png'});J.log('PASS and the photo is on the page');await page.locator('.object-controls').getByRole('button',{name:'Delete'}).click();await sleep(1500);assert.equal(await pictures(),before);
   }
   // Words that change while someone has them open. There is one device here, so the news is written beside the open page.
   else if(step==='edits-meet'){const E=require('./edits-meet.cjs'),name='Edits that meet',failed=[];await E.makeHere(page,name);await start();await J.open(page,name);await page.locator('.meeting-bar').first().waitFor();await sleep(1000);
    await E.editsMeet(page,name,async(what,test)=>{try{await test();J.log('PASS',what);}catch(e){failed.push(what);J.log('FAIL',what,String(e.message).split('\n').slice(0,6).join(' '));await device.screenshot({path:'/tmp/shots/'+what.replace(/\W+/g,'-').slice(0,60)+'.png'}).catch(()=>{});}},E.putHere(page,name));assert.deepEqual(failed,[]);}
   else if(step==='reopen')await J.reopened(page);
   else throw Error('Unknown step '+step);
  }
  assert.deepEqual(errors,[]);
 }catch(e){failed=e;try{await device.screenshot({path:'/tmp/shots/failed.png'});memory();}catch{}}
 await device?.close();if(failed)throw failed;
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>process.exit());

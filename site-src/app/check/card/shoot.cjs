// node shoot.cjs ROOT OUT [platform] [scheme] [width] [only]
const PW=require('playwright'),E=process.env.ENGINE,{spawn}=require('child_process'),fs=require('fs'),path=require('path');
const [,,root,out,platform='linux',scheme='light',width='860',only='']=process.argv;fs.mkdirSync(out,{recursive:true});
const H=36e5,T0=new Date('2027-01-12T16:05:00').getTime();
const MIN=6e4,session=(id,at,min,more={})=>({recordingId:id,deviceKey:'11111111-1111-4111-8111-111111111111',state:'stopped',startedAt:T0+at,elapsedMs:min*MIN+13000,syncAudio:true,engine:'native-aac',consent:true,mode:'in-person',processing:{state:'complete',origin:'x'},...more});
const chunk=(id,i)=>({recordingId:id,index:i,startMs:i*15000,durationMs:15000,mime:'audio/mp4',size:10,sha256:'a'.repeat(64)});
const LINES=['Let us settle the date for the star party. Saturday the 16th, at the school field, from half past seven.','We have two telescopes ready. Asha is asking the astronomy club for a third.','About sixty children have signed up. Groups of ten, ten minutes at each telescope.','The parents group will pay for the hot chocolate, up to three thousand rupees.','If it is cloudy we move to the 23rd, but the school has not confirmed that yet.'];
const text=(id,n=5)=>Object.fromEntries(LINES.slice(0,n).map((t,i)=>[id+'-t'+i,{recordingId:id,index:i,startMs:i*41000,endMs:i*41000+30000,text:t}]));
const sum=id=>({[id]:{recordingId:id,schema:3,language:'en',generatedAt:T0+H,keyPoints:['The star party is Saturday 16 January at the school field, from 7:30 PM','Three telescopes in total, two are ready','About 60 children, in groups of 10, ten minutes at each telescope','The parents group pays for hot chocolate, up to 3,000 rupees'].map(text=>({text})),actions:['Asha: ask the astronomy club for the third telescope by Wednesday','Ravi: write to the principal tomorrow morning'].map(text=>({text})),questions:['Will the car park lights be off?','Blocker: the school has not confirmed the 23rd as a rain date'].map(text=>({text}))}});
const info={meetingInfo:{header:{title:'Star party planning',participants:'Asha, Ravi, Meera, Mr. Thomas'}}};
const wave=(x,y,n=90,w=.0022)=>Array.from({length:n},(_,i)=>[x+i*w,y+.24*Math.sin(i/3.1)*Math.cos(i/11),.7].map(v=>Math.round(v*1e4)).join(',')).join(';');
const ink={meetingInfo:{header:{ink:{title:[wave(.02,.5),wave(.26,.5,60)],participants:[wave(.02,.5,70),wave(.21,.5,50)]},read:{title:'Star party planning',participants:'Asha, Ravi'}}}};
const done=()=>({...info,meetingSessions:{r1:session('r1',0,42)},meetingChunks:{'r1-0':chunk('r1',0),'r1-1':chunk('r1',1)},meetingText:text('r1'),meetingSummary:sum('r1')});
const READY={ready:true,available:true,textAvailable:true},local=s=>({state:{on:true,textReady:true,ready:true,removing:false,progress:null,problem:'',speech:{known:true,possible:true,ready:true,progress:null,waiting:'',problem:'',bytes:575e6},...s}});
const S={
 'new':[{},{}],
 'waiting-wifi':[{},{fix:{ai:{ready:false,available:true,textAvailable:false,textState:'download'},local:local({textReady:false,ready:false,bytes:3.66e9,remaining:3.66e9,speech:{known:true,possible:true,ready:false,progress:null,waiting:'wifi',problem:'',bytes:575e6}})}}],
 'low-memory':[{},{fix:{ai:{ready:false,available:false,reason:'This device cannot record meetings. That needs 5 GB of memory.'}}}],
 'recording':[{...info},{act:'record'}],'paused':[{...info},{act:'pause'}],
 'elsewhere':[{...info,meetingSessions:{r1:session('r1',0,3,{state:'recording'})}},{}],
 'transcribing':[{...info,meetingSessions:{r1:session('r1',0,42,{processing:{state:'running',origin:'x'}})},meetingChunks:{'r1-0':chunk('r1',0)}},{stage:{stage:'Transcribing',completed:34,total:100}}],
 'summarising':[{...info,meetingSessions:{r1:session('r1',0,42,{processing:{state:'running',origin:'x'}})},meetingChunks:{'r1-0':chunk('r1',0)},meetingText:text('r1')},{stage:{stage:'Writing the summary',completed:60,total:100}}],
 'done':[done(),{}],'done-open':[done(),{act:'open'}],'playing':[done(),{act:'play'}],
 'handwritten':[{...done(),...ink},{}],
 'failed':[{...info,meetingSessions:{r1:session('r1',0,42,{processing:{state:'failed',reason:'The notes could not be finished. Close other apps and try again.',origin:'x'}})},meetingChunks:{'r1-0':chunk('r1',0)}},{}],
 'no-summary-model':[{...done(),meetingSummary:{}},{fix:{ai:{ready:true,available:true,textAvailable:false,textState:'unsupported',textReason:'This computer has too little memory for summaries.'}}}],
 'download-model':[{...done(),meetingSummary:{}},{fix:{ai:{ready:true,available:true,textAvailable:false,textState:'download'},local:local({bytes:3.66e9,remaining:3.66e9})}}],
 'several':[{...info,meetingSessions:{r1:session('r1',0,42),r2:session('r2',2*H,11,{state:'interrupted',reason:'Recording ended when the computer went to sleep.'}),r3:session('r3',3*H,5)},meetingChunks:{'r1-0':chunk('r1',0),'r3-0':chunk('r3',0)},meetingText:{...text('r1',2),...text('r3',2)},meetingSummary:sum('r3')},{act:'open'}],
 'long':[{...done(),meetingInfo:{header:{title:'Planning the winter star party, the bake sale and the bus roster for the whole of the second term',participants:'Asha Kulkarni, Ravi Deshpande, Meera Joshi, Mr. Thomas, the astronomy club, the parents group and two people from the bus company'}}},{title:'Meeting · Wednesday, 23 September 2026 at 11:45 in the assembly hall with the whole parents group'}],
 'read-only':[done(),{write:false}],
};
(async()=>{const port=9000+Math.floor(Math.random()*900),srv=spawn('node',[path.join(__dirname,'server.cjs'),port,path.resolve(root)],{stdio:'inherit'});await new Promise(r=>setTimeout(r,500));
 const b=await PW[E].launch(E==='chromium'?{args:['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required']}:E==='firefox'?{firefoxUserPrefs:{'media.navigator.streams.fake':true,'media.navigator.permission.disabled':true,'media.autoplay.default':0}}:{});let bad=0;const heights={};
 const names=Object.keys(S).filter(n=>!(E==='webkit'&&/^(recording|paused)$/.test(n))&&!only||only.split(',').includes(n));
 await Promise.all([0,1,2].map(async k=>{const ctx=await b.newContext({viewport:{width:+width+40,height:900},deviceScaleFactor:1.5,colorScheme:scheme,...(E==='chromium'?{permissions:['microphone']}:{}),...(process.env.CALM?{reducedMotion:'reduce'}:{})});
  for(const n of names.filter((_,i)=>i%3===k)){const page=await ctx.newPage();page.on('pageerror',e=>{bad++;console.log(n,'ERROR',e.message);});page.on('console',m=>m.type()==='error'&&!/404|Failed to load/.test(m.text())&&console.log(n,m.text().slice(0,200)));
   if(platform!=='web')await page.addInitScript(p=>{globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>p,Plugins:{}};},platform);
   await page.goto(`http://127.0.0.1:${port}/gallery.html`);await page.waitForFunction('globalThis.ready===true');const [rec,{act,...opt}]=S[n];
   heights[n]=await page.evaluate(([r,o])=>show(r,o),[rec,{width:+width,...opt}]);
   try{if(act==='record'||act==='pause'){await page.getByRole('button',{name:/● Record$/}).click();await page.getByText('● Recording',{exact:true}).waitFor({timeout:8000});await page.waitForTimeout(2200);if(act==='pause'){await page.getByRole('button',{name:'Pause',exact:true}).click();await page.getByText('Paused',{exact:true}).waitFor();}}
   if(act==='open'){await page.locator('.meeting-detail summary').nth(1).click();}
   if(act==='play'){await page.getByRole('button',{name:'▶ Play'}).click();await page.waitForTimeout(300);}}catch(e){bad++;console.log(n,'ACT',e.message.slice(0,300));}
   await page.waitForTimeout(200);if(process.env.OUTSIDE)await page.evaluate(()=>{const r=document.querySelector('.page-inset');r.classList.remove('page-inset');r.style.position='relative';r.style.background='var(--panel)';});if(process.env.CONTRAST){const v=await page.evaluate(eval('('+fs.readFileSync(path.join(__dirname,'contrast.js'),'utf8')+')'));for(const x of v)if(x[0]<4.5)console.log('LOW',scheme,n,x.join(' '));if(n==='done-open')console.log('lowest',scheme,JSON.stringify(v));}await page.locator('#stage').screenshot({path:path.join(out,n+'.png')});await page.close();}
  await ctx.close();}));
 await b.close();srv.kill();console.log(JSON.stringify(heights),bad?bad+' errors':'ok');process.exit(bad?1:0);})();

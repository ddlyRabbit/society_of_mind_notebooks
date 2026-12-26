const {_electron}=require('playwright'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),L=require('./lib.cjs'),{scene,sleep,log,shot,Film}=L;
const part=process.argv[2],exe=process.env.APP,wav=process.env.WAV;
(async()=>{
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'nb-'));fs.writeFileSync(path.join(profile,'microphone-allowed'),'1');
 // Placeholder so the drawer shows the released layout. It is never signed in with.
 fs.writeFileSync(path.join(profile,'google-client.json'),JSON.stringify({installed:{client_id:'000000000000-sample.apps.googleusercontent.com',client_secret:'sample-sample-sample'}}));
 const app=await _electron.launch({executablePath:exe,args:['--no-sandbox','--som-private-test-profile='+profile,'--force-device-scale-factor=2','--use-gl=swiftshader',...(part==='meeting'?['--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+wav+'%noloop']:[])],timeout:120000});
 const page=await app.firstWindow();page.on('pageerror',e=>log('PAGEERROR',e.message));page.on('console',m=>{if(m.type()==='error')log('console',m.text().slice(0,300));});
 await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setContentSize(1280,800);});
 await page.waitForSelector('#newNotebook');await L.prime(page);await L.seed(page);await page.reload();await page.waitForSelector('#documents .document');
 const scheme=c=>page.emulateMedia({colorScheme:c});await scheme('light');
 const steps={async screens(){
  await L.openDoc(page,'Backyard telescope');await L.drawer(page,false);
  for(const c of ['light','dark']){await scheme(c);await L.scroll(page,0);await shot(page,'desk-notebook-'+c);await L.scroll(page,360);await shot(page,'desk-diagram-'+c);await L.scroll(page,1010);await shot(page,'desk-parts-'+c);}
  const h=await page.evaluate(()=>document.querySelector('#pageArea').scrollHeight);log('scrollHeight',h);
  for(const c of ['light','dark']){await scheme(c);for(const f of [.36,.42])await L.scroll(page,h*f).then(()=>shot(page,'desk-moon-'+Math.round(f*100)+'-'+c));}
  await scheme('light');await L.scroll(page,0);await page.locator('[data-show=insert]').click();await shot(page,'desk-insert');await page.locator('[data-show=page]').click();await shot(page,'desk-page');await page.locator('[data-show=draw]').click();
  for(const c of ['light','dark']){await scheme(c);await L.drawer(page,true);await page.locator('[data-folder]',{hasText:'Astronomy'}).first().click();await shot(page,'desk-library-'+c);}
  await scheme('light');await page.locator('#search').fill('mirror');await sleep(6000);await shot(page,'desk-search');await page.locator('#search').fill('');await sleep(600);
  await L.openDoc(page,'Observing the Moon');await L.drawer(page,false);await sleep(1500);for(const c of ['light','dark']){await scheme(c);await sleep(500);await shot(page,'desk-pdf-'+c);}await scheme('light');
  await L.openDoc(page,'Sourdough');await L.drawer(page,false);await shot(page,'desk-bread');
 },async films(){
  await L.openDoc(page,'Backyard telescope');await L.drawer(page,false);const film=new Film('film-write'),h=await page.evaluate(()=>document.querySelector('#pageArea').scrollHeight);
  // The third page is where tonight's notes go.
  const top=await page.evaluate(async()=>{const a=document.querySelector('#pageArea');a.scrollTop=a.scrollHeight;await new Promise(r=>setTimeout(r,900));return a.scrollTop;});log('top',top,h);
  const b=await page.locator('#inkCanvas').boundingBox();log('canvas',b);await page.evaluate(y=>{const a=document.querySelector('#pageArea');a.scrollTop+=y-70;},b.y);await sleep(900);log('canvas',await page.locator('#inkCanvas').boundingBox());
  await page.locator('#pen').click();await film.frame(page,20);await L.write(page,scene.live,film,8);await film.frame(page,45);film.end();
  // Scroll: one long notebook.
  const roll=new Film('film-scroll');await L.scroll(page,0);await sleep(700);await roll.frame(page,20);const end=await page.evaluate(()=>{const a=document.querySelector('#pageArea');return a.scrollHeight-a.clientHeight;});
  for(let i=1;i<=170;i++){const t=i/170,e=t<.5?2*t*t:1-(-2*t+2)**2/2;await L.scroll(page,end*e);await sleep(25);await roll.frame(page);}await roll.frame(page,30);roll.end();
 },async read(){
  await L.openDoc(page,'Things to pack');await L.drawer(page,false);await shot(page,'desk-ink-before');
  await page.locator('#cleanInk').click();const get=page.getByRole('button',{name:'Download',exact:true});await get.waitFor({timeout:20000});await shot(page,'desk-reader-consent');await get.click();
  await page.waitForFunction(()=>/Turned|could not|No words|Nothing/.test(document.querySelector('#toast').textContent),null,{timeout:900000});log('toast',await page.locator('#toast').textContent());await shot(page,'desk-ink-after');
  await page.locator('#undo').click();await sleep(1500);await shot(page,'desk-ink-undone');
  const film=new Film('film-read',20);await film.frame(page,24);await page.locator('#cleanInk').click();const t0=Date.now();while(Date.now()-t0<240000){await film.frame(page);if(/Turned|could not/.test(await page.locator('#toast').textContent())&&Date.now()-t0>1200)break;}for(let i=0;i<4;i++){await sleep(150);await film.frame(page,10);}film.end();log('read ms',Date.now()-t0);
 },async meeting(){
  await L.openDoc(page,'School star party');await L.drawer(page,false);await page.locator('[data-show=insert]').click();await page.locator('#addMeeting').click();await page.waitForSelector('.meeting-bar');await sleep(2500);
  await page.getByLabel('Title',{exact:true}).fill('Star party planning');await page.keyboard.press('Enter');await page.getByLabel('Participants',{exact:true}).fill('Meera, Arjun, Sofia');await page.keyboard.press('Enter');await sleep(900);
  await shot(page,'desk-meeting-setup');const dl=page.getByRole('button',{name:/Download meeting models/});log('models',await dl.textContent());await dl.click();await sleep(15000);await shot(page,'desk-meeting-download');
  const rec=page.getByRole('button',{name:/● Record$/});await rec.waitFor({timeout:45*60000});log('models ready');await sleep(1500);await shot(page,'desk-meeting-ready');
  const film=new Film('film-meeting',12);await film.frame(page,8);await rec.click();await page.getByText('● Recording',{exact:true}).waitFor({timeout:30000});const secs=Number(process.env.SECS||80),t0=Date.now();let snapped=false;
  while(Date.now()-t0<secs*1000){if((Date.now()-t0)<9000)await film.frame(page);else{if(!snapped){snapped=true;await shot(page,'desk-meeting-recording');}await sleep(500);}}
  await page.getByRole('button',{name:'Stop',exact:true}).click();log('stopped');const s0=Date.now();
  while(Date.now()-s0<40*60000){await film.frame(page);const done=await page.evaluate(()=>[...document.querySelectorAll('.meeting-detail li')].length);if(done)break;await sleep(film.n<200?700:3000);}
  log('summary s',(Date.now()-s0)/1000);await film.frame(page,30);film.end();
  log('SUMMARY',await page.locator('.meeting-detail').first().innerText());await page.locator('.meeting-detail summary').nth(1).click();await sleep(700);log('TRANSCRIPT',await page.locator('.meeting-transcript').innerText());
  for(const c of ['light','dark']){await scheme(c);await sleep(400);await page.evaluate(()=>document.querySelector('.meeting-workspace').scrollIntoView({block:'start'}));await shot(page,'desk-meeting-full-'+c);
   await page.evaluate(()=>document.querySelectorAll('.meeting-detail')[1].scrollIntoView({block:'start'}));await shot(page,'desk-transcript-'+c);}
  await scheme('light');await page.locator('.meeting-detail summary').nth(1).click();await sleep(500);for(const c of ['light','dark']){await scheme(c);await page.evaluate(()=>document.querySelector('.meeting-workspace').scrollIntoView({block:'start'}));await shot(page,'desk-summary-'+c);}
 }};
 try{await steps[part]();}catch(e){log('FAILED',e.stack);await page.screenshot({path:path.join(L.OUT,'fail-'+part+'.png')}).catch(()=>{});process.exitCode=1;}
 await app.evaluate(({app})=>{app.__closing=true;app.exit(0);}).catch(()=>{});setTimeout(()=>process.exit(),4000);
})().catch(e=>{console.error(e);process.exit(1);});

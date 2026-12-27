"""The Local AI switch and the automatic transcription download, in the real app.

The phone is an imitation: its plugins answer as the Android ones do and keep their
files in localStorage, so a reload is a restart of the app. The real plugins are
tried on an emulator by tests/android-journey.cjs.
"""
import functools,http.server,os,subprocess,sys,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_flow import returning,new_notebook,page_ready,open_library
PARTS=['card','switch','mobile','offline','cut','stuck','small','slow','browser']
if len(sys.argv)<2:
    # Each part is a phone of its own, so they run side by side.
    runs=[(n,subprocess.Popen([sys.executable,__file__,n],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)) for n in PARTS]
    failed=[]
    for n,r in runs:
        out=r.communicate()[0];print(out,end='')
        if r.returncode:failed.append(n)
    sys.exit('Failed: '+', '.join(failed) if failed else 0)
PART=sys.argv[1]
root=Path(__file__).resolve().parent.parent/'web'
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
PHONE=r"""
(()=>{
 const disk=k=>localStorage.getItem('disk.'+k)==='1',put=(k,v)=>v?localStorage.setItem('disk.'+k,'1'):localStorage.removeItem('disk.'+k),log=s=>{const a=JSON.parse(localStorage.getItem('calls')||'[]');a.push(s);localStorage.setItem('calls',JSON.stringify(a));};
 const flag=(k,d)=>localStorage.getItem('phone.'+k)??d,heard={},listen=(name)=>async(e,f)=>{(heard[name]??=new Set()).add(f);return {remove:async()=>{heard[name].delete(f);}};},tell=(name,d)=>{for(const f of heard[name]||[])f(d);};
 const S={pack:'native-thewhisper-turbo-q5_0',bytes:574925960,modelBytes:574040862,sha256:'fee6d43e3197c50f5561dd01fac580cf4636f22da77139cdfdc3abffa27d89d3',vadBytes:885098,vadVersion:'6.2.0',vadModelSHA256:'2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987'};
 const speech=()=>({...S,installed:disk('speech'),verified:disk('speech'),runtimeVerified:disk('speech'),vadVerified:disk('speech'),sustainedSwitchVerified:disk('speech')});
 const G={modelId:'gemma-4-e4b',bytes:3659530240},gemma=()=>({...G,installed:disk('gemma'),verified:disk('gemma'),backend:disk('gemma')?'gpu':null}),sleep=ms=>new Promise(r=>setTimeout(r,ms));
 // As in GemmaNative.java, closing one session leaves the others alone.
 let stopped=false,installing=null;
 async function run(name,event,session,total,stop){for(let i=1;i<=20;i++){if(stop())throw Error('Cancelled');if(flag('net','wifi')==='none')throw Error('The download stopped. Check the connection and try again; it continues where it stopped.');tell(event,{session,loaded:Math.round(total*i/20),total});await sleep(Number(flag('step','25')));}put(name,true);}
 globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',Plugins:{
  WorkspaceNative:{addListener:async()=>({remove:async()=>{}}),secureGet:async()=>({value:null}),getSecret:async()=>({value:null}),setSecret:async()=>({ok:true}),deleteSecret:async()=>({ok:true})},
  AndroidSpeechNative:{probe:async()=>flag('ram','12')<6?{available:false}:{...speech(),available:true,runtimeCandidate:true,backend:'native-cpu',npu:false,gpuVerified:false,packs:[{id:S.pack,bytes:S.bytes,modelBytes:S.modelBytes,sha256:S.sha256}]},status:async()=>{log('speech status');await sleep(Number(flag('check','0')));return speech();},
   install:async a=>{log('speech download');await run('speech','speech',a.session,S.bytes,()=>false);return speech();},close:async()=>({}),transcribe:async()=>{throw Error('not in this test');},addListener:listen('speech')},
  GemmaNative:{probe:async()=>({...G,available:flag('ram','12')>=12,reason:flag('ram','12')>=12?null:'memory'}),status:async()=>gemma(),keepAwake:async()=>({}),network:async()=>({online:flag('net','wifi')!=='none',metered:flag('net','wifi')==='mobile'}),
   install:async a=>{stopped=false;installing=a.session;log('gemma download');await run('gemma','gemma',a.session,G.bytes,()=>stopped);return gemma();},generate:async()=>{throw Error('not in this test');},close:async a=>{if(a?.session===installing)stopped=true;return {};},
   remove:async()=>{log('gemma remove');stopped=true;await sleep(60);const had=disk('gemma');if(flag('stuck','')!=='1')put('gemma',false);return {freed:had&&!disk('gemma')?G.bytes:0,left:disk('gemma')?G.bytes:0};},addListener:listen('gemma')}
 }};
})();
"""
SHOTS=os.getenv('SHOTS')
def shot(page,name):
    if SHOTS:page.screenshot(path=f'{SHOTS}/{name}.png')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM') or None,args=['--no-sandbox'])
    def phone(ram='12',net='wifi',step='25',size=(390,844)):
        page=browser.new_context(viewport={'width':size[0],'height':size[1]},has_touch=True).new_page();page.set_default_timeout(10000);page.errors=[];page.on('pageerror',lambda e:page.errors.append(str(e)))
        page.add_init_script(f"for(const [k,v] of Object.entries({{ram:'{ram}',net:'{net}',step:'{step}'}}))if(localStorage.getItem('phone.'+k)===null)localStorage.setItem('phone.'+k,v);"+PHONE)
        page.goto(base);page.get_by_role('heading',name='Your language').wait_for()
        if ram!='4':page.locator('#dialogBody',has_text='575 MB, downloads once by itself').wait_for()
        else:page.wait_for_timeout(600);assert '575' not in page.locator('#dialogBody').inner_text()
        shot(page,'first-start-'+ram+net)
        page.locator('#dialogBody').get_by_role('button',name='English',exact=True).click();page.get_by_role('heading',name='Your language').wait_for(state='hidden');return page
    def open_accounts(page):
        open_library(page)
        page.locator('#accountsMenu').click()
        page.locator('#localAIPanel').wait_for()
    panel=lambda page:page.locator('#localAIPanel')
    says=lambda page,text,ms=8000:page.locator('#localAIPanel',has_text=text).wait_for(state='attached',timeout=ms)
    calls=lambda page:[c for c in page.evaluate("()=>JSON.parse(localStorage.getItem('calls')||'[]')") if c!='speech status']
    disk=lambda page:page.evaluate("()=>['speech','gemma'].filter(k=>localStorage.getItem('disk.'+k)==='1')")
    if PART=='card':
        # A synced meeting, opened with the same Android services as the setup tests.
        ctx=returning(browser.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,service_workers='block'))
        page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.add_init_script(PHONE+"""
          localStorage.setItem('disk.gemma','1');localStorage.setItem('disk.speech','1');localStorage.setItem('som.localAI.v1','on');
          Capacitor.Plugins.WorkspaceNative.takeIncomingShare=async()=>({});
          Capacitor.Plugins.MeetingNative={
            addListener:async(name,fn)=>{if(name==='openRecording')window.openRecording=fn;return {remove(){}}},
            start:async({id})=>{window.liveId=id;await new Promise(r=>window.allowMic=r);window.started=performance.now()},
            status:async()=>({state:'recording',startedAt:Date.now()-84000,elapsedMs:84000+Math.round(performance.now()-started),chunks:[]}),
            invalidate:async()=>({})
          };
        """)
        page.goto(base);page.wait_for_function("!!document.querySelector('#newNotebook')?.onclick")
        page.evaluate("""async()=>{
          const {Library}=await import('./src/library.js'),l=await new Library().open(),a={binding:null,lockTokens:[]};
          const d=await l.createNotebook('Review','blank'),pageId=d.pages[0].id;
          const doc=await l.createSection(d.id,{title:'Meeting · Sunday, December 27, 2026 at 2:45 PM',type:'meeting',afterPageId:pageId,replacePlaceholder:false},a);
          const sec=doc.sections.find(s=>s.type==='meeting'),recordingId='session1';
          const put=(k,key,v)=>l.putSectionRecord(d.id,sec.id,k,key,v,a);
          await put('blockLayout','position',{pageId,y:0});
          await put('meetingInfo','header',{title:'Locomotion review',participants:'Mira and Sam'});
          await put('meetingSessions',recordingId,{recordingId,state:'stopped',startedAt:Date.now(),elapsedMs:15000,processing:{state:'complete'}});
          await put('meetingChunks','session1-0',{recordingId,index:0,startMs:0,durationMs:15000,mime:'audio/mp4',size:40000,sha256:'a'.repeat(64)});
          await put('meetingText','part',{recordingId,text:'Try gravel on Friday.',startMs:1200});
          await put('meetingSummary',recordingId,{recordingId,schema:3,generatedAt:Date.now(),keyPoints:[{text:'Stable gait.'}],actions:[{text:'Repeat on gravel.'}],questions:[{text:'What about rain?'}]});
        }""")
        page.reload();page_ready(page);open_library(page)
        page.locator('#documents .document',has_text='Review').first.click()
        sheet=page.locator('.meeting-sheet').first
        sheet.locator('.meeting-part[data-part=questions]').wait_for()
        assert sheet.get_by_role('textbox',name='Title').input_value()=='Locomotion review'
        for w,h in [(390,844),(870,1392),(1392,870),(320,700)]:
            page.set_viewport_size({'width':w,'height':h})
            page.wait_for_function("""stacked=>{
              const y=part=>document.querySelector('.meeting-part[data-part='+part+']').getBoundingClientRect().top;
              return (y('actions')<y('questions'))===stacked
            }""",arg=w<500)
            assert sheet.evaluate("""s=>[s,...s.querySelectorAll('div,summary,header')].every(e=>e.scrollWidth<=e.clientWidth+2)"""),w
            assert sheet.get_by_role('button',name='Play',exact=True).is_visible()
            assert sheet.get_by_role('button',name='Delete audio').is_visible()
            shot(page,'meeting-'+str(w))
        sheet.locator('.meeting-detail').last.locator('summary span').click()
        sheet.locator('.meeting-transcript',has_text='Try gravel').wait_for()
        sheet.get_by_role('button',name='● Resume').click()
        page.wait_for_function("!!window.allowMic")
        dock=page.locator('#recordingIndicator')
        assert dock.is_hidden()
        page.evaluate('allowMic()')
        timer=sheet.locator('.meeting-timer');timer.wait_for()
        page.wait_for_function("prev=>document.querySelector('.meeting-timer')?.textContent!==prev",arg=timer.inner_text())
        assert dock.is_hidden() and timer.is_visible()
        assert sheet.get_by_role('button',name='Pause').bounding_box()['y']==sheet.get_by_role('button',name='Stop').bounding_box()['y']
        # Only a live notification can return to this meeting from the drawer.
        open_library(page)
        page.evaluate("openRecording({id:'stale'})")
        assert page.locator('#library.open').is_visible()
        page.evaluate('openRecording({id:liveId})')
        page.locator('#library.open').wait_for(state='detached')
        assert dock.is_hidden() and not page.evaluate("document.body.classList.contains('recording-visible')")
        assert not errors,errors
        ctx.close()
    if PART=='switch':
        # 1. Transcription comes by itself; Gemma waits for a tap.
        page=phone();says(page,'Transcription is ready');assert calls(page)==['speech download'],calls(page)
        open_accounts(page);box=panel(page).get_by_role('switch',name='Local AI on this device');assert box.is_checked();shot(page,'on-not-downloaded')
        panel(page).get_by_role('button',name='Download · 3.7 GB').click();says(page,'Downloading Gemma 4');says(page,'Gemma 4 writes summaries');shot(page,'on-ready')
        assert disk(page)==['speech','gemma']
        # 2. Off is one press: it deletes Gemma, keeps transcription, and stays off after a restart.
        box.click();says(page,'Off. Meetings still record');assert disk(page)==['speech'];assert '3.7 GB freed' in page.locator('#toast').inner_text();shot(page,'off')
        before=len(calls(page));page.reload();says(page,'Off. Meetings still record');says(page,'Transcription is ready');page.wait_for_timeout(500);assert 'gemma download' not in calls(page)[before:]
        # 3. With it off a meeting still records, and handwriting says where else to go.
        new_notebook(page);skip=page.locator('.tour').get_by_role('button',name='Skip');skip.wait_for();skip.click();skip.wait_for(state='detached')
        tab=page.locator('.bar-tabs [data-show=insert]')
        if tab.is_visible():tab.click()
        page.locator('#addMeeting').click();bar=page.locator('.meeting-bar').first;bar.wait_for();help=page.locator('.meeting-help').first;help.wait_for();assert 'Local AI is off' in help.inner_text() and 'ChatGPT or Claude' in help.inner_text();shot(page,'meeting-off')
        assert bar.get_by_role('button',name='Import audio').is_visible(),bar.inner_text()
        # 4. On again from the same place: one press downloads it, and the open meeting follows.
        open_accounts(page);panel(page).get_by_role('switch').click()
        says(page,'Gemma 4 writes summaries');assert disk(page)==['speech','gemma'];help.wait_for(state='detached')
        page.reload();says(page,'Gemma 4 writes summaries');assert not page.errors,page.errors;page.context.close()
    if PART=='mobile':
        # 5. Mobile data: transcription waits, and one tap is enough.
        page=phone(net='mobile');says(page,'downloads on Wi-Fi (575 MB)');assert calls(page)==[];open_accounts(page);shot(page,'mobile-data')
        panel(page).get_by_role('button',name='Download now').click();says(page,'Transcription is ready');page.context.close()
    if PART=='offline':
        # 6. No connection: it waits, and starts by itself when there is one.
        page=phone(net='none');says(page,'downloads when you are online');page.evaluate("()=>{localStorage.setItem('phone.net','wifi');dispatchEvent(new Event('online'))}");says(page,'Transcription is ready');page.context.close()
    if PART=='cut':
        # 7. Cut off half way: it says so without an error window and carries on later.
        page=phone(step='60');says(page,'Getting transcription ready');page.wait_for_function("()=>/ready · [1-9]/.test(document.querySelector('#localAIPanel').textContent)");page.evaluate("()=>localStorage.setItem('phone.net','none')");says(page,'downloads when you are online')
        page.evaluate("()=>{localStorage.setItem('phone.net','wifi');dispatchEvent(new Event('online'))}");says(page,'Transcription is ready');assert not page.errors,page.errors
        # 8. Off during the Gemma download stops it.
        open_accounts(page);panel(page).get_by_role('button',name='Download · 3.7 GB').click();says(page,'Downloading Gemma 4');panel(page).get_by_role('switch').click()
        says(page,'Off. Meetings still record');page.wait_for_timeout(1500);assert disk(page)==['speech'],disk(page)
    if PART=='stuck':
        # 9. A file that cannot be deleted is said plainly, and is tried again at the next start.
        page=phone();says(page,'Transcription is ready');page.evaluate("()=>{localStorage.setItem('disk.gemma','1');localStorage.setItem('som.localAI.v1','on');localStorage.setItem('phone.stuck','1')}");page.reload();says(page,'Gemma 4 writes summaries');open_accounts(page);panel(page).get_by_role('switch').click();says(page,'could not be deleted');shot(page,'stuck')
        page.evaluate("()=>localStorage.removeItem('phone.stuck')");page.reload();says(page,'Off. Meetings still record');page.wait_for_timeout(400);assert disk(page)==['speech'] and 'could not be deleted' not in panel(page).inner_text();page.context.close()
    if PART=='small':
        # 10. 8 GB: no switch, the reason, and recording works. 4 GB: transcription says what it needs and nothing downloads.
        page=phone(ram='8');says(page,'need 12 GB of memory. Copy the transcript into ChatGPT or Claude');says(page,'Transcription is ready');assert panel(page).get_by_role('switch').count()==0;open_accounts(page);shot(page,'8gb');page.context.close()
        page=phone(ram='4');says(page,'cannot record meetings');page.wait_for_timeout(500);assert calls(page)==[];page.context.close()
    if PART=='slow':
        # 12. Right after an update the model is tried once, for a minute on a slow device. A meeting opens at once and follows.
        page=phone();says(page,'Transcription is ready');page.evaluate("()=>{localStorage.setItem('phone.check','7000');localStorage.setItem('calls','[]')}");page.reload();new_notebook(page);skip=page.locator('.tour').get_by_role('button',name='Skip');skip.wait_for();skip.click();tab=page.locator('.bar-tabs [data-show=insert]')
        if tab.is_visible():tab.click()
        page.locator('#addMeeting').click();page.locator('.meeting-bar').first.wait_for(timeout=3500);page.locator('.meeting-help',has_text='Checking').first.wait_for(timeout=1500)
        page.locator('.meeting-bar').first.get_by_role('button',name='Import audio').wait_for(timeout=15000);assert 'speech download' not in calls(page);assert not page.errors,page.errors
    if PART=='browser':
        # 11. A browser has no local AI.
        page=browser.new_page();page.goto(base);page.wait_for_function("document.querySelector('#storagePanel')?.children.length>0");assert page.locator('#localAIPanel').is_hidden()
    browser.close()
print('PASS local AI:',PART)

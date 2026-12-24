"""Native Debug Android WebView smoke using its actual page-level CDP socket."""
import json,subprocess,time,urllib.request,urllib.parse,re,threading,os
from pathlib import Path
import websocket
APP='co.societyofmind.notebooks'
def adb(*args):return subprocess.check_output(['adb',*args],text=True,timeout=15).strip()
adb('shell','am','start','-W','-n',APP+'/.MainActivity')
for _ in range(90):
    try:pid=adb('shell','pidof',APP)
    except subprocess.CalledProcessError:pid=''
    if pid:
        try:
            adb('forward','tcp:9222','localabstract:webview_devtools_remote_'+pid.split()[0])
            targets=json.load(urllib.request.urlopen('http://127.0.0.1:9222/json/list',timeout=2))
            target=next((t for t in targets if t.get('type')=='page' and t.get('url','').startswith('https://localhost')),None)
            if target:break
        except (OSError,ValueError,subprocess.CalledProcessError):pass
    time.sleep(1)
else:raise RuntimeError('Native debug WebView page socket did not load')
connection=None
try:
    # Android WebView exposes Page/Runtime/Input domains, not Chrome's Browser
    # context/download APIs. Talk directly to the inspected page instead of
    # Playwright's desktop-browser connect_over_cdp management protocol.
    socket_url=urllib.parse.urlsplit(target['webSocketDebuggerUrl']);forwarded=urllib.parse.urlunsplit((socket_url.scheme,'127.0.0.1:9222',socket_url.path,socket_url.query,''))
    connection=websocket.create_connection(forwarded,timeout=470,suppress_origin=True)
    serial=0
    def cdp(method,params=None):
        global serial
        serial+=1;current=serial;connection.send(json.dumps({'id':current,'method':method,'params':params or {}}))
        while True:
            reply=json.loads(connection.recv())
            if reply.get('id')!=current:continue
            if 'error' in reply:raise RuntimeError(str(reply['error']))
            return reply['result']
    def evaluate(expression):
        response=cdp('Runtime.evaluate',{'expression':expression,'awaitPromise':True,'returnByValue':True,'userGesture':True})
        if 'exceptionDetails' in response:raise RuntimeError(str(response['exceptionDetails']))
        return response['result'].get('value')
    def perform_pointer(title,expected):
        evaluate('globalThis.__qaPointerDoc='+json.dumps(title))
        evaluate("""(async()=>{for(let i=0;i<200;i++){if(document.querySelector('#pageFrame')?.dataset.pageReady==='true'&&document.querySelector('#pageArea').getAttribute('aria-busy')==='false'&&document.querySelector('#pageLoading').hidden)return true;await new Promise(r=>setTimeout(r,50));}throw Error('Native page did not become writable');})()""")
        # Choose an actually visible, hit-tested canvas region. Canvas can be
        # larger than the WebView viewport after annotation re-render. This is
        # still real native CDP pointer input, never synthetic JS drawing.
        geometry=evaluate("""(()=>{const c=document.querySelector('#inkCanvas'),r=c.getBoundingClientRect(),a=document.querySelector('#pageArea').getBoundingClientRect();window.__qaPointerTrace=[];for(const type of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture'])document.addEventListener(type,e=>window.__qaPointerTrace.push({type,target:e.target.id,pointer:e.pointerType,x:e.clientX,y:e.clientY,button:e.button}),{capture:true});const left=Math.max(0,r.left,a.left),top=Math.max(0,r.top,a.top),right=Math.min(innerWidth,r.right,a.right),bottom=Math.min(innerHeight,r.bottom,a.bottom),points=[];for(const fx of [.25,.5,.75])for(const fy of [.25,.5,.75]){const x=left+(right-left)*fx,y=top+(bottom-top)*fy,hit=document.elementFromPoint(x,y);points.push({x,y,hit:hit?.id||hit?.tagName});}return{canvas:{left:r.left,top:r.top,right:r.right,bottom:r.bottom},area:{left:a.left,top:a.top,right:a.right,bottom:a.bottom},viewport:{width:innerWidth,height:innerHeight},visible:{left,top,right,bottom},points,tool:document.querySelector('#pen').getAttribute('aria-pressed'),dialog:document.querySelector('dialog[open]')?.id||null,page:document.querySelector('#pageLabel').textContent,document:document.querySelector('#docName').textContent};})()""")
        print('Native pointer geometry:',json.dumps(geometry),flush=True)
        assert geometry['tool']=='true' and geometry['dialog'] is None and geometry['document']==title,geometry
        visible=geometry['visible'];assert visible['right']-visible['left']>40 and visible['bottom']-visible['top']>40,geometry
        hits=[p for p in geometry['points'] if p['hit']=='inkCanvas']
        assert len(hits)>=2,geometry
        # Draw wholly inside the visible ink canvas between two independently
        # hit-tested points. A single intercepted pointer cannot satisfy this test.
        p0=hits[0];p1=next((p for p in reversed(hits) if abs(p['x']-p0['x'])+abs(p['y']-p0['y'])>20),None)
        assert p1,geometry
        x0,y0=p0['x'],p0['y'];x1,y1=p1['x'],p1['y']
        cdp('Input.dispatchMouseEvent',{'type':'mouseMoved','x':x0,'y':y0,'button':'none','buttons':0})
        cdp('Input.dispatchMouseEvent',{'type':'mousePressed','x':x0,'y':y0,'button':'left','buttons':1,'clickCount':1})
        for i in range(1,13):cdp('Input.dispatchMouseEvent',{'type':'mouseMoved','x':x0+(x1-x0)*i/12,'y':y0+(y1-y0)*i/12,'button':'left','buttons':1})
        cdp('Input.dispatchMouseEvent',{'type':'mouseReleased','x':x1,'y':y1,'button':'left','buttons':0,'clickCount':1})
        count=0
        for _ in range(30):
            count=evaluate("""(async()=>{const {InkStore}=await import('./src/ink.js');const {Library}=await import('./src/library.js');const library=await new Library().open(),doc=(await library.list()).find(d=>d.title===globalThis.__qaPointerDoc);const ink=await InkStore.open();try{return (await ink.getPage(doc.id,doc.pages[0].id)).length;}finally{ink.close();library.db.close();}})()""")
            if count>expected:break
            time.sleep(.25)
        pointer_trace=evaluate('window.__qaPointerTrace');print('Native pointer trace:',json.dumps(pointer_trace),flush=True)
        assert count==expected+1,(count,expected,geometry,pointer_trace)
        return count
    # Native pointer smoke before any model or cleanup: separate disposable
    # notebook, same UI, actual WebView input, persisted independent page.
    initial_title='Native pointer before OCR'
    evaluate("""(async()=>{const wait=async(fn)=>{for(let i=0;i<200;i++){if(await fn())return;await new Promise(r=>setTimeout(r,50));}throw Error('Initial pointer notebook timeout');};await wait(()=>Boolean(document.querySelector('#newNotebook')?.onclick));document.querySelector('#newNotebook').click();await wait(()=>document.querySelector('#dialog[open]'));const d=document.querySelector('#dialog[open]');d.querySelector('input[type=text]').value='Native pointer before OCR';[...d.querySelectorAll('button')].find(b=>b.textContent==='Create').click();await wait(()=>document.querySelector('#docName').textContent==='Native pointer before OCR'&&!document.querySelector('#editor').hidden&&document.querySelector('#pageFrame').dataset.pageReady==='true');document.querySelector('#pen').click();return true;})()""")
    assert perform_pointer(initial_title,0)==1
    print('PASS native actual pointer before OCR',flush=True)
    script=Path(__file__).with_name('native-editor-smoke.js').read_text()+'\n'+Path(__file__).with_name('continuous-native-check.js').read_text()
    # Sample actual Java/native + Chromium renderer PSS on the disposable emulator.
    # Renderer processes are approximate (system WebViews may contribute); no private data.
    def pss_for(target):
        try:
            match=re.search(r'TOTAL PSS:\s*(\d+)',adb('shell','dumpsys','meminfo',str(target)))
            return int(match.group(1)) if match else None
        except Exception:return None
    def memory_sample():
        app=pss_for(APP);renderer=0
        try:
            for line in adb('shell','ps','-A').splitlines()[1:]:
                fields=line.split()
                if len(fields)>2 and 'sandboxed_process' in fields[-1] and ('webview' in fields[-1] or 'chromium' in fields[-1]):
                    renderer+=pss_for(fields[1]) or 0
        except Exception:pass
        return {'appPssKiB':app,'rendererPssKiB':renderer}
    samples=[memory_sample()];stop=threading.Event()
    def poll_memory():
        phase_socket=None
        try:
            phase_socket=websocket.create_connection(forwarded,timeout=5,suppress_origin=True)
            tick=0
            while not stop.wait(5):
                samples.append(memory_sample());tick+=1
                try:
                    phase_socket.send(json.dumps({'id':tick,'method':'Runtime.evaluate','params':{'expression':'({phase:globalThis.__notebooksSmokePhase??"bootstrap",toast:document.querySelector("#toast")?.textContent})','returnByValue':True}}))
                    while True:
                        res=json.loads(phase_socket.recv())
                        if res.get('id')==tick:break
                    print('Native phase:',json.dumps(res.get('result',{}).get('result',{}).get('value')),json.dumps(samples[-1]),flush=True)
                except Exception as e:print('Phase monitor unavailable:',type(e).__name__,flush=True);break
        finally:
            if phase_socket:phase_socket.close()
    monitor=threading.Thread(target=poll_memory,daemon=True);monitor.start()
    try:result=evaluate('(async()=>{'+script+';return await nativeEditorSmoke();})()')
    finally:stop.set();monitor.join(timeout=8);samples.append(memory_sample())
    assert result['platform']=='android' and all(result['continuousResult'].values()) and result['inkRendered'] and result['pages']==4 and result['handwriting']['verified'] and result['handwriting']['localAuto']['verified'],result
    result['memory']={'initial':samples[0],'peakAppPssKiB':max((x['appPssKiB'] or 0 for x in samples),default=0),'peakRendererPssKiB':max((x['rendererPssKiB'] for x in samples),default=0),'after':samples[-1],'samples':len(samples)}
    post=perform_pointer('Native runtime validation',result['inkCountBeforePointer'])
    evaluate("""(async()=>{const open=async title=>{const card=[...document.querySelectorAll('#documents button')].find(b=>b.textContent.includes(title));if(!card)throw Error('Missing notebook '+title);card.click();for(let i=0;i<100;i++){if(document.querySelector('#docName').textContent===title&&document.querySelector('#pageFrame').dataset.pageReady==='true'&&!document.querySelector('dialog[open]')){await new Promise(r=>setTimeout(r,200));return;}await new Promise(r=>setTimeout(r,50));}throw Error('Native notebook reopen timeout: '+title);};await open('Native pointer before OCR');await open('Native runtime validation');document.querySelector('#pen').click();return true;})()""")
    assert perform_pointer('Native runtime validation',post)==post+1
    print('PASS native actual pointer after OCR and after reopen',flush=True)
    print(json.dumps(result),'PASS real Android WebView runtime including actual pointer input, Keystore and native Digital Ink and qualified local English OCR inference/cache')
    minutes=int(os.environ.get('SOM_NATIVE_SOAK_MINUTES','0'))
    assert 0<=minutes<=60
    if minutes:
        script=Path(__file__).with_name('native-soak.js').read_text()
        evaluate('(function(){'+script+';window.__qaWave=nativeSoakWave;window.__qaFinish=nativeSoakFinish;return true;})()')
        deadline=time.monotonic()+minutes*60;start=time.monotonic();wave=0;cloud=pdf=ocr=0
        with open('/tmp/notebooks-android-soak.jsonl','w',buffering=1) as checkpoint:
            while time.monotonic()<deadline:
                r=evaluate(f'window.__qaWave({wave},{{leaveForPointer:true}})')
                bounds=evaluate("""(()=>{const c=document.querySelector('#inkCanvas'),r=c.getBoundingClientRect(),a=document.querySelector('#pageArea').getBoundingClientRect();const l=Math.max(0,r.left,a.left),t=Math.max(0,r.top,a.top),right=Math.min(innerWidth,r.right,a.right),bottom=Math.min(innerHeight,r.bottom,a.bottom),w=right-l,h=bottom-t,x=l+w*.5,y=t+h*.5;return{x,y,w,h,hit:document.elementFromPoint(x,y)?.id,hitEnd:document.elementFromPoint(x+w*.08,y+h*.1)?.id,tool:document.querySelector('#pen').getAttribute('aria-pressed'),dialog:document.querySelector('dialog[open]')?.id||null};})()""")
                assert bounds['w']>40 and bounds['h']>40 and bounds['hit']==bounds['hitEnd']=='inkCanvas' and bounds['tool']=='true' and bounds['dialog'] is None,(wave,bounds)
                x=bounds['x'];y=bounds['y']
                cdp('Input.dispatchMouseEvent',{'type':'mouseMoved','x':x,'y':y,'button':'none','buttons':0})
                cdp('Input.dispatchMouseEvent',{'type':'mousePressed','x':x,'y':y,'button':'left','buttons':1,'clickCount':1})
                for k in range(1,13):cdp('Input.dispatchMouseEvent',{'type':'mouseMoved','x':x+bounds['w']*.08*k/12,'y':y+bounds['h']*.1*k/12,'button':'left','buttons':1})
                cdp('Input.dispatchMouseEvent',{'type':'mouseReleased','x':x+bounds['w']*.08,'y':y+bounds['h']*.1,'button':'left','buttons':0,'clickCount':1})
                query='(async()=>{const {InkStore}=await import("./src/ink.js"),i=await InkStore.open();try{return (await i.getPage('+json.dumps(r['noteId'])+','+json.dumps(r['pageId'])+')).length;}finally{i.close();}})()'
                for _ in range(30):
                    count=evaluate(query)
                    if count>r['before']: break
                    time.sleep(.1)
                assert count==r['before']+1,(wave,count,r['before'])
                evaluate('window.__qaFinish('+json.dumps(r['noteId'])+','+json.dumps(r['title'])+')')
                cloud+=r['cloudChecks'];pdf+=r['pdfChecks'];ocr+=r['ocrChecks'];wave+=1
                record={k:v for k,v in r.items() if k not in ('noteId','pageId','title')}
                record['elapsedSeconds']=round(time.monotonic()-start,2);record['pointer']=True
                if wave%10==0:record['memory']=memory_sample()
                checkpoint.write(json.dumps(record)+'\n')
                print('Native timed wave',json.dumps(record),flush=True)
        elapsed=time.monotonic()-start
        assert elapsed>=minutes*60 and wave>=minutes and cloud>0 and pdf>0 and ocr>0,(elapsed,wave,cloud,pdf,ocr)
        print('PASS Android actual timed native editor:',json.dumps({'elapsedSeconds':elapsed,'waves':wave,'cloudChecks':cloud,'pdfChecks':pdf,'ocrChecks':ocr}),flush=True)
finally:
    if connection:connection.close()
    adb('forward','--remove','tcp:9222')

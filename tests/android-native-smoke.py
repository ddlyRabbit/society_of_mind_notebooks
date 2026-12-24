"""Native Debug Android WebView smoke using its actual page-level CDP socket."""
import json,subprocess,time,urllib.request,urllib.parse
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
    connection=websocket.create_connection(forwarded,timeout=180,suppress_origin=True)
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
    script=Path(__file__).with_name('native-editor-smoke.js').read_text()
    result=evaluate('(async()=>{'+script+';return await nativeEditorSmoke();})()')
    assert result['platform']=='android' and result['inkRendered'] and result['pages']==4 and result['handwriting']['verified'],result
    # Actual pointer input through the running native WebView page target.
    rect=evaluate("""(()=>{const r=document.querySelector('#inkCanvas').getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}})()""")
    x0=rect['x']+rect['w']*.65;y0=rect['y']+rect['h']*.2
    x1=rect['x']+rect['w']*.75;y1=rect['y']+rect['h']*.4
    cdp('Input.dispatchMouseEvent',{'type':'mouseMoved','x':x0,'y':y0,'button':'none','buttons':0})
    cdp('Input.dispatchMouseEvent',{'type':'mousePressed','x':x0,'y':y0,'button':'left','buttons':1,'clickCount':1})
    for i in range(1,13):cdp('Input.dispatchMouseEvent',{'type':'mouseMoved','x':x0+(x1-x0)*i/12,'y':y0+(y1-y0)*i/12,'button':'left','buttons':1})
    cdp('Input.dispatchMouseEvent',{'type':'mouseReleased','x':x1,'y':y1,'button':'left','buttons':0,'clickCount':1})
    count=0
    for _ in range(30):
        count=evaluate("""(async()=>{const {InkStore}=await import('./src/ink.js');const {Library}=await import('./src/library.js');const library=await new Library().open(),doc=(await library.list()).find(d=>d.title==='Native runtime validation');const ink=await InkStore.open();return (await ink.getPage(doc.id,doc.pages[0].id)).length})()""")
        if count>=2:break
        time.sleep(.25)
    assert count>=2,count
    print(json.dumps(result),'PASS real Android WebView runtime including actual pointer input, Keystore and native Digital Ink model inference')
finally:
    if connection:connection.close()
    adb('forward','--remove','tcp:9222')

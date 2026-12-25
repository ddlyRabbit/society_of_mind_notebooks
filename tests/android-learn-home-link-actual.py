"""Disposable API36 test of genuine public Learn APK, no credentials, no login."""
import json, subprocess, time, urllib.request, urllib.parse
import websocket

APP='co.societyofmind.notebooks'
LEARN='co.societyofmind.learn.preview/co.societyofmind.learn.MainActivity'
def adb(*args): return subprocess.check_output(['adb',*args],text=True,timeout=15).strip()
def until(fn,seconds=40):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        try:
            value=fn()
            if value: return value
        except (OSError,ValueError,subprocess.CalledProcessError): pass
        time.sleep(.5)
    raise AssertionError('Timed out waiting for actual native navigation')
def target():
    pid=adb('shell','pidof',APP)
    if not pid: return None
    adb('forward','tcp:9223','localabstract:webview_devtools_remote_'+pid.split()[0])
    records=json.load(urllib.request.urlopen('http://127.0.0.1:9223/json/list',timeout=2))
    return next((r for r in records if r.get('type')=='page' and r.get('url','').startswith('https://localhost')),None)
def resumed(component):
    return any(component in line for line in adb('shell','dumpsys','activity','activities').splitlines() if 'mResumedActivity' in line or 'topResumedActivity' in line)

adb('shell','am','start','-W','-n',APP+'/.MainActivity')
record=until(target,60)
url=urllib.parse.urlsplit(record['webSocketDebuggerUrl'])
ws=websocket.create_connection(urllib.parse.urlunsplit((url.scheme,'127.0.0.1:9223',url.path,url.query,'')),timeout=20,suppress_origin=True)
sequence=0
def cdp(method,params=None):
    global sequence
    sequence+=1
    ws.send(json.dumps({'id':sequence,'method':method,'params':params or {}}))
    while True:
        r=json.loads(ws.recv())
        if r.get('id')==sequence:
            if 'error' in r: raise AssertionError(r['error'])
            return r['result']
def evaluate(expr):
    r=cdp('Runtime.evaluate',{'expression':expr,'awaitPromise':True,'returnByValue':True})
    if r.get('exceptionDetails'): raise AssertionError(r['exceptionDetails'])
    return r['result'].get('value')

try:
    # Set the fixture's onboarding completion only. No auth or account bypass.
    evaluate("localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}))")
    cdp('Page.reload')
    def bounds():
        return evaluate("""(()=>{const a=document.querySelector('#notebooksHomeNav a'),n=document.querySelector('#notebooksHomeNav');if(!a||!n||n.hidden||!document.querySelector('#editor')?.hidden||document.querySelector('dialog[open]'))return null;const r=a.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;if(r.width<1||r.height<1||!a.contains(document.elementFromPoint(x,y)))return null;return {x,y};})()""")
    point=until(bounds,45)
    cdp('Input.dispatchMouseEvent',{'type':'mousePressed','button':'left','buttons':1,'clickCount':1,**point})
    cdp('Input.dispatchMouseEvent',{'type':'mouseReleased','button':'left','buttons':0,'clickCount':1,**point})
    until(lambda: resumed(LEARN),40)
    print('PASS actual installed Learn launcher from Notebooks home (exact activity foreground)',flush=True)
    adb('shell','am','start','-W','-n',APP+'/.MainActivity')
    until(lambda: resumed(APP+'/'),30)
    print('PASS returning to Notebooks after native Learn launch',flush=True)
finally:
    ws.close()
    adb('forward','--remove','tcp:9223')

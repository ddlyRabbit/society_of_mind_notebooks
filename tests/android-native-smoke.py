"""Connect to the installed Debug WebView via ADB; Android emulator required."""
import json,os,subprocess,time,urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright
APP='co.societyofmind.notebooks'
def adb(*args):return subprocess.check_output(['adb',*args],text=True).strip()
adb('shell','am','start','-W','-n',APP+'/.MainActivity')
for _ in range(90):
    try:pid=adb('shell','pidof',APP)
    except subprocess.CalledProcessError:pid=''
    sockets=adb('shell','cat','/proc/net/unix')
    if pid and 'webview_devtools_remote_'+pid in sockets:break
    time.sleep(1)
else:raise RuntimeError('No debuggable native WebView socket')
adb('forward','tcp:9222','localabstract:webview_devtools_remote_'+pid)
try:
    for _ in range(60):
        try:
            targets=json.load(urllib.request.urlopen('http://127.0.0.1:9222/json/list',timeout=2))
            if any(t.get('type')=='page' and t.get('url','').startswith('https://localhost') for t in targets):break
        except Exception:pass
        time.sleep(1)
    else:raise RuntimeError('Native editor page did not load')
    with sync_playwright() as p:
        browser=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
        page=next(pg for c in browser.contexts for pg in c.pages if pg.url.startswith('https://localhost'))
        script=Path(__file__).with_name('native-editor-smoke.js').read_text()
        result=page.evaluate('async()=>{'+script+';return await nativeEditorSmoke();}')
        assert result['platform']=='android' and result['inkRendered'] and result['pages']==4,result
        # Real pointer input in native WebView via Chrome DevTools protocol.
        rect=page.locator('#inkCanvas').bounding_box()
        page.mouse.move(rect['x']+rect['width']*.65,rect['y']+rect['height']*.2)
        page.mouse.down();page.mouse.move(rect['x']+rect['width']*.75,rect['y']+rect['height']*.4,steps=12);page.mouse.up()
        page.wait_for_timeout(500)
        count=page.evaluate("""async()=>{const {InkStore}=await import('./src/ink.js');const {Library}=await import('./src/library.js');const library=await new Library().open(),doc=(await library.list()).find(d=>d.title==='Native runtime validation');const ink=await InkStore.open();return (await ink.getPage(doc.id,doc.pages[0].id)).length}""")
        assert count>=2,count
        print(json.dumps(result), 'PASS real Android WebView runtime including actual pointer input')
finally:
    adb('forward','--remove','tcp:9222')

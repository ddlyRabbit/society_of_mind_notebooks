"""What the library offers for syncing: only accounts this build can sign in to."""
import functools, http.server, os, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent/'web'
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root)));threading.Thread(target=server.serve_forever,daemon=True).start()
DESKTOP="globalThis.somDesktop={native:true,cloudConfigured:%s,cloudProviders:['google']};globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'electron',Plugins:{WorkspaceNative:{googleStatus:async()=>({signedIn:false}),secureGet:async()=>({value:null})}}};"
PHONE="globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'%s',Plugins:{WorkspaceNative:{secureGet:async()=>({value:null})}}};"
CASES=[('Ubuntu without a Google file',DESKTOP%'false','',[]),('Ubuntu with a Google file kept',DESKTOP%'true','',['Google Drive']),
    ('Android before it is registered with Google',PHONE%'android',"googlePhones: Object.freeze([])",[]),('Android once it is',PHONE%'android',"googlePhones: Object.freeze(['android'])",['Google Drive']),('iPhone without a Google client',PHONE%'ios','',[]),('iPhone with one',(PHONE%'ios').replace('WorkspaceNative:{',"WorkspaceNative:{googleReady:async()=>({ready:true}),"),'',['Google Drive'])]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None,args=['--no-sandbox'])
    for name,setup,config,want in CASES:
        page=browser.new_context(viewport={'width':1280,'height':900}).new_page();page.add_init_script(setup)
        if config:
            text=(root/'src/config.js').read_text();assert "googlePhones: Object.freeze(['android', 'ios'])" in text
            body=text.replace("googlePhones: Object.freeze(['android', 'ios'])",config);page.route('**/src/config.js',lambda route:route.fulfill(content_type='text/javascript',body=body))
        page.goto('http://127.0.0.1:%d/'%server.server_address[1]);page.wait_for_function("document.querySelector('#storagePanel')?.children.length>0")
        got=page.locator('#storagePanel button').all_text_contents();text=page.locator('#storagePanel').inner_text()
        assert got==want,(name,got);assert 'client file' not in text and 'Google Cloud' not in text,(name,text);assert bool(want)==('Sync your notebooks' in text),(name,text)
        page.context.close();print('PASS',name)

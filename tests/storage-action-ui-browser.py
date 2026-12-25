"""Actual app UI; storage operations are delayed in-memory dummy promises.
No credential/provider code executes, no real account or external network."""
import functools,http.server,os,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*_):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
fixture='''
let rows=[];window.actionCalls=[];window.syncStarts=0;window.holdSync=false;window.releaseSync=null;window.releaseAction=null;window.rejectAction=null;
async function delayed(label){window.actionCalls.push(label);return new Promise((resolve,reject)=>{window.releaseAction=()=>{window.releaseAction=null;window.rejectAction=null;resolve();};window.rejectAction=(message)=>{window.releaseAction=null;window.rejectAction=null;reject(Error(message));};});}
export async function listConnections(){return structuredClone(rows);}
export async function connect(provider,mode){await delayed('connect:'+provider);rows.push({provider,mode,accountId:'dummy-'+provider});}
export async function disconnect(provider){await delayed('disconnect:'+provider);rows=rows.filter(c=>c.provider!==provider);}
export async function listPrivate(){window.syncStarts++;if(window.holdSync){window.holdSync=false;await new Promise(resolve=>{window.releaseSync=()=>{window.releaseSync=null;resolve();};});}return [];}
'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox'])
    for mobile in [False,True]:
        page=browser.new_page(viewport={'width':393,'height':852} if mobile else {'width':1280,'height':920},is_mobile=mobile,has_touch=mobile)
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        # This dummy exercises the installed-native storage action UI. The new
        # standalone web provider is deliberately disabled unless configured.
        page.add_init_script("window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>('android'),Plugins:{WorkspaceNative:{addListener:async()=>({remove:async()=>{}}),takeIncomingShare:async()=>({})}}};")
        page.route('**/*',lambda r: r.fulfill(content_type='text/javascript',body=fixture) if r.request.url==base+'src/cloud.js' else r.continue_() if r.request.url.startswith(base) else r.abort())
        page.goto(base);page.wait_for_function("Boolean(document.querySelector('#cloudOpen')?.onclick)")
        def click(locator): locator.tap() if mobile else locator.click()
        def text(name):return page.get_by_role('button',name=name,exact=True)
        def open_storage():click(page.locator('#cloudOpen'));page.get_by_role('heading',name='Storage connections',exact=True).wait_for()
        def close_dialog():click(text('Close dialog'))
        def held(label):page.wait_for_function('Boolean(window.releaseAction)');assert page.evaluate('actionCalls.at(-1)')==label;assert page.locator('#cloudOpen').get_attribute('aria-busy')=='true'
        def finished():page.wait_for_function("document.querySelector('#cloudOpen').getAttribute('aria-busy')==='false'")
        open_storage();click(text('Connect with limited access').first);held('connect:google')
        assert text('Connect with limited access').last.is_disabled();assert text('Allow whole-drive access…').last.is_disabled();page.locator('#dialogBody').get_by_text('Connecting Google Drive in progress. Closing this dialog does not cancel it.',exact=True).wait_for()
        close_dialog();open_storage();assert text('Refresh connections').is_disabled();assert text('Connect with limited access').count()==0
        close_dialog();click(page.locator('#privacyOpen'));page.get_by_role('heading',name='Privacy & storage',exact=True).wait_for()
        page.evaluate('releaseAction()');finished();assert page.get_by_role('heading',name='Privacy & storage',exact=True).is_visible();assert page.evaluate('actionCalls')==['connect:google']
        close_dialog();open_storage();text('Disconnect').wait_for();click(text('Disconnect'));held('disconnect:google');assert text('Connect with limited access').is_disabled()
        close_dialog();assert page.locator('#networkState').inner_text()=='Sync paused';count=page.evaluate('syncStarts');
        if page.locator('#networkState').is_visible():click(page.locator('#networkState'));
        page.wait_for_timeout(250);assert page.evaluate('syncStarts')==count;open_storage();assert text('Refresh connections').is_disabled();assert text('Disconnect').count()==0
        page.evaluate('releaseAction()');finished();assert text('Refresh connections').is_enabled();click(text('Refresh connections'));text('Connect with limited access').first.wait_for();assert text('Disconnect').count()==0
        # Native/provider cancellation is a dummy rejected promise only; the lock
        # unlocks in finally, and the original dialog refreshes safely.
        click(text('Connect with limited access').first);held('connect:google');page.evaluate("rejectAction('User cancelled the dummy action')");finished();text('Connect with limited access').first.wait_for();page.wait_for_function("!document.querySelector('#dialogBody [data-storage-action]')?.disabled")
        # Explicit whole-drive confirmation still works after a cancelled action.
        click(text('Allow whole-drive access…').last);click(text('Continue'));held('connect:microsoft');page.evaluate('releaseAction()');finished();text('Disconnect').wait_for();assert page.evaluate('actionCalls')==['connect:google','disconnect:google','connect:google','connect:microsoft']
        # Explicitly hold a dummy app-owned sync promise. Disconnect must not
        # start until it settles. A user may keep the existing connection.
        page.evaluate('holdSync=true');click(text('Sync now'));page.wait_for_function('Boolean(window.releaseSync)');click(text('Disconnect'));page.locator('#dialogBody').get_by_text('finishing active app sync before disconnect',exact=False).wait_for();assert page.evaluate('actionCalls.at(-1)')=='connect:microsoft';assert text('Connect with limited access').is_disabled()
        close_dialog();open_storage();text('Keep connection').wait_for();click(text('Keep connection'));finished();text('Refresh connections').wait_for();click(text('Refresh connections'));text('Disconnect').wait_for();assert page.evaluate('actionCalls.at(-1)')=='connect:microsoft';assert page.evaluate('Boolean(window.releaseSync)');page.evaluate('releaseSync()');page.wait_for_timeout(300)
        # Retrying disconnect with a second held sync waits for true promise settlement.
        page.evaluate('holdSync=true');click(text('Sync now'));page.wait_for_function('Boolean(window.releaseSync)');click(text('Disconnect'));text('Keep connection').wait_for();close_dialog();click(page.locator('#privacyOpen'));page.get_by_role('heading',name='Privacy & storage',exact=True).wait_for();page.evaluate('releaseSync()');held('disconnect:microsoft');assert page.get_by_role('heading',name='Privacy & storage',exact=True).is_visible();assert page.locator('[data-storage-pending-status]').count()==0
        # A failed disconnect keeps UI queue paused until the user explicitly retries.
        close_dialog();page.evaluate("rejectAction('Dummy disconnect cancelled')");finished();assert page.locator('#networkState').inner_text()=='Sync paused';count=page.evaluate('syncStarts');page.wait_for_timeout(2000);assert page.evaluate('syncStarts')==count;open_storage();click(text('Resume sync'));page.wait_for_function('(n)=>syncStarts>n',arg=count)
        assert not errors,errors;page.close();print('PASS storage action lifecycle '+('touch mobile' if mobile else 'desktop'),flush=True)
    browser.close()

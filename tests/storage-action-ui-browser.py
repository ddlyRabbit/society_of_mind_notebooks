"""Actual app UI; storage operations are delayed in-memory dummy promises.
No credential/provider code executes, no real account or external network."""
import functools,http.server,os,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_flow import returning,open_account
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*_):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
fixture='''
let rows=[];window.actionCalls=[];window.dropSync=null;window.deaf=false;window.syncStarts=0;window.holdSync=false;window.releaseSync=null;window.releaseAction=null;window.rejectAction=null;
async function delayed(label){window.actionCalls.push(label);return new Promise((resolve,reject)=>{window.releaseAction=()=>{window.releaseAction=null;window.rejectAction=null;resolve();};window.rejectAction=(message)=>{window.releaseAction=null;window.rejectAction=null;reject(Error(message));};});}
export async function listConnections(){return structuredClone(rows);}
export async function connect(provider,mode){await delayed('connect:'+provider);rows.push({provider,mode,accountId:'dummy-'+provider});}
export async function disconnect(provider){await delayed('disconnect:'+provider);rows=rows.filter(c=>c.provider!==provider);}
// The yes to the terms is looked up in the same place; only the rest is a sync.
export async function listPrivate(provider,prefix=''){if(String(prefix).startsWith('accepted/'))return [];window.syncStarts++;if(window.holdSync){window.holdSync=false;await new Promise((resolve,reject)=>{window.releaseSync=()=>{window.releaseSync=null;resolve();};window.dropSync=()=>{window.releaseSync=null;reject(new DOMException('Stopped by logging out','AbortError'));};});}return [];}
// What logging out calls first. deaf: a transfer that does not hear it.
export function stopTransfers(provider){window.actionCalls.push('stop:'+provider);if(!window.deaf)window.dropSync?.();window.dropSync=null;}
export const driveName=(title,ending)=>title+ending,lookAfresh=()=>{},accountPhotoLink=async()=>'',anyNews=async()=>true,mayHoldNotebooks=async()=>false,arrangePrivate=async()=>{},removePrivate=async()=>{},uploadPrivate=async()=>({}),readPrivate=async()=>{throw Error('Nothing is stored here');};
'''
AGREED="async()=>{const {TEXTS}=await import('/src/agreement.js');localStorage.setItem('som-agreed',JSON.stringify({'dummy-google':Object.fromEntries(Object.entries(TEXTS).map(([k,v])=>[k,v.version]))}));}"
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox'])
    for mobile in [False,True]:
        page=returning(browser.new_context(viewport={'width':393,'height':852} if mobile else {'width':1280,'height':920},is_mobile=mobile,has_touch=mobile)).new_page();page.set_default_timeout(15000)
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        # This dummy exercises the installed-native storage action UI. The new
        # standalone web provider is deliberately disabled unless configured.
        page.add_init_script("window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>('android'),Plugins:{WorkspaceNative:{addListener:async()=>({remove:async()=>{}}),takeIncomingShare:async()=>({}),updateInfo:async()=>({status:'unconfigured'}),getSecret:async()=>({value:null}),setSecret:async()=>{},deleteSecret:async()=>{}}}};")
        page.route('**/*',lambda r: r.fulfill(content_type='text/javascript',body=fixture) if r.request.url==base+'src/cloud.js' else r.continue_() if r.request.url.startswith(base) else r.abort())
        page.goto(base);page.wait_for_function("Boolean(document.querySelector('#cloudOpen')?.onclick)");page.evaluate(AGREED)
        def click(locator): locator.tap() if mobile else locator.click()
        panel=page.locator('#storagePanel')
        def choice(name):return panel.get_by_role('button',name=name,exact=True)
        def leave():click(page.locator('#accountClose,#library.in-accounts #accountsMenu'))
        def another():click(page.locator('#accountOpen'));return page.get_by_role('heading',name='Society of Mind account',exact=True)
        calls=lambda:page.evaluate("actionCalls.filter(x=>!x.startsWith('stop:'))")
        def held(label):page.wait_for_function('Boolean(window.releaseAction)');assert calls()[-1]==label;assert page.locator('#cloudOpen').get_attribute('aria-busy')=='true'
        def finished():page.wait_for_function("document.querySelector('#cloudOpen').getAttribute('aria-busy')==='false'")
        open_account(page);click(choice('Google Drive'));held('connect:google')
        # What is happening stands where the choices were, so nothing can be pressed twice, also after leaving and coming back.
        panel.get_by_text('Connecting Google Drive…',exact=True).wait_for();assert panel.get_by_role('button').count()==0
        leave();open_account(page);panel.get_by_text('Connecting Google Drive…',exact=True).wait_for();assert panel.get_by_role('button').count()==0
        # Its end does not touch another dialog that was opened meanwhile.
        other=another();other.wait_for();page.evaluate('releaseAction()');finished();assert other.is_visible() and calls()==['connect:google'];click(page.locator('#dialogClose'))
        panel.get_by_text('Saved in Google Drive',exact=True).wait_for();assert choice('Google Drive').count()==0
        # Logging out pauses sync, and the sync button does not start one.
        network=page.locator('#networkState');page.wait_for_function("document.querySelector('#networkState').textContent!=='Syncing…'")
        click(choice('Logout'));held('disconnect:google');panel.get_by_text('Logging out of Google Drive…').wait_for();assert panel.get_by_role('button').count()==0
        assert network.inner_text()=='Sync paused';count=page.evaluate('syncStarts');click(network)
        page.wait_for_timeout(250);assert page.evaluate('syncStarts')==count and network.inner_text()=='Sync paused'
        page.evaluate('releaseAction()');finished();choice('Google Drive').wait_for();assert choice('Logout').count()==0
        # Native/provider cancellation is a dummy rejected promise only; the lock
        # unlocks in finally, and the choice is there again.
        click(choice('Google Drive'));held('connect:google');page.evaluate("rejectAction('User cancelled the dummy action')");finished();page.locator('#toast',has_text='User cancelled the dummy action').wait_for();choice('Google Drive').wait_for();assert choice('Google Drive').is_enabled() and choice('Logout').count()==0
        click(choice('Google Drive'));held('connect:google');page.evaluate('releaseAction()');finished();choice('Logout').wait_for();assert calls()==['connect:google','disconnect:google','connect:google','connect:google']
        page.wait_for_function("document.querySelector('#networkState').textContent!=='Syncing…'")
        # Logging out while a sync is under way stops that sync. Nobody is asked to wait, or told of a button.
        page.evaluate('holdSync=true');click(network);page.wait_for_function('Boolean(window.releaseSync)');click(choice('Logout'));held('disconnect:google')
        assert page.evaluate('releaseSync')is None and page.evaluate("actionCalls.slice(-2)")==['stop:google','disconnect:google'],'the sync under way was stopped first'
        panel.get_by_text('Logging out of Google Drive…',exact=True).wait_for();assert panel.get_by_role('button').count()==0 and network.inner_text()=='Sync paused'
        other=another();other.wait_for();assert page.locator('#dialog [data-storage-pending-status]').count()==0;click(page.locator('#dialogClose'))
        # A failed logout keeps sync paused, and the account connected, until the user explicitly retries.
        page.evaluate("rejectAction('Dummy disconnect cancelled')");finished();choice('Logout').wait_for();assert network.inner_text()=='Sync paused';count=page.evaluate('syncStarts');page.wait_for_timeout(2000);assert page.evaluate('syncStarts')==count;click(network);page.wait_for_function('(n)=>syncStarts>n',arg=count)
        # Logging out does not hang on a transfer that never ends, and nothing starts once it is done.
        page.wait_for_function("document.querySelector('#networkState').textContent!=='Syncing…'")
        page.evaluate('deaf=true;holdSync=true');click(network);page.wait_for_function('Boolean(window.releaseSync)');click(choice('Logout'));held('disconnect:google');page.evaluate('releaseAction()');finished();choice('Google Drive').wait_for();assert choice('Logout').count()==0
        page.evaluate('releaseSync()');count=page.evaluate('syncStarts');page.wait_for_timeout(1500);assert page.evaluate('syncStarts')==count,'signed out, nothing is asked of the account'
        assert not errors,errors;page.context.close();print('PASS storage action lifecycle '+('touch mobile' if mobile else 'desktop'),flush=True)
    browser.close()

import os,threading,http.server,functools
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 ctx=browser.new_context(viewport={'width':1200,'height':900})
 ctx.add_init_script("""window.authCalls=[];window.authMode='good';window.notebooksDevice={authenticateNotebook:async req=>{authCalls.push(req);return authMode==='cancel'?{verified:false,cancelled:true}:{...req,verified:true,expiresAt:Date.now()+30000};}};""")
 page=ctx.new_page();errs=[];page.on('pageerror',lambda e:errs.append(str(e)));page.goto(base)
 page.get_by_role('button',name='New notebook').click();page.get_by_label('Name').fill('Sensitive lecture title');page.get_by_role('button',name='Create',exact=True).click();page.wait_for_function("document.querySelector('#pageFrame').dataset.pageReady==='true'")
 page.locator('#docActions').click();page.get_by_role('button',name='Lock notebook with device authentication…').click();page.get_by_role('button',name='Authenticate and lock').click()
 page.get_by_text('Notebook lock enabled.',exact=True).wait_for()
 page.locator('#editor').wait_for(state='hidden');page.locator('#documents').get_by_text('Locked notebook',exact=True).wait_for()
 assert page.locator('#documents').get_by_text('Sensitive lecture title').count()==0
 page.locator('#search').fill('Sensitive');assert page.locator('#documents').get_by_text('No matching documents.').is_visible();page.locator('#search').fill('')
 page.locator('#documents').get_by_role('button',name='Locked notebook',exact=False).click();page.evaluate("window.authMode='cancel'");page.get_by_role('button',name='Unlock',exact=True).click();page.get_by_text('Device authentication cancelled or expired.',exact=True).wait_for();assert page.locator('#editor').is_hidden()
 page.evaluate("window.authMode='good'");page.get_by_role('button',name='Unlock',exact=True).click();page.locator('#editor').wait_for(state='visible');page.locator('#docName').get_by_text('Sensitive lecture title',exact=True).wait_for()
 page.evaluate("Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'))")
 page.locator('#editor').wait_for(state='hidden');page.locator('#documents').get_by_text('Locked notebook',exact=True).wait_for()
 page.evaluate("Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'))")
 page.reload();page.locator('#documents').get_by_text('Locked notebook',exact=True).wait_for();assert page.locator('#editor').is_hidden();assert page.evaluate('authCalls.length')==0
 page.locator('#documents').get_by_role('button',name='Locked notebook',exact=False).click();page.get_by_role('button',name='Unlock',exact=True).click();page.locator('#editor').wait_for(state='visible')
 page.locator('#docActions').click();page.get_by_role('button',name='Disable notebook lock…').click();page.get_by_role('button',name='Authenticate and disable').click();page.locator('#documents').get_by_text('Sensitive lecture title',exact=True).wait_for()
 page.wait_for_function("async()=>{const {Library}=await import('./src/library.js');return !(await new Library().list())[0].locked}");page.reload();page.locator('#documents').get_by_text('Sensitive lecture title',exact=True).wait_for();
 if page.locator('#editor').is_hidden(): page.locator('#documents').get_by_role('button',name='Sensitive lecture title',exact=False).click()
 page.locator('#docName').get_by_text('Sensitive lecture title',exact=True).wait_for()
 assert not errs,errs
 print('PASS Chromium simulated native proof UI: enable, cancel, unlock, background relock, reload no prompt, disable')
 browser.close()

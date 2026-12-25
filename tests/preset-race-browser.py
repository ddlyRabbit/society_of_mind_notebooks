"""Real browser UI, held source-asset fetch, peer lock/background; synthetic data."""
import os,sys,threading,http.server,functools,io,time
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root/'web')));threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox'])
 ctx=browser.new_context(viewport={'width':1280,'height':900});ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
 ctx.add_init_script("""window.notebooksDevice={authenticateNotebook:async req=>({...req,verified:true,expiresAt:Date.now()+30000})};try{localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}));}catch{}""")
 page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newNotebook').onclick)")
 page.locator('#newNotebook').click();page.get_by_label('Name',exact=True).fill('Private source');page.get_by_role('button',name='Create',exact=True).click();page.locator('#pageFrame[data-page-ready=true]').wait_for()
 img=Image.new('RGB',(200,300),'#ff9999');out=io.BytesIO();img.save(out,format='PNG')
 page.locator('#paperStyle').click();page.get_by_role('button',name='Use PDF or image as paper…').click();page.get_by_label('Template PDF or image').set_input_files({'name':'private.png','mimeType':'image/png','buffer':out.getvalue()});page.get_by_label('Save as reusable template (optional)').fill('SecretQX template');page.get_by_role('button',name='Apply template',exact=True).click();page.locator('#pageFrame[data-page-ready=true]').wait_for()
 listing="""async()=>{const {Library}=await import('/src/library.js');const l=await new Library().open();try{return await l.list({includeTrashed:true})}finally{l.db.close()}}"""
 page.wait_for_function("async()=>{const {Library}=await import('/src/library.js');const l=await new Library().open();try{return (await l.list())[0]?.pages[0]?.paper?.name==='SecretQX template'}finally{l.db.close()}}");page.locator('#dialog').wait_for(state='hidden');page.locator('#pageFrame[data-page-ready=true]').wait_for();doc=page.evaluate(listing)[0];id=doc['id']
 # Source is not locked yet; a peer can require lock during a held asset read.
 page.evaluate("""async id=>{const {SyncEngine}=await import('/src/sync.js');const original=SyncEngine.prototype.ensureAsset;window.held=false;window.releaseHeld=null;SyncEngine.prototype.ensureAsset=async function(doc,o,...rest){if(doc===id){window.held=true;await new Promise(r=>window.releaseHeld=r);}return original.call(this,doc,o,...rest);};}""",id)
 page.locator('#newNotebook').click();page.get_by_label('Name',exact=True).fill('Must not be created');page.locator('.paper-custom summary').click();page.get_by_label('Saved template').select_option('SecretQX template');page.get_by_role('button',name='Create',exact=True).click();page.wait_for_function("window.held===true")
 page.evaluate("""async id=>{const {Library}=await import('/src/library.js');const l=await new Library().open();await l.mergeEvents([{id:crypto.randomUUID(),docId:id,kind:'patch',payload:{lock:{action:'lock'}},clock:Date.now()+100}]);l.db.close();window.releaseHeld();window.dispatchEvent(new Event('online'));}""",id)
 page.wait_for_timeout(700);assert len(page.evaluate(listing))==1
 page.locator('#editor').wait_for(state='hidden');assert page.locator('#dialog').is_hidden()
 # Previously unlocked named source not offered silently after remote lock.
 if page.locator('#dialog').evaluate('(d)=>d.open'):page.locator('#dialogClose').click()
 page.locator('#newNotebook').click();page.locator('.paper-custom summary').click();assert not page.get_by_label('Saved template').locator('option').get_by_text('SecretQX template',exact=True).count()
 assert not errors,errors
 print('PASS actual held paper source asset + peer lock: no destination notebook, no stale template disclosure or copy')
 browser.close()

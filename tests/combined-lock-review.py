"""Independent synthetic integration adversary fixture for exact copied candidate.
No real account, receipt, native biometric, camera, or cloud requests.
usage: python combined-lock-review.py /path/to/read-only-candidate
"""
import os, sys, threading, http.server, functools, re, io, time
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve()
assert (root/'web/src/notebook-lock.js').is_file()
fixture_source=(root/'tests/membership-browser.py').read_text()
fixture=re.search(r'fixture="""(.*?)"""',fixture_source,re.S).group(1)
fixture+="""
window.authCalls=[]; window.authMode='good'; window.scanCalls=0;
window.nextQuick=null;
window.notebooksDevice={
 authenticateNotebook:async req=>{authCalls.push(req);return authMode==='cancel'?{verified:false,cancelled:true}:authMode==='wrong'?{...req,owner:'wrong',verified:true,expiresAt:Date.now()+30000}:{...req,verified:true,expiresAt:Date.now()+30000}},
 takeQuickNote:async()=>{const id=window.nextQuick;window.nextQuick=null;return id?{requestId:id}:{}},
 scanDocument:async()=>{window.scanCalls++;return {cancelled:true}}
};
try{localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}));}catch{}
"""
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
def ready(page):page.locator('#pageFrame[data-page-ready=true]').wait_for(timeout=15000)
def data(page):
 return page.evaluate("""async()=>{const {Library}=await import('/src/library.js');const l=await new Library().open();try{return (await l.list({includeDeleted:true})).map(d=>({id:d.id,title:d.title,locked:!!d.locked,trashed:!!d.trashed,deleted:!!d.deleted,pages:d.pages.length,objects:d.objects.map(o=>o.text||o.kind),lockTokens:d.lockTokens||[]}))}finally{l.db.close()}}""")
def wait_for(page,condition,timeout=15):
 start=time.time()
 while time.time()-start<timeout:
  if condition():return
  page.wait_for_timeout(100)
 raise AssertionError('Condition did not become true')
def close_dialog(page):
 if page.locator('#dialog').evaluate('(d)=>d.open'):page.locator('#dialogClose').click()
def toggle_library(page):
 if not page.locator('#search').is_visible():page.locator('#libraryToggle').click()
def click_doc(page,name):
 toggle_library(page);page.locator('#documents').get_by_role('button',name=name,exact=False).click()
def bg(page):
 page.evaluate("Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'))")
def fg(page):
 page.evaluate("Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'))")
def set_active(page):page.evaluate("localStorage.setItem('synthetic-membership','active')")
def wait_data(page,id,locked):
 wait_for(page,lambda:any(d['id']==id and d['locked']==locked for d in data(page)))
def search_no_secret(page):
 toggle_library(page)
 page.locator('#search').fill('SensitiveQX')
 assert page.locator('#documents').get_by_text('SensitiveQX',exact=False).count()==0
 page.locator('#search').fill('')
 # Dedicated local content search tests: locked title/text cannot enter results.
 page.locator('#searchContent').click();page.get_by_label('Search term').fill('SensitiveQX')
 page.wait_for_timeout(750)
 assert page.locator('#dialogBody').get_by_text('SensitiveQX',exact=False).count()==0
 close_dialog(page)
def check_locked(page):
 page.locator('#editor').wait_for(state='hidden')
 assert page.locator('#docName').inner_text().strip() not in ('SensitiveQX notebook','SensitiveQX typed note')
 assert page.locator('#exportPDF').is_hidden()
 page.evaluate("""()=>{for(const c of document.querySelectorAll('#baseInkCanvas,#objectCanvas,#inkCanvas')){if(c.width&&c.height&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0))throw Error('Retained locked canvas pixels');}}""")
 search_no_secret(page)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox'])
 ctx=browser.new_context(viewport={'width':1350,'height':900},accept_downloads=True)
 ctx.add_init_script(fixture);outbound=[];ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else (outbound.append(r.request.url),r.abort()))
 page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newNotebook').onclick)");set_active(page);page.reload();page.wait_for_function("Boolean(document.querySelector('#newNotebook').onclick)")
 # Create explicitly with active synthetic membership; this fixture does not buy anything.
 page.locator('#newNotebook').click();page.get_by_label('Name').fill('SensitiveQX notebook');page.get_by_role('button',name='Create',exact=True).click();ready(page)
 doc=data(page)[0];id=doc['id'];page.locator('#insertText').click();page.get_by_label('Note text').fill('SensitiveQX typed note');page.get_by_role('button',name='Insert',exact=True).click()
 wait_for(page,lambda:'SensitiveQX typed note' in data(page)[0]['objects'])
 page.locator('#addPage').click();page.get_by_role('button',name='Add',exact=True).click();ready(page)
 page.locator('#docActions').click();page.get_by_role('button',name='Lock notebook with device authentication…').click()
 assert 'web' in page.locator('#dialogBody').inner_text().lower() and 'not encrypt' in page.locator('#dialogBody').inner_text().lower()
 page.get_by_role('button',name='Authenticate and lock').click();wait_data(page,id,True);check_locked(page)
 # Wrong-owner proof must not unlock; cancellation must leave data unchanged.
 for mode in ('wrong','cancel'):
  click_doc(page,'Locked notebook');page.evaluate('(m)=>window.authMode=m',mode);page.get_by_role('button',name='Unlock',exact=True).click();page.get_by_text('Device authentication cancelled or expired.',exact=True).wait_for();assert page.locator('#editor').is_hidden();close_dialog(page)
 click_doc(page,'Locked notebook');page.evaluate("window.authMode='good'");page.get_by_role('button',name='Unlock',exact=True).click();ready(page)
 # Navigate actual page preview, then relock during active preview.
 page.locator('#pages').click();page.get_by_text('Page 1',exact=False).first.wait_for();bg(page);check_locked(page);fg(page)
 # Expiry must still permit authenticated reads (not editing), archive/PDF export.
 page.evaluate("localStorage.setItem('synthetic-membership','expired')");page.reload();page.locator('#documents').get_by_text('Locked notebook',exact=True).wait_for();assert page.evaluate('authCalls.length')==0
 click_doc(page,'Locked notebook');page.get_by_role('button',name='Unlock',exact=True).click();ready(page)
 assert page.locator('#insertText').is_disabled() and page.locator('#penKind').is_disabled()
 page.locator('#docActions').click();page.get_by_role('button',name='Export editable archive…').click()
 with page.expect_download(timeout=30000) as archive:page.get_by_role('button',name='Save archive',exact=True).click()
 file=Path(archive.value.path());assert file.read_bytes()[:4]==b'PK\x03\x04'
 page.locator('#exportPDF').click();page.get_by_role('button',name='Prepare PDF',exact=True).click();page.get_by_role('button',name='Save PDF',exact=True).wait_for(timeout=30000)
 with page.expect_download(timeout=30000) as pdf:page.get_by_role('button',name='Save PDF',exact=True).click()
 assert Path(pdf.value.path()).read_bytes()[:5]==b'%PDF-'
 close_dialog(page)
 # A peer adds a new lock token while a fully prepared PDF is waiting.
 page.locator('#exportPDF').click();page.get_by_role('button',name='Prepare PDF',exact=True).click();page.get_by_role('button',name='Save PDF',exact=True).wait_for(timeout=30000)
 leaked=[];page.on('download',lambda d:leaked.append(d.suggested_filename))
 page.evaluate("""async id=>{const {Library}=await import('/src/library.js');const l=await new Library().open();await l.mergeEvents([{id:crypto.randomUUID(),docId:id,kind:'patch',payload:{lock:{action:'lock'}},clock:Date.now()+100}]);l.db.close();}""",id)
 # If the sync/lock watcher already dismissed the save control, that's safe.
 if page.get_by_role('button',name='Save PDF',exact=True).is_visible():
  page.get_by_role('button',name='Save PDF',exact=True).click()
 page.wait_for_timeout(400);assert not leaked,leaked
 page.evaluate("window.dispatchEvent(new Event('online'))")
 check_locked(page);fg(page)
 # Recovery from user-provided verified archive after expiry is independent
 # and readable, but cannot enable the paid editor.
 toggle_library(page);page.locator('#archiveInput').set_input_files({'name':'Recovery.somnb','mimeType':'application/zip','buffer':file.read_bytes()});page.get_by_role('button',name='Restore local copy').click();ready(page)
 restored=[d for d in data(page) if d['id']!=id];assert len(restored)==1 and 'SensitiveQX typed note' in restored[0]['objects']
 assert page.locator('#insertText').is_disabled() and page.locator('#penKind').is_disabled()
 assert any(d['id']==id and d['locked'] for d in data(page))
 # Trash and restore own recovered copy while expired (if supported by data management).
 page.locator('#docActions').click();page.get_by_role('button',name='Move to Trash…').click();page.get_by_role('button',name='Move to Trash',exact=True).click();page.locator('#editor').wait_for(state='hidden');wait_for(page,lambda:next(d for d in data(page) if d['id']==restored[0]['id'])['trashed'])
 toggle_library(page);page.locator('#accountButton').click();page.locator('#trashOpen').click();page.get_by_role('button',name='Restore',exact=True).click();wait_for(page,lambda:not next(d for d in data(page) if d['id']==restored[0]['id'])['trashed']);close_dialog(page);page.locator('#accountClose').click()
 # New Quick Note while expired must not create a document or gain access to locked notebook.
 count=len(data(page));toggle_library(page);page.locator('#quickNote').click();page.wait_for_timeout(1000);assert len(data(page))==count and page.locator('#editor').is_hidden();close_dialog(page)
 # Scanner cancellation and uncommitted local preview must not write any docs.
 set_active(page);page.reload();page.wait_for_function("Boolean(document.querySelector('#scanDocument').onclick)")
 toggle_library(page);page.locator('#scanDocument').click();image=Image.new('RGB',(200,300),'white');b=io.BytesIO();image.save(b,format='PNG')
 page.get_by_label('Add page images').set_input_files({'name':'synthetic.png','mimeType':'image/png','buffer':b.getvalue()});page.get_by_label('Preview page').wait_for(timeout=15000);assert len(data(page))==count;close_dialog(page);assert len(data(page))==count
 assert not errors,errors
 print('PASS independent integrated UI: locked title/search/canvas/thumbnail revocation; exact owner rejection; expired readonly archive and PDF export; peer-lock abort before share; independent archive restore/Trash; Quick Note denial; uncommitted scanner no write. External requests blocked:',len(outbound))
 browser.close()

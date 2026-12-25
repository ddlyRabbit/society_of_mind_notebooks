"""Actual local search UI, 301 PDF pages, real private cache and native OCR boundary fixture."""
import os, threading, http.server, functools, time
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 mobile=os.getenv('NOTEBOOKS_MOBILE')=='1'
 context=browser.new_context(viewport={'width':393,'height':852} if mobile else {'width':1200,'height':900},is_mobile=mobile,has_touch=mobile,device_scale_factor=2 if mobile else 1)
 page=context.new_page(); errors=[];external=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:external.append(r.url) if not r.url.startswith((base,'blob:','data:')) else None)
 page.add_init_script("""window.__ocrCount=0;window.__ocrMode='good';window.Capacitor={Plugins:{HandwritingNative:{status:async()=>({available:true,ready:true,engine:'ios-vision'}),recognizeImage:async()=>{window.__ocrCount++;return{candidates:['Robot notes'],confidence:window.__ocrMode==='good'?.98:.4};}}}};""")
 page.goto(base);page.wait_for_function("Boolean(document.querySelector('#searchContent')?.onclick)")
 # Persist a real notebook with two typed/ink pages, then reload the actual app.
 ids=page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js');const l=await new Library().open(),i=await InkStore.open();let d=await l.createNotebook('Lab workbook','ruled');d=await l.addPage(d.id,'ruled',d.pages[0].id);const p=d.pages[1].id;await l.addObject(d.id,p,{kind:'text',text:'Kalman covariance marker',x:.2,y:.4,w:.5,h:.15,color:'#242424',fontSize:.03,fontFamily:'sans',bold:false,italic:false,align:'left'});const strokes=[];for(const x of [.1,.13,.16,.19]){const s=await i.addStroke(d.id,p,{tool:'pen',color:'#222222',width:.005,points:[{x,y:.15,pressure:.5},{x:x+.01,y:.169,pressure:.5},{x:x+.019,y:.153,pressure:.5}]});strokes.push(s.id);}await l.update(d.id,{title:'Lab workbook'});return{doc:d.id,page:p,strokes};}""")
 page.reload();page.locator('#pageFrame[data-page-ready=true]').wait_for()
 data=page.evaluate("""async()=>{const {PDFDocument}=await import('./vendor/pdf-lib.mjs');const d=await PDFDocument.create();for(let k=1;k<=301;k++){const page=d.addPage();for(let l=0;l<20;l++)page.drawText('Chapter '+k+' · Section '+l+' · A robot estimates its position and transforms sensor coordinates.',{x:50,y:780-l*25,size:11});page.drawText(k===301?'Orbital sentinel coordinates':'Ordinary appendix',{x:50,y:220,size:18});}return Array.from(await d.save());}""")
 if mobile:page.locator('#libraryToggle').click()
 page.locator('#pdfInput').set_input_files({'name':'large-text-atlas.pdf','mimeType':'application/pdf','buffer':bytes(data)})
 page.wait_for_function("document.querySelector('#pageLabel').textContent.includes('301')&&document.querySelector('#pageFrame').dataset.pageReady==='true'&&!document.querySelector('#dialog').open")
 def open_search():
  if mobile and not page.locator('#searchContent').is_visible():page.locator('#libraryToggle').click()
  page.locator('#searchContent').click();page.get_by_role('heading',name='Search notebook and PDF content').wait_for()
 def query(text):
  page.get_by_label('Search term').fill(text);page.get_by_role('button',name='Search',exact=True).click()
 start=time.monotonic();open_search();query('Orbital sentinel')
 button=page.locator('.content-search-result').filter(has_text='Orbital sentinel coordinates');button.wait_for(timeout=120000)
 page.get_by_text('Local index ready',exact=False).wait_for(timeout=120000)
 elapsed=time.monotonic()-start;button.click()
 page.wait_for_function("document.querySelector('#pageLabel').textContent==='301 / 301'&&document.querySelector('#pageFrame').dataset.pageReady==='true'",timeout=30000)
 page.locator('.search-hit-layer i').first.wait_for(timeout=5000)
 assert page.locator('.search-hit-layer i').count()>=1
 print(f'301-page actual cached PDF extraction with final page jump/highlight: {elapsed:.2f}s',flush=True)
 open_search();query('large-text-atlas');name_result=page.locator('.content-search-result').filter(has_text='large-text-atlas');name_result.wait_for(timeout=30000);assert name_result.get_by_text('Name or folder').is_visible();page.locator('#dialogClose').click()
 open_search();query('Kalman covariance');r=page.locator('.content-search-result').filter(has_text='Kalman covariance marker');r.wait_for(timeout=30000)
 assert r.get_by_text('Typed note').is_visible()
 # A lower-clock remote object edit can change content without advancing max doc.updatedAt.
 # Initial typed/PDF indexing intentionally does not wait for optional OCR.
 # Establish a real indexed handwriting baseline before checking incremental inference.
 query('Robot notes');page.locator('.content-search-result').filter(has_text='Robot notes').first.wait_for(timeout=30000)
 page.get_by_text('Local index ready',exact=False).wait_for(timeout=30000)
 before_ocr=page.evaluate('window.__ocrCount')
 page.evaluate("""async ids=>{const {Library}=await import('/src/library.js'),{SyncEngine}=await import('/src/sync.js'),lib=await new Library().open(),before=await lib.get(ids.doc),event=(await lib.events(ids.doc)).find(e=>e.kind==='object-add');await lib.mergeEvents([{id:'zz-'+crypto.randomUUID(),docId:ids.doc,kind:'object-patch',clock:event.clock,payload:{id:event.payload.object.id,patch:{text:'Covariance revised marker'}}}]);const after=await lib.get(ids.doc);if(after.updatedAt!==before.updatedAt||!after.objects.some(o=>o.text==='Covariance revised marker'))throw Error('Fixture must change content with same document clock');const prior=SyncEngine.prototype.syncAll;SyncEngine.prototype.syncAll=async function(...args){SyncEngine.prototype.syncAll=prior;return[{status:'fulfilled',result:{uploaded:0,downloaded:1,changes:{documents:[ids.doc],inkPages:[],assetPages:[]}}}]};window.dispatchEvent(new Event('online'));}""",ids)
 query('Covariance revised');r=page.locator('.content-search-result').filter(has_text='Covariance revised marker');r.wait_for(timeout=30000)
 assert page.evaluate('window.__ocrCount')==before_ocr,'Typed-only remote edit reran unchanged handwriting inference'
 r.click();page.wait_for_function("document.querySelector('#pageLabel').textContent==='2 / 2'&&document.querySelector('#pageFrame').dataset.pageReady==='true'")
 page.locator('.search-hit-layer i').first.wait_for(timeout=5000)
 assert page.locator('.search-hit-layer i').count()>=1
 open_search();query('Robot notes');r=page.locator('.content-search-result').filter(has_text='Robot notes');r.wait_for(timeout=30000)
 assert r.get_by_text('Handwriting').is_visible()
 page.locator('.search-hit-layer').evaluate('(e)=>e.dataset.qaPrior="1"')
 r.click();page.locator('.search-hit-layer:not([data-qa-prior]) i').first.wait_for()
 assert page.locator('.search-hit-layer i').first.evaluate('(e)=>parseFloat(e.style.top)')<30
 assert page.evaluate("""async ids=>{const {InkStore}=await import('/src/ink.js');const i=await InkStore.open();return JSON.stringify((await i.getPage(ids.doc,ids.page)).map(s=>s.id).sort())===JSON.stringify(ids.strokes.sort());}""",ids)
 # Erase the original strokes as an incoming remote operation from another store; stale indexed OCR must disappear.
 page.evaluate("""async ids=>{const {InkStore}=await import('/src/ink.js');const i=await InkStore.open();await i.mergeRemote(ids.doc,ids.page,[{id:crypto.randomUUID(),doc:ids.doc,page:ids.page,time:Date.now(),kind:'erase',targets:ids.strokes}]);}""",ids)
 open_search();query('Robot notes');page.get_by_text('No matches in the indexed content.',exact=True).wait_for(timeout=30000)
 assert not page.locator('.content-search-result').count()
 page.locator('#dialogClose').click()
 # Reopen offline: cached typed and PDF index remains available; no network provider call.
 context.set_offline(True);open_search();query('Orbital sentinel');page.locator('.content-search-result').filter(has_text='Orbital sentinel coordinates').wait_for(timeout=30000);page.locator('#dialogClose').click();context.set_offline(False)
 assert not errors,errors
 assert not external,external
 print('PASS actual '+('mobile' if mobile else 'desktop')+' local typed/filename/PDF/handwriting search, raw ink unchanged, erase stale-index exclusion, offline results, anchored jump, no external requests',flush=True)
 browser.close()

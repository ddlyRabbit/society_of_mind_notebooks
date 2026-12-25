"""Actual browser regression: asynchronous document/page render never exposes a writable stale canvas."""
import os,threading,http.server,functools
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 b=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1080,'height':1800});errors=[];page.on('pageerror',lambda e:errors.append(str(e)+' '+str(e.stack)))
 page.goto(f'http://127.0.0.1:{server.server_address[1]}/')
 page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)")
 # Deliberately suspend actual IDB-backed list reads during openDoc after the
 # editor becomes visible. The marker and visible loading UI are real product state.
 page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),original=Library.prototype.list;window.__holdList=true;window.__listHeld=false;window.__listWait=new Promise(r=>window.__resolveList=r);Library.prototype.list=async function(...args){if(window.__holdList&&!window.__listHeld&&document.querySelector('#docName')?.textContent==='Delayed readiness'){window.__listHeld=true;await window.__listWait;}return original.apply(this,args);};}""")
 page.evaluate("""async()=>{const {SyncEngine}=await import('/src/sync.js'),old=SyncEngine.prototype.syncAll;window.__fakeSync=false;window.__syncObserved=false;SyncEngine.prototype.syncAll=async function(...args){if(window.__fakeSync){window.__syncObserved=true;return [{status:'fulfilled',result:{downloaded:1,uploaded:0}}];}return old.apply(this,args);};}""")
 page.get_by_role('button',name='New notebook').click();page.get_by_label('Name').fill('Delayed readiness');page.get_by_role('button',name='Create',exact=True).click()
 page.wait_for_function("document.querySelector('#docName').textContent==='Delayed readiness'&&!document.querySelector('#editor').hidden&&document.querySelector('#pageFrame').dataset.pageReady==='false'&&window.__listHeld===true")
 def raw_counts():
  return page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),lib=await new Library().open(),ink=await InkStore.open();try{const tx=lib.db.transaction('docs'),all=await new Promise((r,j)=>{const v=tx.objectStore('docs').getAll();v.onsuccess=()=>r(v.result);v.onerror=()=>j(v.error)}),doc=all.find(x=>x.title==='Delayed readiness');return await Promise.all(doc.pages.map(async p=>(await ink.getPage(doc.id,p.id)).length));}finally{lib.db.close();ink.close();}}""")
 def loading_pointer():
  assert page.locator('#pageLoading').is_visible()
  assert page.locator('#pageArea').get_attribute('aria-busy')=='true'
  assert page.locator('#inkCanvas').get_attribute('aria-disabled')=='true'
  rect=page.locator('#pageLoading').bounding_box();x=rect['x']+rect['width']*.4;y=rect['y']+rect['height']*.4
  assert page.evaluate("([x,y])=>document.elementFromPoint(x,y)?.id",[x,y])=='pageLoading'
  page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+12,y+12,steps=5);page.mouse.up()
  # Even an unexpected stale direct event cannot bypass the actual page gate.
  page.evaluate("""()=>{const busy=document.querySelector('#pageArea').getAttribute('aria-busy')==='true',ready=document.querySelector('#pageFrame').dataset.pageReady==='false',label=document.querySelector('#pageLabel').textContent,held=label==='1 / 1'?window.__holdList&&window.__listHeld:label==='2 / 2'?window.__holdInk&&window.__inkHeld:false;if(!busy||!ready||!held)throw Error('Readiness gate unexpectedly cleared during deliberately held render: '+JSON.stringify({busy,ready,label,held}));const c=document.querySelector('#inkCanvas'),r=c.getBoundingClientRect();for(const type of ['pointerdown','pointermove','pointerup'])c.dispatchEvent(new PointerEvent(type,{pointerId:77,pointerType:'mouse',button:0,buttons:type==='pointerup'?0:1,clientX:r.x+20,clientY:r.y+20,bubbles:true}));}""")
 def ready_pointer():
  page.wait_for_function("document.querySelector('#pageFrame').dataset.pageReady==='true'")
  assert not page.locator('#pageLoading').is_visible()
  assert page.locator('#pageArea').get_attribute('aria-busy')=='false'
  assert page.locator('#inkCanvas').get_attribute('aria-disabled')=='false'
  page.locator('#pen').click()
  rect=page.locator('#inkCanvas').bounding_box();x=rect['x']+rect['width']*.3;y=rect['y']+rect['height']*.3
  assert page.evaluate("([x,y])=>document.elementFromPoint(x,y)?.id",[x,y])=='inkCanvas'
  page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+30,y+30,steps=8);page.mouse.up()
  page.wait_for_timeout(200)
 # Force actual ResizeObserver callback and actual scheduled background sync while the first open is held.
 page.set_viewport_size({'width':1020,'height':1800});page.wait_for_timeout(30);page.set_viewport_size({'width':980,'height':1800});page.wait_for_timeout(30);page.set_viewport_size({'width':1000,'height':1800});page.evaluate("window.__fakeSync=true;window.dispatchEvent(new Event('online'))")
 page.wait_for_function('window.__syncObserved===true');page.wait_for_timeout(400)
 loading_pointer();assert raw_counts()==[0]
 page.evaluate('window.__fakeSync=false')
 page.evaluate("""()=>{window.__readyPublishCount=0;const p=document.querySelector('#pageFrame');window.__readyObserver=new MutationObserver(rows=>{for(const row of rows)if(row.attributeName==='data-page-ready'&&p.dataset.pageReady==='true')window.__readyPublishCount++;});window.__readyObserver.observe(p,{attributes:true,attributeFilter:['data-page-ready']});window.__holdList=false;window.__resolveList();}""")
 ready_pointer();assert raw_counts()==[1],raw_counts()
 # Pending resize is replayed using the *new* real area, not stale default canvas geometry.
 assert page.evaluate("""()=>{const a=document.querySelector('#pageArea'),r=document.querySelector('#inkCanvas').getBoundingClientRect(),p=getComputedStyle(a);return Math.abs(r.width-(a.clientWidth-parseFloat(p.paddingLeft)-parseFloat(p.paddingRight)))<2;}""")
 page.wait_for_timeout(250);assert page.evaluate('window.__readyPublishCount')==1;page.evaluate('window.__readyObserver.disconnect()')
 # Now hold the actual ink read for page 2. Page 1's ink cannot be written
 # through a stale frame while the second page is rendering.
 page.get_by_role('button',name='Page',exact=True).click();page.get_by_role('button',name='Add',exact=True).click();page.wait_for_function("document.querySelector('#pageLabel').textContent==='2 / 2'&&document.querySelector('#pageFrame').dataset.pageReady==='true'")
 page.locator('#prev').click();page.wait_for_function("document.querySelector('#pageLabel').textContent==='1 / 2'&&document.querySelector('#pageFrame').dataset.pageReady==='true'")
 page.evaluate("""async()=>{const {InkStore}=await import('/src/ink.js'),original=InkStore.prototype.getPage;window.__holdInk=true;window.__inkHeld=false;window.__inkWait=new Promise(r=>window.__resolveInk=r);InkStore.prototype.getPage=async function(...args){if(window.__holdInk&&document.querySelector('#pageLabel')?.textContent==='2 / 2'){window.__inkHeld=true;await window.__inkWait;}return original.apply(this,args);};}""")
 page.locator('#next').click();page.wait_for_function("document.querySelector('#pageLabel').textContent==='2 / 2'&&document.querySelector('#pageFrame').dataset.pageReady==='false'&&window.__inkHeld===true")
 page.set_viewport_size({'width':940,'height':1800});page.wait_for_timeout(30);page.set_viewport_size({'width':980,'height':1800});page.wait_for_timeout(30);page.set_viewport_size({'width':960,'height':1800});page.wait_for_timeout(300);loading_pointer()
 page.evaluate("""()=>{window.__pageSwitchReadyCount=0;const p=document.querySelector('#pageFrame');window.__pageSwitchObserver=new MutationObserver(rows=>{for(const row of rows)if(row.attributeName==='data-page-ready'&&p.dataset.pageReady==='true')window.__pageSwitchReadyCount++;});window.__pageSwitchObserver.observe(p,{attributes:true,attributeFilter:['data-page-ready']});window.__holdInk=false;window.__resolveInk();}""")
 page.wait_for_function("document.querySelector('#pageFrame').dataset.pageReady==='true'")
 assert raw_counts()==[1,0],raw_counts()
 ready_pointer();assert raw_counts()==[1,1],raw_counts()
 page.wait_for_timeout(250);assert page.evaluate('window.__pageSwitchReadyCount')==1;page.evaluate('window.__pageSwitchObserver.disconnect()')
 # Resize while a real captured stroke is in progress. It must stay writable,
 # complete exactly once, then replay the new geometry when the stroke settles.
 page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),old=Library.prototype.get;window.__syncGetHeld=false;window.__syncGetWait=new Promise(r=>window.__releaseSyncGet=r);Library.prototype.get=async function(...args){if(window.__fakeSync&&!window.__syncGetHeld){window.__syncGetHeld=true;await window.__syncGetWait;}return old.apply(this,args);};window.__fakeSync=true;window.__syncObserved=false;window.dispatchEvent(new Event('online'));}""")
 page.wait_for_function('window.__syncObserved===true&&window.__syncGetHeld===true')
 rect=page.locator('#inkCanvas').bounding_box();x=rect['x']+rect['width']*.4;y=rect['y']+rect['height']*.4
 page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+15,y+15,steps=4)
 page.evaluate('window.__fakeSync=false;window.__releaseSyncGet()');page.set_viewport_size({'width':1040,'height':1800});page.wait_for_timeout(250)
 assert page.locator('#pageFrame').get_attribute('data-page-ready')=='true'
 active_rect=page.locator('#inkCanvas').bounding_box();endpoint=(x+30,y+30)
 page.mouse.move(*endpoint,steps=8);page.mouse.up();page.wait_for_timeout(400)
 page.wait_for_function("document.querySelector('#pageFrame').dataset.pageReady==='true'")
 assert raw_counts()==[1,2],raw_counts()
 points=page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),lib=await new Library().open(),ink=await InkStore.open();try{const doc=(await lib.list()).find(d=>d.title==='Delayed readiness');const marks=await ink.getPage(doc.id,doc.pages[1].id);return marks[marks.length-1].points;}finally{lib.db.close();ink.close();}}""")
 assert abs(points[0]['x']-.4)<.006 and abs(points[0]['y']-.4)<.006,points
 assert abs(points[-1]['x']-(endpoint[0]-active_rect['x'])/active_rect['width'])<.006 and abs(points[-1]['y']-(endpoint[1]-active_rect['y'])/active_rect['height'])<.006,points
 assert page.evaluate("""()=>{const a=document.querySelector('#pageArea'),r=document.querySelector('#inkCanvas').getBoundingClientRect(),p=getComputedStyle(a);return Math.abs(r.width-(a.clientWidth-parseFloat(p.paddingLeft)-parseFloat(p.paddingRight)))<2;}""")
 page.locator('#prev').click();page.wait_for_function("document.querySelector('#pageLabel').textContent==='1 / 2'&&document.querySelector('#pageFrame').dataset.pageReady==='true'")
 assert raw_counts()==[1,2],raw_counts()
 # Supersede a held initial open using the existing library card. The stale
 # authority must not show the old document or incorrectly reopen readiness.
 page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),old=Library.prototype.list;window.__cancelHeld=false;window.__cancelWait=new Promise(r=>window.__releaseCancelled=r);Library.prototype.list=async function(...args){if(!window.__cancelHeld&&document.querySelector('#docName')?.textContent==='Cancelled readiness'){window.__cancelHeld=true;await window.__cancelWait;}return old.apply(this,args);};}""")
 page.get_by_role('button',name='New notebook').click();page.get_by_label('Name').fill('Cancelled readiness');page.get_by_role('button',name='Create',exact=True).click()
 page.wait_for_function("window.__cancelHeld===true&&document.querySelector('#pageFrame').dataset.pageReady==='false'")
 page.locator('#documents button').filter(has_text='Delayed readiness').click()
 page.wait_for_function("document.querySelector('#docName').textContent==='Delayed readiness'&&document.querySelector('#pageFrame').dataset.pageReady==='true'")
 page.evaluate('window.__releaseCancelled()');page.wait_for_timeout(300)
 assert page.locator('#docName').inner_text()=='Delayed readiness' and page.locator('#pageFrame').get_attribute('data-page-ready')=='true'
 assert raw_counts()==[1,2],raw_counts()
 assert not errors,errors
 print('PASS held initial-open/resize/sync (one ready publication), held page-switch/resize, blocked stale/direct input, active-stroke deferred resize and sync refresh, superseded open, exact durable marks and no errors')
 b.close()

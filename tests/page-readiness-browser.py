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
 page=b.new_page(viewport={'width':1080,'height':1800});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(f'http://127.0.0.1:{server.server_address[1]}/')
 page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)")
 # Deliberately suspend actual IDB-backed list reads during openDoc after the
 # editor becomes visible. The marker and visible loading UI are real product state.
 page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),original=Library.prototype.list;window.__holdList=true;window.__listWait=new Promise(r=>window.__resolveList=r);Library.prototype.list=async function(...args){if(window.__holdList&&document.querySelector('#docName')?.textContent==='Delayed readiness')await window.__listWait;return original.apply(this,args);};}""")
 page.get_by_role('button',name='New notebook').click();page.get_by_label('Name').fill('Delayed readiness');page.get_by_role('button',name='Create',exact=True).click()
 page.wait_for_function("document.querySelector('#docName').textContent==='Delayed readiness'&&!document.querySelector('#editor').hidden&&document.querySelector('#pageFrame').dataset.pageReady==='false'")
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
  page.evaluate("""()=>{const c=document.querySelector('#inkCanvas'),r=c.getBoundingClientRect();for(const type of ['pointerdown','pointermove','pointerup'])c.dispatchEvent(new PointerEvent(type,{pointerId:77,pointerType:'mouse',button:0,buttons:type==='pointerup'?0:1,clientX:r.x+20,clientY:r.y+20,bubbles:true}));}""")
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
 loading_pointer();assert raw_counts()==[0]
 page.evaluate("window.__holdList=false;window.__resolveList()")
 ready_pointer();assert raw_counts()==[1],raw_counts()
 # Now hold the actual ink read for page 2. Page 1's ink cannot be written
 # through a stale frame while the second page is rendering.
 page.get_by_role('button',name='Page',exact=True).click();page.get_by_role('button',name='Add',exact=True).click();page.wait_for_function("document.querySelector('#pageLabel').textContent==='2 / 2'&&document.querySelector('#pageFrame').dataset.pageReady==='true'")
 page.locator('#prev').click();page.wait_for_function("document.querySelector('#pageLabel').textContent==='1 / 2'&&document.querySelector('#pageFrame').dataset.pageReady==='true'")
 page.evaluate("""async()=>{const {InkStore}=await import('/src/ink.js'),original=InkStore.prototype.getPage;window.__holdInk=true;window.__inkWait=new Promise(r=>window.__resolveInk=r);InkStore.prototype.getPage=async function(...args){if(window.__holdInk&&document.querySelector('#pageLabel')?.textContent==='2 / 2')await window.__inkWait;return original.apply(this,args);};}""")
 page.locator('#next').click();page.wait_for_function("document.querySelector('#pageLabel').textContent==='2 / 2'&&document.querySelector('#pageFrame').dataset.pageReady==='false'")
 loading_pointer()
 page.evaluate("window.__holdInk=false;window.__resolveInk()")
 page.wait_for_function("document.querySelector('#pageFrame').dataset.pageReady==='true'")
 assert raw_counts()==[1,0],raw_counts()
 ready_pointer();assert raw_counts()==[1,1],raw_counts()
 page.locator('#prev').click();page.wait_for_function("document.querySelector('#pageLabel').textContent==='1 / 2'&&document.querySelector('#pageFrame').dataset.pageReady==='true'")
 assert raw_counts()==[1,1],raw_counts()
 assert not errors,errors
 print('PASS delayed initial and page-switch IDB read: visible loading, aria-busy, ignored stale/direct input, real ready strokes on correct pages, no lost existing ink')
 b.close()

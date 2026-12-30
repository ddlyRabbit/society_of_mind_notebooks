"""Deterministic held real page/ink read: section action state tracks actual admission."""
import os,sys,threading,http.server,functools
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1] if len(sys.argv)>1 else '.').resolve()/'web'
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root)));threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
state="""async()=>{const {Library}=await import('/src/library.js'),l=await new Library().open(),id=await l.cacheState('resume:library'),d=await l.get(id);return {doc:d.id,pages:d.pages.map(p=>p.id),sections:d.sections.map(s=>({id:s.id,title:s.title,type:s.type,pageIds:s.pageIds}))};}"""
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path=os.environ['CHROMIUM'],args=['--no-sandbox','--disable-dev-shm-usage'])
  for mobile in [False,True]:
   c=b.new_context(viewport={'width':393,'height':852} if mobile else {'width':1280,'height':920},is_mobile=mobile,has_touch=mobile,color_scheme='dark' if mobile else 'light')
   c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort());page=c.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.add_init_script("localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}))")
   page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)")
   page.locator('#folderFilter').select_option(value='@unfiled');page.locator('#newNotebook').click()
   page.wait_for_function("document.querySelector('#pageFrame').dataset.pageReady==='true'&&!document.querySelector('#addSection').disabled")
   page.locator('#addPage').click();page.get_by_role('button',name='Add',exact=True).click()
   page.wait_for_function("document.querySelector('#pageLabel').textContent==='2 / 2'&&document.querySelector('#pageFrame').dataset.pageReady==='true'&&!document.querySelector('#addSection').disabled")
   before=page.evaluate(state);assert len(before['pages'])==2 and len(before['sections'])==1,before
   page.locator('#prev').click();page.wait_for_function("document.querySelector('#pageLabel').textContent==='1 / 2'&&document.querySelector('#pageFrame').dataset.pageReady==='true'")
   page.evaluate("""async(target)=>{const {InkStore}=await import('/src/ink.js'),original=InkStore.prototype.getPage;window.fixture={held:false,armed:true};fixture.wait=new Promise(r=>fixture.release=r);InkStore.prototype.getPage=async function(...args){if(fixture.armed&&args[1]===target){fixture.held=true;await fixture.wait;}return original.apply(this,args);};}""",before['pages'][1])
   page.locator('#next').click()
   page.wait_for_function("window.fixture.held&&document.querySelector('#pageLabel').textContent==='2 / 2'&&document.querySelector('#pageFrame').dataset.pageReady==='false'")
   for key in ['addSection','sectionTemplates','sectionOptions']:assert page.locator('#'+key).is_disabled(),key
   add=page.locator('#addSection');add.scroll_into_view_if_needed();rect=add.bounding_box();assert rect
   x,y=rect['x']+rect['width']/2,rect['y']+rect['height']/2
   if mobile:page.touchscreen.tap(x,y)
   else:page.mouse.click(x,y)
   assert not page.locator('dialog[open]').count() and page.evaluate(state)==before
   page.evaluate('fixture.armed=false;fixture.release()')
   page.wait_for_function("document.querySelector('#pageFrame').dataset.pageReady==='true'&&['addSection','sectionTemplates','sectionOptions'].every(k=>!document.querySelector('#'+k).disabled)")
   if mobile:add.tap()
   else:add.click()
   page.get_by_role('heading',name='Add section',exact=True).wait_for()
   page.get_by_role('button',name='Handwritten',exact=True).click();page.get_by_label('Section name').fill('After held render')
   page.get_by_role('button',name='Use template',exact=True).click()
   page.wait_for_function("document.querySelector('#pageLabel').textContent==='3 / 3'&&document.querySelector('#pageFrame').dataset.pageReady==='true'")
   after=page.evaluate(state);assert after['doc']==before['doc'] and after['pages'][:2]==before['pages'];assert len(after['sections'])==2 and after['sections'][-1]['title']=='After held render';assert not errors,errors
   # Exercise navigation on existing two-section document, including read-only-neutral selector state.
   selected=after['sections'][-1]['id'];original_section=after['sections'][0]['id']
   page.evaluate("""()=>{fixture.held=false;fixture.armed=true;fixture.wait=new Promise(r=>fixture.release=r)}""")
   page.locator('#prev').click()
   page.wait_for_function("fixture.held&&document.querySelector('#pageLabel').textContent==='2 / 3'&&document.querySelector('#pageFrame').dataset.pageReady==='false'")
   picker=page.locator('#sectionPicker');assert picker.is_disabled(),'visible selector must be disabled while actual navigation is blocked'
   rect=picker.bounding_box();assert rect
   if mobile:page.touchscreen.tap(rect['x']+rect['width']/2,rect['y']+rect['height']/2)
   else:page.mouse.click(rect['x']+rect['width']/2,rect['y']+rect['height']/2)
   assert not page.locator('dialog[open]').count() and page.evaluate(state)==after
   page.evaluate('fixture.armed=false;fixture.release()')
   page.wait_for_function("document.querySelector('#pageFrame').dataset.pageReady==='true'&&!document.querySelector('#sectionPicker').disabled")
   assert picker.input_value()==original_section
   picker.select_option(value=selected)
   page.wait_for_function("document.querySelector('#pageLabel').textContent==='3 / 3'&&document.querySelector('#pageFrame').dataset.pageReady==='true'")
   assert picker.input_value()==selected and page.evaluate(state)==after and not errors,errors
   print('PASS actual selector held-navigation guard, one post-release selection exact destination and unchanged records',flush=True)
   print('PASS actual '+('touch mobile' if mobile else 'desktop')+' held real page/ink read, all section actions disabled, trusted blocked gesture no mutation, release then one trusted Add opens chooser and exactly one new section/page',flush=True);c.close()
  b.close()
finally:server.shutdown()

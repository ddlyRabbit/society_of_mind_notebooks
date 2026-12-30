"""Deterministic held real page/ink read: a meeting can be added only once the page is really there.

While a page is still being read, pressing Add meeting changes nothing. Once it is there, one press adds exactly one
meeting and leaves everything else as it was, and the contents lead to it."""
import os,sys,threading,http.server,functools
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_flow import returning,new_notebook,tab
root=Path(sys.argv[1] if len(sys.argv)>1 else '.').resolve()/'web'
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root)));threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
state="""async()=>{const {Library}=await import('/src/library.js'),l=await new Library().open();try{const d=await l.get(await l.cacheState('resume:library'));return {doc:d.id,pages:d.pages.map(p=>p.id),sections:d.sections.map(s=>({id:s.id,title:s.title,type:s.type,pageIds:s.pageIds}))};}finally{l.db.close();}}"""
HOLD="""async target=>{const {InkStore}=await import('/src/ink.js');if(!window.fixture){window.fixture={};const original=InkStore.prototype.getPage;InkStore.prototype.getPage=async function(...args){if(fixture.armed&&args[1]===fixture.target){fixture.held=true;await fixture.wait;}return original.apply(this,args);};}Object.assign(fixture,{held:false,armed:true,target});fixture.wait=new Promise(r=>fixture.release=r);}"""
at=lambda n,total,ready='true':f"document.querySelector('#pageLabel').textContent==='{n} / {total}'&&document.querySelector('#pageFrame').dataset.pageReady==='{ready}'"
# Scrolling goes on until the page asked for is the one being read: the layout may still grow under the first try.
SCROLL="top=>{const held=Boolean(window.fixture.held&&%s);if(!held){const a=document.querySelector('#pageArea'),to=top?0:a.scrollHeight-a.clientHeight;if(Math.abs(a.scrollTop-to)>1)a.scrollTop=to;}return held;}"
IN_VIEW="()=>{const a=document.querySelector('#pageArea').getBoundingClientRect(),m=document.querySelector('.meeting-workspace')?.getBoundingClientRect();return Boolean(m)&&m.top>=a.top-1&&m.top<a.bottom-60;}"
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path=os.environ['CHROMIUM'],args=['--no-sandbox','--disable-dev-shm-usage'])
  for mobile in [False,True]:
   # A short phone: on a tall one both small pages are in view, and the first stays the one to write on.
   c=returning(b.new_context(viewport={'width':393,'height':560} if mobile else {'width':1280,'height':920},is_mobile=mobile,has_touch=mobile,color_scheme='dark' if mobile else 'light'))
   c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort());page=c.new_page();errors=[];page.set_default_timeout(15000);page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(base);new_notebook(page,'Held pages');page.wait_for_function(at(1,2))
   press=lambda where:where.tap() if mobile else where.click()
   before=page.evaluate(state);assert len(before['pages'])==2 and len(before['sections'])==1,before
   tab(page,'insert');add=page.locator('#addMeeting');add.scroll_into_view_if_needed()
   # Page 2 comes into view, and reading it is held.
   page.evaluate(HOLD,before['pages'][1]);page.wait_for_function(SCROLL%at(2,2,'false'),arg=False)
   assert page.locator('#pageArea').get_attribute('aria-busy')=='true' and page.locator('#inkCanvas').get_attribute('aria-disabled')=='true'
   press(add);page.wait_for_timeout(1600) # longer than the press itself waits for the page
   assert page.evaluate(at(2,2,'false')) and page.evaluate(state)==before and not page.locator('.meeting-bar').count() and not page.locator('dialog[open]').count()
   page.evaluate('()=>{fixture.armed=false;fixture.release();}');page.wait_for_function(at(2,2))
   page.wait_for_timeout(600);assert page.evaluate(state)==before,'the press from before is not made up for later'
   press(add);page.locator('.meeting-bar').first.wait_for()
   page.wait_for_function(at(2,3));page.wait_for_function(IN_VIEW);page.wait_for_timeout(600);after=page.evaluate(state) # it scrolls to the new meeting last
   assert after['doc']==before['doc'] and after['pages'][:2]==before['pages'] and len(after['pages'])==3,after
   assert len(after['sections'])==2 and after['sections'][0]==before['sections'][0] and after['sections'][1]['type']=='meeting' and page.locator('.meeting-bar').count()==1,after
   # The way back is held too, and then the contents lead to the meeting, with nothing changed.
   page.evaluate(HOLD,before['pages'][0]);page.wait_for_function(SCROLL%at(1,3,'false'),arg=True)
   press(add);page.wait_for_timeout(1600);assert page.evaluate(state)==after
   page.evaluate('()=>{fixture.armed=false;fixture.release();}');page.wait_for_function(at(1,3))
   press(page.locator('nav.contents button').first)
   page.wait_for_function(IN_VIEW)
   page.wait_for_timeout(500);assert page.evaluate(state)==after and not errors,errors
   print('PASS actual '+('touch mobile' if mobile else 'desktop')+' held real page/ink read: a trusted press changes nothing, after release one press adds exactly one meeting, and the contents lead to it with unchanged records',flush=True);c.close()
  b.close()
finally:server.shutdown()

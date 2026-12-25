"""Real browser input and IndexedDB: continuous 1000-page notebook, paper/outline/export, page switching."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import functools,http.server,threading,os,time,statistics,json
root=Path(__file__).resolve().parent.parent
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
ready="document.querySelector('#pageFrame').dataset.pageReady==='true'&&document.querySelector('#pageLoading').hidden"
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/tmp/chromium'),args=['--no-sandbox'])
 ctx=b.new_context(viewport={'width':1280,'height':900},accept_downloads=True);page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)")
 page.locator('#newNotebook').click();page.get_by_label('Name',exact=True).fill('Custom geometry');page.locator('.paper-custom summary').click();page.get_by_label('Paper size').select_option('Letter');page.get_by_label('Orientation').select_option('Landscape');page.get_by_label('Save as reusable template (optional)').fill('Engineering landscape');page.get_by_label('Paper color').fill('#ffffe0');page.get_by_role('button',name='Create',exact=True).click();page.wait_for_function(ready)
 def doc_data():return page.evaluate("""async()=>{const {Library}=await import('/src/library.js');const l=await new Library().open();try{return await l.list()}finally{l.db.close()}}""")
 d=next(x for x in doc_data() if x['title']=='Custom geometry');assert d['pages'][0]['paper']['width']==792 and d['pages'][0]['paper']['height']==612
 r=page.locator('#inkCanvas').bounding_box();assert r['width']>r['height']
 page.locator('#pages').click();page.get_by_role('button',name='Bookmark page 1',exact=True).click();page.get_by_role('button',name='Outline title for page 1').click();page.get_by_label('Heading').fill('Rigid transformations');page.get_by_role('button',name='Save',exact=True).click();page.get_by_role('button',name='Bookmarks',exact=True).click();assert page.get_by_role('button',name='Page 1 · Rigid transformations').is_visible();page.get_by_role('button',name='Outline',exact=True).click();assert page.get_by_role('button',name='Page 1 · Rigid transformations').is_visible();page.get_by_role('button',name='Close dialog').click()
 page.locator('#addPage').click();page.get_by_role('button',name='Add',exact=True).click();page.wait_for_function(ready+"&&document.querySelector('#pageLabel').textContent==='2 / 2'")
 d=next(x for x in doc_data() if x['title']=='Custom geometry');assert d['pages'][0]['bookmarked'] and d['pages'][0]['outlineTitle']=='Rigid transformations';assert d['pages'][1]['paper']==d['pages'][0]['paper']
 page.locator('#exportPDF').click();page.get_by_role('button',name='Prepare PDF',exact=True).click();page.get_by_role('button',name='Save PDF',exact=True).wait_for(timeout=60000)
 with page.expect_download() as dl:page.get_by_role('button',name='Save PDF',exact=True).click()
 import fitz
 output=fitz.open(str(dl.value.path()));assert output.page_count==2; assert abs(output[0].rect.width-792)<1 and abs(output[0].rect.height-612)<1;output.close()
 print('PASS custom paper, private bookmark/outline and physical export dimensions',flush=True)
 # 1000 stable notebook pages, real stored ink on first/middle/last through real library store.
 result=page.evaluate("""async()=>{const {Library,uuid}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js');const l=await new Library().open(),i=await InkStore.open();try{const id=uuid(),pages=Array.from({length:1000},(_,n)=>({id:'page-'+(n+1),template:n%2?'grid':'ruled',...(n%3===0?{paper:{width:792,height:612,spacing:20,margin:20,color:'#fffff0'}}:{})}));await l._write('create',id,{type:'notebook',title:'Thousand pages',pages});for(const n of [1,300,500,1000])await i.addStroke(id,'page-'+n,{tool:'pen',width:.006,color:'#aa0000',points:[{x:.1,y:.1,pressure:.3},{x:.3,y:.17,pressure:.9}]});return id;}finally{l.db.close();i.close();}}""")
 page.reload();page.wait_for_function(ready);page.locator('#documents button').filter(has_text='Thousand pages').click();page.wait_for_function(ready+"&&document.querySelector('#pageLabel').textContent==='1 / 1000'")
 page.locator('#docActions').click();page.get_by_role('button',name='Continuous pages').click();page.wait_for_function(ready+"&&document.querySelector('#pageArea').classList.contains('continuous-mode')")
 def jump(n):
  page.locator('#pageLabel').click();page.get_by_label('Page number').fill(str(n));t=time.perf_counter();page.get_by_role('button',name='Go',exact=True).click();page.wait_for_function(ready+f"&&document.querySelector('#pageLabel').textContent==='{n} / 1000'");page.wait_for_function("document.querySelectorAll('.continuous-preview').length<=8");return (time.perf_counter()-t)*1000
 timings=[]
 for n in [300,500,1000,1,500]:timings.append(jump(n));assert page.locator('.continuous-preview').count()<=8
 print('PASS bounded 1000-page geometry with 300/500/1000 jumps',timings,flush=True)
 # Actual scroll far from active, not a synthetic page step, selects centered writable page.
 page.evaluate("document.querySelector('#pageArea').scrollTop=document.querySelector('#pageArea').scrollHeight*.60")
 page.wait_for_function(ready+"&&document.querySelector('#pageLabel').textContent!=='500 / 1000'",timeout=10000)
 n=int(page.locator('#pageLabel').text_content().split('/')[0]);assert 550<n<650,n
 # Return to seeded page and draw physical pointer while preview remains bounded.
 jump(500)
 r=page.locator('#inkCanvas').bounding_box();a=page.locator('#pageArea').bounding_box();x=r['x']+r['width']*.4;y=max(r['y']+40,a['y']+50)
 assert page.evaluate('([x,y])=>document.elementFromPoint(x,y)?.id==="inkCanvas"',[x,y])
 page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+30,y+20,steps=7);page.mouse.up()
 def count(n):return page.evaluate("""async ([id,n])=>{const {InkStore}=await import('/src/ink.js');const i=await InkStore.open();try{return (await i.getPage(id,'page-'+n)).length}finally{i.close()}}""",[result,n])
 page.wait_for_function("""async id=>{const {InkStore}=await import('/src/ink.js');const i=await InkStore.open();try{return (await i.getPage(id,'page-500')).length===2}finally{i.close()}}""",arg=result)
 assert count(300)==1
 # Hold real mouse capture while a programmatic scroll occurs: no page rebinding until up.
 r=page.locator('#inkCanvas').bounding_box();x=r['x']+r['width']*.4;y=max(r['y']+50,a['y']+50);page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+15,y+10);page.evaluate("document.querySelector('#pageArea').scrollTop+=2500");page.wait_for_timeout(250);assert page.locator('#pageLabel').text_content()=='500 / 1000';page.mouse.move(x+30,y+20);page.mouse.up();page.wait_for_function("""async id=>{const {InkStore}=await import('/src/ink.js');const i=await InkStore.open();try{return (await i.getPage(id,'page-500')).length===3}finally{i.close()}}""",arg=result)
 print('PASS accepted continuous stroke persists on exact page through scroll',flush=True)
 # Thumbnail navigation bounded and persisted mode.
 page.wait_for_function(ready);page.locator('#pages').click();assert page.locator('.page-nav-row').count()<=40;page.get_by_role('button',name='Close dialog').click();page.reload();page.wait_for_function(ready+"&&document.querySelector('#pageArea').classList.contains('continuous-mode')");assert count(500)==3
 # Writing window uses same editable canvas; exits back to continuous mode.
 page.locator('#docActions').click();page.get_by_role('button',name='Writing window',exact=True).click();page.wait_for_function(ready);assert page.locator('#writingWindow').is_visible();assert not page.locator('#pageArea').evaluate("e=>e.classList.contains('continuous-mode')")
 page.get_by_role('button',name='Next writing line').click();assert page.locator('#pageArea').evaluate('e=>e.scrollTop')>0
 page.locator('#writingDone').click();page.wait_for_function(ready+"&&document.querySelector('#pageArea').classList.contains('continuous-mode')")
 assert not errors,errors
 print('PASS virtualized page navigator, cached resume and writing window',flush=True);b.close()

"""Actual writing window line motion, adaptive geometry, boundary and durable ink."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import functools,http.server,threading,os,json,math
root=Path(__file__).resolve().parent.parent
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root/'web')));threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
ready="document.querySelector('#pageFrame').dataset.pageReady==='true'&&document.querySelector('#pageLoading').hidden"
size=[(1080,2344),(393,852),(1440,900),(844,390),(1080,2344)]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox']);
 for index,(width,height) in enumerate(size):
  c=b.new_context(viewport={'width':width,'height':height},device_scale_factor=2 if index in [1,3] else 1);c.add_init_script("localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}));")
  page=c.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newNotebook').onclick)")
  page.locator('#newNotebook').click();page.get_by_label('Name',exact=True).fill('Landscape writing geometry');page.locator('.paper-custom summary').click();page.get_by_label('Paper size').select_option('Letter' if index<4 else 'custom');page.get_by_label('Orientation').select_option('Landscape');
  if index==4:
   page.get_by_label('Width (mm)').fill(str(900/2.834645669));page.get_by_label('Height (mm)').fill(str(300/2.834645669))
  page.get_by_label('Line or dot spacing (mm)').fill(str(20/2.834645669));page.get_by_role('button',name='Create',exact=True).click();page.wait_for_function(ready)
  row=page.evaluate("""async()=>{const {Library}=await import('/src/library.js');const l=await new Library().open();try{const d=(await l.list()).find(d=>d.title==='Landscape writing geometry');return {id:d.id,page:d.pages[0].id,paper:d.pages[0].paper}}finally{l.db.close()}}""");assert abs(row['paper']['width']-(792 if index<4 else 900))<.1 and abs(row['paper']['height']-(612 if index<4 else 300))<.1
  page.locator('#docActions').click();page.get_by_role('button',name='Continuous pages').click();page.wait_for_function(ready+"&&document.querySelector('#pageArea').classList.contains('continuous-mode')")
  page.locator('#fit').click();page.wait_for_function(ready);prior=page.locator('#pageFrame').bounding_box()
  page.locator('#docActions').click();page.get_by_role('button',name='Writing window',exact=True).click();page.wait_for_function(ready+"&&!document.querySelector('#writingWindow').hidden")
  def geom():return page.evaluate("""()=>{const a=document.querySelector('#pageArea'),c=document.querySelector('#inkCanvas'),p=document.querySelector('#pageFrame');return {area:[a.clientWidth,a.clientHeight,a.scrollWidth,a.scrollHeight],canvas:[c.width,c.height],css:[p.clientWidth,p.clientHeight],scroll:[a.scrollLeft,a.scrollTop],previous:document.querySelector('#writingPrev').disabled,next:document.querySelector('#writingNext').disabled,ready:p.dataset.pageReady}}""")
  before=geom();assert before['scroll'][1]==0 and before['previous'] and not before['next'],before;assert max(before['canvas'])<=3200
  expected=row['paper']['spacing']*before['css'][1]/row['paper']['height'];assert before['area'][3]-before['area'][1]>=min(expected*1.8,expected+1),before
  page.locator('#writingNext').click();page.wait_for_function("document.querySelector('#pageArea').scrollTop>0");g=geom();assert abs(g['scroll'][1]-expected)<=2,(g,expected);assert not g['previous']
  # Genuine pointer, on visible part of exact page after line navigation.
  page.locator('#pen').click();r=page.locator('#inkCanvas').bounding_box();a=page.locator('#pageArea').bounding_box();x=max(r['x']+2,a['x']+50);y=max(r['y']+2,a['y']+max(5,min(65,a['height']/3)));dx=12;dy=6
  assert x+dx<min(r['x']+r['width'],a['x']+a['width']) and y+dy<min(r['y']+r['height'],a['y']+a['height']),(r,a,x,y)
  assert page.evaluate('p=>document.elementFromPoint(p[0],p[1])?.id==="inkCanvas"',[x,y]),(r,a,x,y)
  page.evaluate("""()=>{window.pointerProof=null;window.addEventListener('pointerdown',e=>{window.pointerProof={trusted:e.isTrusted,captured:document.querySelector('#inkCanvas').hasPointerCapture(e.pointerId),target:e.target.id}},{once:true})}""")
  page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+dx,y+dy,steps=6);page.mouse.up()
  page.wait_for_function("""async row=>{const {InkStore}=await import('/src/ink.js');const i=await InkStore.open();try{return (await i.getPage(row.id,row.page)).length===1}finally{i.close()}}""",arg=row)
  stroke=page.evaluate("""async row=>{const {InkStore}=await import('/src/ink.js');const i=await InkStore.open();try{return (await i.getPage(row.id,row.page))[0]}finally{i.close()}}""",row)
  assert page.evaluate('window.pointerProof')=={'trusted':True,'captured':True,'target':'inkCanvas'}
  assert abs(stroke['points'][0]['x']-(x-r['x'])/r['width'])<.005 and abs(stroke['points'][0]['y']-(y-r['y'])/r['height'])<.005,(stroke,r,x,y)
  # Adaptive scaling must not make the same nominal pen geometrically thinner.
  actual_width=page.locator('#width').evaluate('e=>+e.value');expected_width=actual_width/(min(row['paper']['width'],row['paper']['height'])*max(100,before['area'][0]-30)/row['paper']['width']);assert abs(stroke['width']-expected_width)<.00001,(stroke['width'],expected_width)
  page.wait_for_function(ready);page.locator('#writingPrev').click();page.wait_for_function("document.querySelector('#pageArea').scrollTop<=.5&&document.querySelector('#writingPrev').disabled")
  # Real boundary disabled only when exhausted. Do not manufacture extra page
  # scroll; actual scroll to lower edge followed by previous and next.
  page.evaluate("document.querySelector('#pageArea').scrollTop=document.querySelector('#pageArea').scrollHeight")
  page.wait_for_function("document.querySelector('#writingNext').disabled");end=geom();assert end['scroll'][1]>0 and not end['previous']
  page.locator('#writingPrev').click();page.wait_for_function("!document.querySelector('#writingNext').disabled");assert geom()['scroll'][1]<end['scroll'][1]
  page.locator('#writingNext').click();page.wait_for_function("document.querySelector('#writingNext').disabled")
  page.locator('#writingDone').click();page.wait_for_function(ready+"&&document.querySelector('#pageArea').classList.contains('continuous-mode')&&document.querySelector('#writingWindow').hidden")
  final=page.locator('#pageFrame').bounding_box();assert abs(prior['width']-final['width'])<=2 and abs(prior['height']-final['height'])<=2,(prior,final)
  assert page.evaluate("""async row=>{const {InkStore}=await import('/src/ink.js');const i=await InkStore.open();try{return (await i.getPage(row.id,row.page)).length===1}finally{i.close()}}""",row)
  assert not errors,errors;print(json.dumps({'viewport':[width,height],'canvas':before['canvas'],'scrollable':before['area'][3]-before['area'][1],'lineStep':g['scroll'][1],'normalizedInk':True,'originalZoomRestored':True,'boundary':True}),flush=True);c.close()
 b.close()
print('PASS responsive physical writing lines, capped raster, trusted normalized ink, prior zoom and boundaries',flush=True)

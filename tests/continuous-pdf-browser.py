"""Actual 300-page mixed-orientation vector PDF on desktop + phone, bounded previews and exact page ink."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
from reportlab.pdfgen import canvas
import functools,http.server,threading,time,os
root=Path(__file__).resolve().parent.parent
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root/'web')));threading.Thread(target=s.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{s.server_address[1]}/'
ready="document.querySelector('#pageFrame').dataset.pageReady==='true'&&document.querySelector('#pageLoading').hidden"
with TemporaryDirectory() as d,sync_playwright() as p:
 path=Path(d)/'Mixed lecture.pdf';c=canvas.Canvas(str(path),pagesize=(595,842))
 for n in range(1,301):
  dim=(842,595) if n%3==0 else (595,842);c.setPageSize(dim);c.setFillColorRGB(.91,.92,.95);c.rect(0,0,*dim,fill=1,stroke=0);c.setFillColorRGB(.1,.15,.25);c.setFont('Helvetica',15);c.drawString(35,dim[1]-60,f'Lecture page {n}');c.showPage()
 c.save()
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/tmp/chromium'),args=['--no-sandbox'])
 for vp in [{'width':1280,'height':900},{'width':393,'height':852}]:
  ctx=b.new_context(viewport=vp,is_mobile=vp['width']<500,has_touch=vp['width']<500,device_scale_factor=2 if vp['width']<500 else 1);q=ctx.new_page();errors=[];q.on('pageerror',lambda e:errors.append(str(e)));q.goto(base);q.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)")
  q.locator('#pdfInput').set_input_files(str(path));q.wait_for_function(ready+"&&document.querySelector('#pageLabel').textContent==='1 / 300'")
  q.locator('#docActions').click();q.get_by_role('button',name='Continuous pages',exact=True).click();q.wait_for_function(ready+"&&document.querySelector('#pageArea').classList.contains('continuous-mode')")
  def jump(n):
   q.locator('#pageLabel').click();q.get_by_label('Page number').fill(str(n));q.get_by_role('button',name='Go',exact=True).click();q.wait_for_function(ready+f"&&document.querySelector('#pageLabel').textContent==='{n} / 300'")
   assert q.locator('.continuous-preview').count()<=8
  for n in [3,151,299,300,1,150]:
   jump(n);r=q.locator('#inkCanvas').bounding_box();assert (r['width']>r['height'])==(n%3==0),(n,r)
  # Draw exactly once via real pointer in viewport. No preactivated stale PDF page.
  a=q.locator('#pageArea').bounding_box();r=q.locator('#inkCanvas').bounding_box();x=r['x']+r['width']*.4;y=max(a['y']+25,r['y']+25)
  assert q.evaluate('([x,y])=>document.elementFromPoint(x,y)?.id==="inkCanvas"',[x,y])
  q.mouse.move(x,y);q.mouse.down();q.mouse.move(x+18,y+16,steps=6);q.mouse.up()
  q.wait_for_function("""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),{inkDocumentId}=await import('/src/sync.js');const l=await new Library().open(),i=await InkStore.open();try{const d=(await l.list())[0];return (await i.getPage(inkDocumentId(d),'pdf-150')).length===1&&(await i.getPage(inkDocumentId(d),'pdf-149')).length===0}finally{l.db.close();i.close()}}""")
  if vp['width']<500:
   cdp=ctx.new_cdp_session(q);r=q.locator('#inkCanvas').bounding_box();a=q.locator('#pageArea').bounding_box();x=r['x']+r['width']*.5;y=max(r['y']+50,a['y']+80)
   def send(t,pts):cdp.send('Input.dispatchTouchEvent',{'type':t,'touchPoints':[{'x':x,'y':y,'id':i} for i,x,y in pts]})
   send('touchStart',[(1,x-20,y),(2,x+20,y)]);send('touchMove',[(1,x-35,y),(2,x+35,y)]);send('touchEnd',[]);q.wait_for_function(ready+f"&&document.querySelector('#inkCanvas').getBoundingClientRect().width>{r['width']*1.4}")
  # Offline page read and resume.
  ctx.set_offline(True);jump(300);ctx.set_offline(False);q.reload();q.wait_for_function(ready+"&&document.querySelector('#pageLabel').textContent==='300 / 300'&&document.querySelector('#pageArea').classList.contains('continuous-mode')")
  assert q.locator('.continuous-preview').count()<=8 and not errors,errors
  print('PASS actual continuous PDF',vp,'mixed geometry, exact ink, offline/cached jump, bounded preview',flush=True);ctx.close()
 b.close()

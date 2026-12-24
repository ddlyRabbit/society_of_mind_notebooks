"""Actual browser user flow: Quick Note, image/PDF template, reuse, ink/text, export; offline phone."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
from PIL import Image
from reportlab.pdfgen import canvas
import functools,http.server,threading,os,fitz,time
root=Path(__file__).resolve().parent.parent
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
ready="document.querySelector('#pageFrame').dataset.pageReady==='true'&&document.querySelector('#pageLoading').hidden"
with TemporaryDirectory() as directory,sync_playwright() as p:
 img=Path(directory)/'paper.png';image=Image.new('RGB',(400,300),'#b8d7f3');image.save(img)
 pdf=Path(directory)/'paper.pdf';c=canvas.Canvas(str(pdf),pagesize=(612,792));c.setFillColorRGB(.95,.90,.78);c.rect(0,0,612,792,fill=1,stroke=0);c.setFillColorRGB(0,0,0);c.drawString(40,740,'Synthetic paper');c.showPage();c.setFillColorRGB(0,1,0);c.rect(0,0,612,792,fill=1,stroke=0);c.showPage();c.save()
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/tmp/chromium'),args=['--no-sandbox']);ctx=b.new_context(viewport={'width':1280,'height':900},accept_downloads=True);pg=ctx.new_page();errors=[];pg.on('pageerror',lambda e:errors.append(str(e)));pg.on('console',lambda m:print('console',m.type,m.text,flush=True) if m.type=='error' else None);pg.goto(base);pg.wait_for_function("Boolean(document.querySelector('#quickNote')?.onclick)")
 pg.get_by_role('button',name='Quick note',exact=True).click();pg.wait_for_function(ready+"&&document.querySelector('#docName').textContent.startsWith('Quick note')")
 def docs():return pg.evaluate("""async()=>{const {Library}=await import('/src/library.js');const l=await new Library().open();try{return await l.list()}finally{l.db.close()}}""")
 target=docs()[0];assert target['type']=='notebook' and len(target['pages'])==1
 # one deliberate click creates one notebook; no automatic boot create.
 pg.reload();pg.wait_for_function(ready);assert len(docs())==1
 def paper_file(file,name):
  pg.locator('#paperStyle').click();pg.get_by_role('button',name='Use PDF or image as paper…').click();pg.get_by_label('Template PDF or image').set_input_files(str(file));pg.get_by_label('Save as reusable template (optional)').fill(name);pg.get_by_role('button',name='Apply template').click();pg.wait_for_function(ready+"&&document.querySelector('#toast').textContent.includes('template applied')")
 paper_file(img,'Blue landscape')
 d=docs()[0];obj=d['objects'][0];assert obj['paperBackground'] and d['pages'][0]['paper']['backgroundId']==obj['id'] and d['pages'][0]['paper']['width']>d['pages'][0]['paper']['height']
 assert pg.evaluate("""()=>{const c=document.querySelector('#objectCanvas'),a=c.getContext('2d').getImageData(10,10,1,1).data;return a[2]>200&&a[0]<200&&a[3]===255}""")
 # Background never blocks typed text placement and is not selectable/movable.
 pg.locator('#insertText').click();pg.locator('.object-dialog textarea').fill('Text over private paper');pg.locator('.object-dialog').get_by_role('button',name='Insert',exact=True).click();pg.wait_for_function("""async id=>{const {Library}=await import('/src/library.js');const l=await new Library().open();try{return (await l.get(id)).objects.length===2}finally{l.db.close()}}""",arg=target['id']);pg.wait_for_function(ready)
 assert len(docs()[0]['objects'])==2
 # Actual new page inherits private background by content hash, not a shared mutable object.
 pg.locator('#addPage').click();pg.get_by_role('button',name='Add',exact=True).click();pg.wait_for_function(ready+"&&document.querySelector('#pageLabel').textContent==='2 / 2'")
 d=docs()[0];bg=[o for o in d['objects'] if o.get('paperBackground')];assert len(bg)==2 and bg[0]['assetHash']==bg[1]['assetHash'] and bg[0]['id']!=bg[1]['id']
 paper_file(pdf,'PDF paper');d=docs()[0];assert d['pages'][1]['paper']['width']==612 and d['pages'][1]['paper']['height']==792
 # Verify first-page beige appears, second green source page isn't used.
 pixel=pg.evaluate("Array.from(document.querySelector('#objectCanvas').getContext('2d').getImageData(5,5,1,1).data)");assert pixel[0]>220 and pixel[1]>210 and pixel[2]<220,pixel
 # New notebook chooser reuses named PDF paper from another private doc.
 pg.locator('#newNotebook').click();pg.get_by_label('Name',exact=True).fill('Reuse paper');pg.locator('.paper-custom summary').click();pg.get_by_label('Saved template').select_option('PDF paper');pg.get_by_role('button',name='Create',exact=True).click();pg.wait_for_function(ready+"&&document.querySelector('#docName').textContent==='Reuse paper'")
 new=next(x for x in docs() if x['title']=='Reuse paper');assert new['objects'][0]['paperBackground'] and new['pages'][0]['paper']['backgroundId']==new['objects'][0]['id']
 pg.locator('#exportPDF').click();pg.get_by_role('button',name='Prepare PDF',exact=True).click();pg.get_by_role('button',name='Save PDF',exact=True).wait_for(timeout=60000)
 with pg.expect_download() as dl:pg.get_by_role('button',name='Save PDF',exact=True).click()
 exported=fitz.open(str(dl.value.path()));assert exported.page_count==1 and abs(exported[0].rect.width-612)<1;pix=exported[0].get_pixmap(matrix=fitz.Matrix(.1,.1));assert pix.pixel(1,1)[0]>220;exported.close()
 pg.locator('#paperStyle').click();pg.get_by_role('button',name='Remove paper image').click();pg.wait_for_function(ready);assert not next(x for x in docs() if x['title']=='Reuse paper')['objects']
 print('PASS Quick Note, selected source PDF/image paper, locked placement, reuse, export and remove',flush=True)
 # Mobile local offline Quick Note with shell already loaded; no cloud connection needed.
 m=b.new_context(viewport={'width':393,'height':852},device_scale_factor=2,is_mobile=True,has_touch=True);q=m.new_page();q.on('pageerror',lambda e:errors.append(str(e)));q.goto(base);q.wait_for_function("Boolean(document.querySelector('#quickNote')?.onclick)");m.set_offline(True);q.locator('#quickNote').click();q.wait_for_function(ready+"&&document.querySelector('#docName').textContent.startsWith('Quick note')")
 assert q.evaluate("document.body.scrollWidth===innerWidth")
 # Mobile toolbar has continuation via More, desktop document options also remains.
 q.locator('#moreTools').click();q.get_by_role('button',name='Continuous pages',exact=True).click();q.wait_for_function(ready+"&&document.querySelector('#pageArea').classList.contains('continuous-mode')")
 m.set_offline(False);q.reload();q.wait_for_function(ready+"&&document.querySelector('#pageArea').classList.contains('continuous-mode')");assert not errors,errors
 print('PASS mobile offline explicit Quick Note and persistent view mode',flush=True);b.close()

"""Actual Chromium UI, verified local ranges, selectable interoperable PDF/scan export."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from PIL import Image,ImageDraw
import fitz, numpy as np, http.server,threading,functools,time,hashlib,os,io,json
root=Path(__file__).resolve().parent.parent
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
READY="document.querySelector('#pageFrame').dataset.pageReady==='true' && document.querySelector('#pageLoading').hidden"
def record(metric,**kw):print(json.dumps(dict(metric=metric,**kw)),flush=True)
def wait_page(page,n,total):page.wait_for_function(READY+f"&&document.querySelector('#pageLabel').textContent==='{n} / {total}'",timeout=120000)
def jump(page,n,total):
 page.locator('#pageLabel').click();page.get_by_label('Page number').fill(str(n));page.get_by_role('button',name='Go',exact=True).click();wait_page(page,n,total)
def export(page,current=False,selection=None,mode='flattened'):
 page.locator('#exportPDF').click()
 page.get_by_label('Format').select_option(mode)
 if selection is not None:
  page.locator('#dialogBody select').nth(0).select_option('selection')
  page.get_by_label('Page numbers or ranges').fill(selection)
 elif current:page.locator('#dialogBody select').nth(0).select_option('current')
 page.get_by_role('button',name='Prepare PDF',exact=True).click()
 page.get_by_role('button',name='Save PDF',exact=True).wait_for(timeout=180000)
 with page.expect_download(timeout=120000) as dl:page.get_by_role('button',name='Save PDF',exact=True).click()
 return Path(dl.value.path())
with TemporaryDirectory() as tmp,sync_playwright() as p:
 tmp=Path(tmp);browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox']);page=browser.new_page(viewport={'width':1280,'height':900},accept_downloads=True)
 errs=[];page.on('pageerror',lambda e:errs.append(str(e)));page.goto(base);page.wait_for_function("Boolean(document.querySelector('#scanDocument').onclick)")
 for total in (500,1000):
  f=tmp/f'vector-{total}.pdf';c=canvas.Canvas(str(f),pagesize=(595,842),pageCompression=1)
  for i in range(total):
   c.drawString(45,790,f'Unique vector page {i+1:04}');c.circle(300,400,100);c.showPage()
  c.save();h=hashlib.sha256(f.read_bytes()).hexdigest();t=time.monotonic();page.locator('#pdfInput').set_input_files(str(f));wait_page(page,1,total);cold=time.monotonic()-t;t=time.monotonic();jump(page,total,total);warm=time.monotonic()-t
  output=export(page,selection=f'1,{total}',mode='editable')
  with fitz.open(str(output)) as pdf:assert len(pdf)==2 and '0001' in pdf[0].get_text() and f'{total:04}' in pdf[-1].get_text()
  assert hashlib.sha256(f.read_bytes()).hexdigest()==h
  record('vector_selected',pages=total,bytes=f.stat().st_size,cold_s=round(cold,3),jump_s=round(warm,3),output_bytes=output.stat().st_size)
 # Actual scanned content, not an unreferenced dummy stream. 60 unique JPEGs.
 scanned=tmp/'scan-heavy.pdf';c=canvas.Canvas(str(scanned),pagesize=(595,842),pageCompression=1);rng=np.random.default_rng(21)
 for i in range(60):
  noise=rng.integers(0,256,(1500,1100,3),dtype=np.uint8);img=Image.fromarray(noise);d=ImageDraw.Draw(img);d.rectangle((10,10,400,100),fill='white');d.text((20,30),f'Photo {i+1}',fill='black');b=io.BytesIO();img.save(b,format='JPEG',quality=83);b.seek(0);c.drawImage(ImageReader(b),0,0,595,842);c.showPage()
 c.save();assert scanned.stat().st_size>32*1024*1024
 t=time.monotonic();page.locator('#pdfInput').set_input_files(str(scanned));wait_page(page,1,60);cold=time.monotonic()-t
 t=time.monotonic();jump(page,60,60);warm=time.monotonic()-t
 stats=page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{loadPdfFromLibrary,pdfReadStats}=await import('/src/reader.js');const l=await new Library().open();const d=(await l.list()).find(x=>x.title==='scan-heavy');const pdf=await loadPdfFromLibrary(l,d);try{const a=pdfReadStats(pdf);const pg=await pdf.getPage(31),vp=pg.getViewport({scale:.5}),c=document.createElement('canvas');c.width=vp.width;c.height=vp.height;await pg.render({canvasContext:c.getContext('2d'),viewport:vp}).promise;const b=pdfReadStats(pdf);return {a,b,id:d.id}}finally{await pdf.destroy();l.db.close()}}""")
 assert stats['a']['readBytes']<scanned.stat().st_size and stats['b']['cachedBytes']<=12*1024*1024,stats
 record('real_scanned_ranges',pages=60,bytes=scanned.stat().st_size,cold_s=round(cold,3),jump_s=round(warm,3),local_range=stats)
 # Corrupt one synthetic stored chunk and prove exact verified reader fails.
 result=page.evaluate("""async id=>{const {Library}=await import('/src/library.js');const l=await new Library().open();const source=await l.pdfByteSource(id);const db=l.db;const t=db.transaction('bytes','readwrite'),s=t.objectStore('bytes');const k=id+':part:0';const value=await new Promise((res,rej)=>{const q=s.get(k);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)});const bytes=new Uint8Array(value.bytes);bytes[100]^=255;s.put({id:k,bytes});await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=rej});try{await source.read(0,1000);return false}catch(e){return /integrity/.test(e.message)}finally{source.close();l.db.close()}}""",stats['id'])
 assert result
 # Scanner preview workflow: exact images with red/blue quadrants and crop.
 imgs=[]
 for n,color in enumerate(('red','blue','green')):
  image=Image.new('RGB',(600,900),color);d=ImageDraw.Draw(image);d.rectangle((0,0,119,899),fill='white');d.text((180,100),f'Page {n+1}',fill='black');f=tmp/f'photo{n+1}.png';image.save(f);imgs.append(str(f))
 page.locator('#scanDocument').click();page.get_by_label('Add page images').set_input_files(imgs);page.get_by_label('Preview page').wait_for(timeout=30000);page.get_by_label('Preview page').select_option('0');page.get_by_label('Crop left (%)').fill('20');page.get_by_label('Crop left (%)').press('Tab');page.get_by_label('Preview page').wait_for();page.get_by_role('button',name='Rotate 90°',exact=True).click();page.get_by_label('Preview page').wait_for()
 page.get_by_role('button',name='Move later',exact=True).click();page.get_by_label('Preview page').wait_for();page.get_by_label('Preview page').select_option('2');page.get_by_role('button',name='Remove page',exact=True).click();page.get_by_label('Preview page').wait_for();page.get_by_label('Document name').fill('Synthetic scan');page.get_by_role('button',name='Create PDF',exact=True).click();wait_page(page,1,2)
 output=export(page)
 with fitz.open(str(output)) as doc:
  assert len(doc)==2
  colors=[]
  for pg in doc:
   pix=pg.get_pixmap(matrix=fitz.Matrix(.2,.2));colors.append(pix.pixel(pix.width//2,pix.height//2))
  assert colors[0][2]>200 and colors[0][0]<40 and colors[1][0]>200 and colors[1][2]<40,colors
  assert doc[1].rect.width>doc[1].rect.height
 record('scanner_export',page_count=2,ordered_center_pixels=colors,rotated=True,output_bytes=output.stat().st_size)
 assert not errs,errs
 browser.close()
record('PASS')

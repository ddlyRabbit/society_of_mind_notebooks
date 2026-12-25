from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
import functools,http.server,threading,time,json,statistics,random,math,os,hashlib
root=Path(os.environ.get('QA_NOTEBOOK_ROOT',str(Path(__file__).resolve().parent.parent)))
out=Path(__file__).resolve().parent

def rec(name, **k):print(json.dumps(dict(metric=name,**k)),flush=True)
def stat(name,values,**extra):rec(name,n=len(values),median_ms=round(statistics.median(values),2),p95_ms=round(sorted(values)[math.ceil(len(values)*.95)-1],2),max_ms=round(max(values),2),**extra)
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
start=lambda:time.perf_counter()
ms=lambda t:(time.perf_counter()-t)*1000
READY="document.querySelector('#pageFrame').dataset.pageReady==='true'&&document.querySelector('#pageLoading').hidden"
with TemporaryDirectory() as d, sync_playwright() as p:
 path=Path(d)/'Engineering synthetic textbook.pdf';c=canvas.Canvas(str(path),pagesize=A4,pageCompression=1,invariant=1)
 for page_i in range(1,301):
  c.setFont('Helvetica-Bold',18);c.drawString(45,790,f'Engineering lecture {page_i}')
  c.setFont('Helvetica',9)
  for line in range(37):c.drawString(45,760-line*14,f'Section {page_i}.{line+1}: sample system dynamics, matrix transform, sensor measurements and validation.')
  c.setStrokeColorRGB(.3,.4,.6)
  for j in range(30):
   a=j/29*math.pi*2;c.line(300+45*math.cos(a),115+45*math.sin(a),300+65*math.cos(a+.2),115+65*math.sin(a+.2))
  c.rect(50,60,200,95);c.showPage()
 c.save();pdf_hash=hashlib.sha256(path.read_bytes()).hexdigest();rec('fixture',pages=300,pdf_bytes=path.stat().st_size,vector=True,sha256=pdf_hash)
 browser=p.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox'])
 rec('runtime',version=browser.version,cpus=os.cpu_count(),kernel=os.uname().release)
 cold=[]
 for i in range(5):
  ctx=browser.new_context(viewport={'width':1280,'height':900});page=ctx.new_page();t=start();page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)");cold.append(ms(t));ctx.close()
 stat('cold_shell_to_ready',cold)
 ctx=browser.new_context(viewport={'width':1280,'height':900},accept_downloads=True);page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(base)
 page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)")
 page.locator('#newNotebook').click();page.get_by_label('Name').fill('Engineering benchmark');t=start();page.get_by_role('button',name='Create',exact=True).click();page.wait_for_function(READY);rec('notebook_create_ms',ms=round(ms(t),2))
 t=start();page.locator('#insertText').click();page.locator('.object-dialog textarea').fill('Synthetic typed note with data matrix.\nSecond line.');page.locator('.object-dialog').get_by_role('button',name='Insert',exact=True).click();page.locator('.object-dialog').wait_for(state='hidden');page.wait_for_function("document.querySelector('#objectCanvas').getContext('2d').getImageData(0,0,document.querySelector('#objectCanvas').width,document.querySelector('#objectCanvas').height).data.some((v,i)=>i%4===3&&v>0)");rec('typed_text_insert_ms',ms=round(ms(t),2))
 t=start();page.locator('#pdfInput').set_input_files(str(path));page.wait_for_function(READY+"&&document.querySelector('#pageLabel').textContent==='1 / 300'&&document.querySelector('#docSub').textContent.includes('PDF')",timeout=60000);rec('pdf300_import_to_ready_ms',ms=round(ms(t),2))
 # Seed realistic durable vector strokes using actual store, not fake IDB. 50 per page, 20 points; heavy page 735.
 t=start();seed=page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),{inkDocumentId}=await import('/src/sync.js');const l=await new Library().open(),i=await InkStore.open();try{const d=(await l.list()).find(x=>x.type==='pdf'),doc=inkDocumentId(d);window.bench={doc,docId:d.id};for(const [idx,pg] of d.pages.entries()){const count=idx===0?735:50;const ops=[];for(let n=0;n<count;n++){const id=crypto.randomUUID(),x=.1+n%25*.027,y=.1+Math.floor(n/25)%28*.027;ops.push({id,doc,page:pg.id,time:Date.now()+n,kind:'add',stroke:{id,tool:'pen',color:'#123456',width:.003,points:Array.from({length:20},(_,j)=>({x:x+j*.0015,y:y+Math.sin(j*.45)*.003,pressure:.2+(j%10)*.06}))}})}await i.mergeRemote(doc,pg.id,ops);}window.count=async pg=>{const k=await InkStore.open();try{return (await k.getPage(doc,'pdf-'+pg)).length}finally{k.close()}};return {pages:d.pages.length,marks:735+299*50,doc};}finally{l.db.close();i.close();}}""");rec('browser_durable_seed',ms=round(ms(t),2),pages=seed['pages'],marks=seed['marks'])
 # Reopen using actual library to force complete render from IDB; avoid blind fixed waits.
 t=start();page.reload();page.wait_for_function(READY+"&&document.querySelector('#pageLabel').textContent==='1 / 300'");rec('heavy_pdf_reload_ready_ms',ms=round(ms(t),2))
 # Need helper after reload.
 page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),{inkDocumentId}=await import('/src/sync.js');const l=await new Library().open(),d=(await l.list()).find(x=>x.type==='pdf');l.db.close();window.count=async pg=>{const k=await InkStore.open();try{return (await k.getPage(inkDocumentId(d),'pdf-'+pg)).length}finally{k.close()}}}""")
 assert page.evaluate('window.count(1)')==735
 # Trusted UI pointer -> durable count; actual CDP timing includes tool overhead and not physical latency.
 rect=page.locator('#inkCanvas').bounding_box();times=[]
 for n in range(25):
  x=rect['x']+rect['width']*(.15+(n%5)*.12);y=rect['y']+rect['height']*(.2+(n//5)*.10)
  assert page.evaluate('([x,y])=>document.elementFromPoint(x,y)?.id==="inkCanvas"',[x,y])
  page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+20,y+12,steps=6);t=start();page.mouse.up();page.wait_for_function('async n=>await window.count(1)===n',arg=736+n,timeout=5000);times.append(ms(t))
 stat('heavy_page_pointer_up_to_durable',times,initial_marks=735,final_marks=760)
 def jump(n):
  page.locator('#pageLabel').click();page.get_by_label('Page number').fill(str(n));t=start();page.get_by_role('button',name='Go',exact=True).click();page.wait_for_function(READY+f"&&document.querySelector('#pageLabel').textContent==='{n} / 300'");assert page.evaluate('n=>window.count(n)',n)==(760 if n==1 else 50);return ms(t)
 times=[jump(n) for n in [300,150,250,37,210,5,199,73,88,1]]
 stat('annotated_pdf_random_jump',times)
 # offline local cached PDF page/journal, then reconnect and restart.
 ctx.set_offline(True);rec('offline_jump_ms',ms=round(jump(137),2));rect=page.locator('#inkCanvas').bounding_box();x=rect['x']+rect['width']*.4;y=rect['y']+rect['height']*.4
 page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+20,y+15,steps=5);page.mouse.up();page.wait_for_function('async()=>await window.count(137)===51');ctx.set_offline(False);t=start();page.reload();page.wait_for_function(READY+"&&document.querySelector('#pageLabel').textContent==='137 / 300'");rec('offline_write_reconnect_restart_ms',ms=round(ms(t),2))
 # Actual full PDF export, verifying original unchanged and 300 pages in output.
 import fitz,shutil,psutil
 for trial in range(int(os.getenv("QA_TRIALS","3"))):
  rss=[];stop=threading.Event()
  def sample():
   proc=psutil.Process()
   while not stop.wait(.05):
    try:rss.append(sum(x.memory_info().rss for x in proc.children(recursive=True) if 'chromium' in x.name()))
    except (psutil.NoSuchProcess,psutil.AccessDenied):pass
  monitor=threading.Thread(target=sample,daemon=True);monitor.start();t=start()
  mode=os.environ.get('QA_PDF_EXPORT_MODE','flattened')
  if mode=='baseline':
   with page.expect_download(timeout=180000) as download:page.locator('#exportPDF').click()
  else:
   page.locator('#exportPDF').click();page.get_by_label('Format').select_option(mode);page.get_by_role('button',name='Prepare PDF',exact=True).click();page.get_by_role('button',name='Save PDF',exact=True).wait_for(timeout=180000);rec('pdf300_prepare',mode=mode,ms=round(ms(t),2))
   with page.expect_download(timeout=180000) as download:page.get_by_role('button',name='Save PDF',exact=True).click()
  exported=Path(download.value.path());with_time=ms(t);stop.set();monitor.join(timeout=1);rec('chromium_aggregate_rss',trial=trial+1,samples=len(rss),min_mib=round(min(rss)/1048576,2) if rss else None,peak_mib=round(max(rss)/1048576,2) if rss else None);doc=fitz.open(str(exported));assert len(doc)==300;assert 'Engineering lecture 300' in doc[-1].get_text();rec('interop',mode=mode,first_page_annotations=sum(1 for _ in doc[0].annots() or []),first_page_vector_drawings=len(doc[0].get_drawings()));doc.close()
  assert hashlib.sha256(path.read_bytes()).hexdigest()==pdf_hash
  rec('pdf300_full_export',trial=trial+1,ms=round(with_time,2),export_bytes=exported.stat().st_size,orig_unchanged=True)
  if trial==0 and os.getenv('QA_PDF_OUTPUT'):shutil.copyfile(exported,os.environ['QA_PDF_OUTPUT'])
 assert not errors,errors
 browser.close()
rec('PASS')

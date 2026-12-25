"""Actual Export all UI with synthetic local notebook/PDF/audio and real ZIP/PDF verification."""
import os,functools,http.server,threading,json,zipfile,io,hashlib,base64
from pathlib import Path
from playwright.sync_api import sync_playwright
import fitz
root=Path(__file__).resolve().parent.parent/'web'
class Handler(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
 def copyfile(self,source,out):
  try:super().copyfile(source,out)
  except (BrokenPipeError,ConnectionResetError):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_address[1]}/'
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for mobile in [False,True]:
  ctx=browser.new_context(viewport={'width':393,'height':852} if mobile else {'width':1280,'height':920},is_mobile=mobile,has_touch=mobile,color_scheme='dark' if mobile else 'light',accept_downloads=True)
  ctx.add_init_script("localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0})); Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true});")
  ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
  page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(url)
  page.wait_for_function("Boolean(document.querySelector('#exportAll')?.onclick)")
  # Synthetic local fixture written by the real model. No provider/account network.
  fixture=page.evaluate("""async()=>{const {Library,sha256}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),{inkDocumentId}=await import('/src/sync.js'),{PDFDocument}=await import('/vendor/pdf-lib.mjs'),{MeetingStorage}=await import('/src/meeting-storage.js'),{scopeHash}=await import('/src/meeting-model.js'),{DEFAULT_SECTION}=await import('/src/section-model.js');const l=await new Library().open(),ink=await InkStore.open(),f=await l.changeFolder(null,'create',{name:'Research'}),g=await l.changeFolder(null,'create',{name:'Other'});let a=await l.createNotebook('Duplicate','ruled',{initialSectionType:'meeting',sectionTitle:'Meeting'}),b=await l.createNotebook('duplicate','blank'),c=await l.createNotebook('Free','grid');await l.setDocumentFolder(a.id,f.id,{binding:null,lockTokens:[]});await l.setDocumentFolder(b.id,f.id,{binding:null,lockTokens:[]});const pdf=await PDFDocument.create();pdf.addPage([400,400]).drawText('Original source',{x:20,y:350,size:20});const raw=await pdf.save();let d=await l.importPdf('Source.pdf',raw);d=await l.update(d.id,{pages:[{id:'pdf-1',template:'blank'}]});await l.setDocumentFolder(d.id,g.id,{binding:null,lockTokens:[]});const stroke={tool:'pen',color:'#202020',width:.004,points:[{x:.2,y:.3,pressure:.5},{x:.4,y:.4,pressure:.7}]};await ink.addStroke(inkDocumentId(d),d.pages[0].id,stroke);await ink.addStroke(inkDocumentId(a),a.pages[0].id,stroke);
  const cv=document.createElement('canvas');cv.width=8;cv.height=8;cv.getContext('2d').fillRect(0,0,8,8);const image=new Uint8Array(await (await new Promise(r=>cv.toBlob(r,'image/png'))).arrayBuffer());await l.addObject(b.id,b.pages[0].id,{kind:'image',x:.1,y:.1,w:.2,h:.2,assetHash:await sha256(image),assetSize:image.length,mime:'image/png',pixelWidth:8,pixelHeight:8,name:'fixture.png'},{bytes:image});
  const wave=new Uint8Array(32044),v=new DataView(wave.buffer);for(const [p,t] of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']])wave.set(new TextEncoder().encode(t),p);v.setUint32(4,32036,true);v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);v.setUint32(40,32000,true);const recordingId='fixture-audio',rec={recordingId,index:0,startMs:0,durationMs:1000,mime:'audio/wav',size:wave.length,sha256:await sha256(wave)},auth={binding:null,lockTokens:[]};a=await l.putSectionRecord(a.id,DEFAULT_SECTION,'meetingSessions',recordingId,{recordingId,state:'stopped',elapsedMs:1000,deviceKey:'fixture'},auth);a=await l.putSectionRecord(a.id,DEFAULT_SECTION,'meetingChunks',recordingId+'-0',rec,auth);await new MeetingStorage().put(await scopeHash({docId:a.id,sectionId:DEFAULT_SECTION,binding:null}),recordingId,rec,wave);
  const result={originalHash:await sha256(raw),mediaHash:await sha256(image),audioHash:rec.sha256,ids:[a.id,b.id,c.id,d.id]};l.db.close();ink.close();return result;}""")
  page.reload();page.wait_for_function("Boolean(document.querySelector('#exportAll')?.onclick)&&document.querySelector('#pageFrame').dataset.pageReady==='true'")
  if not page.locator('#exportAll').is_visible():page.locator('#libraryToggle').click()
  page.locator('#exportAll').click();page.get_by_role('heading',name='Export all',exact=True).wait_for()
  text=page.locator('#dialogBody').inner_text();assert '4 active' in text and 'Safe free-space reserve' in text and 'Hard maximum' in text,text
  downloads=[];page.on('download',lambda d:downloads.append(d));page.get_by_role('button',name='Save all as ZIP',exact=True).click()
  for _ in range(600):
   if downloads:break
   if page.locator('#dialogTitle').inner_text()=='Backup not saved':raise AssertionError(page.locator('#dialogBody').inner_text())
   page.wait_for_timeout(100)
  assert downloads,page.locator('#dialogBody').inner_text()
  data=Path(downloads[0].path()).read_bytes()
  with zipfile.ZipFile(io.BytesIO(data)) as z:
   assert z.testzip() is None
   m=json.loads(z.read('manifest.json'));assert len(m['documents'])==4
   names=z.namelist();assert len(names)==10 and len({n.casefold() for n in names})==10,names
   assert sum(n.startswith('Research/') for n in names)==4 and sum(n.startswith('Other/') for n in names)==3 and sum(n.startswith('Unfiled/') for n in names)==2,names
   for doc in m['documents']:
    for e in doc['entries']:
     raw=z.read(e['path']);assert len(raw)==e['size'] and hashlib.sha256(raw).hexdigest()==e['sha256']
     if e['kind']=='original':assert e['sha256']==fixture['originalHash']
     if e['kind']=='readable':
      pdf=fitz.open(stream=raw,filetype='pdf');assert len(pdf)>=1
      if doc['type']=='pdf':assert 'Original source' in pdf[0].get_text()
      pdf.close()
     if e['kind']=='editable':
      with zipfile.ZipFile(io.BytesIO(raw)) as nested:
       assert nested.testzip() is None
       desc=json.loads(nested.read('manifest.json'))
       if doc['title']=='Duplicate':assert any(x['sha256']==fixture['audioHash'] for x in desc['entries'])
       if doc['title']=='duplicate':assert any(x['sha256']==fixture['mediaHash'] for x in desc['entries'])
       if doc['type']=='pdf':assert hashlib.sha256(nested.read('pdf/original.pdf')).hexdigest()==fixture['originalHash']
      restored=page.evaluate("""async s=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),{importEditableArchive}=await import('/src/editable-archive.js');const l=await new Library().open(),ink=await InkStore.open();const d=await importEditableArchive(new Blob([Uint8Array.from(atob(s),c=>c.charCodeAt(0))]),{library:l,ink});return {title:d.title,type:d.type,pages:d.pages.length};}""",base64.b64encode(raw).decode())
      assert restored['type']==doc['type'] and restored['title']==doc['title']
  print('PASS actual '+('mobile' if mobile else 'desktop')+' export all ZIP, folders/collision/unfiled, original and annotated PDF, media/audio bytes, per-entry SHA, editable restore',len(data),flush=True)
  assert not errors,errors
  ctx.close()
 browser.close()
server.shutdown()

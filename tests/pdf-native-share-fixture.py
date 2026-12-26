"""Browser exercising the real scanner/share UI with a synthetic native bridge—not hardware."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
import fitz,base64,hashlib,json,http.server,functools,threading,os
root=Path(__file__).resolve().parent.parent
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
with TemporaryDirectory() as tmp,sync_playwright() as p:
 f=Path(tmp)/'scan.pdf';doc=fitz.open()
 for i in range(3):pg=doc.new_page();pg.insert_text((45,65),'Native synthetic page '+str(i+1))
 doc.save(str(f));doc.close();encoded=base64.b64encode(f.read_bytes()).decode()
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox']);page=browser.new_page(viewport={'width':390,'height':844})
 page.add_init_script("("+"""source=>{const fixture=Uint8Array.from(atob(source),c=>c.charCodeAt(0)),transfers=new Map(),prepared=new Map();const n=window.testNative={events:[],result:'cancelled',shareResult:{presented:true},shared:null};window.Capacitor={Plugins:{WorkspaceNative:{
  getSecret:async()=>({value:null}),setSecret:async()=>({}),deleteSecret:async()=>({}),
  readChunk:async({token,offset,length})=>{if(token!=='scanner-fixture')throw Error('bad scanner token');n.events.push('read:'+offset);return {base64:btoa(String.fromCharCode(...fixture.subarray(offset,offset+length))),end:offset+length>=fixture.length};},
  releaseTransfer:async({token})=>{n.events.push('release:'+token);transfers.delete(token);},
  createTransfer:async({name,size})=>{const token='out-'+n.events.length;transfers.set(token,{name,size,value:new Uint8Array(size)});n.events.push('create:'+name);return {token};},
  writeChunk:async({token,offset,base64})=>{const t=transfers.get(token);if(!t)throw Error('unknown transfer');t.value.set(Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),offset);n.events.push('write:'+offset);},
  prepareTransferExport:async({token,name,mimeType,scope})=>{const t=transfers.get(token);if(!t||t.name!==name||mimeType!=='application/pdf'||!scope)throw Error('bad share transfer');const k='prepared-'+token;prepared.set(k,{t,name,mimeType,scope});return {token:k};},
  presentTransferExport:async({token,scope,mode})=>{const p=prepared.get(token);if(!p||p.scope!==scope||!['save','share'].includes(mode))throw Error('bad prepared transfer');n.events.push('chooser:'+mode);n.shared={name:p.name,mimeType:p.mimeType,mode,data:btoa(String.fromCharCode(...p.t.value))};return n.shareResult;},
  discardTransferExport:async({token,scope})=>{if(prepared.get(token)?.scope===scope)prepared.delete(token);},
 }}};window.notebooksDevice={scanDocument:async()=>{n.events.push('scan');if(n.result==='cancelled')return {cancelled:true};if(n.result==='unavailable')return {unavailable:true};return {token:'scanner-fixture',size:fixture.length,name:'Scan.pdf',pageCount:3,mimeType:'application/pdf'};}};}"""+")("+json.dumps(encoded)+")")
 page.goto(base);page.wait_for_function("Boolean(document.querySelector('#scanDocument').onclick)")
 page.locator('#scanDocument').click();page.get_by_role('button',name='Use document scanner').click();assert page.get_by_role('button',name='Use document scanner').is_visible()
 assert page.evaluate("window.testNative.events.join(',')")=='scan'
 page.evaluate("window.testNative.result='unavailable'");page.get_by_role('button',name='Use document scanner').click();page.get_by_label('Add page images').wait_for()
 page.evaluate("window.testNative.result='success'");page.get_by_role('button',name='Use document scanner').click();page.get_by_role('button',name='Save scan').wait_for()
 assert page.evaluate("window.testNative.events.includes('release:scanner-fixture')")
 count=page.evaluate("async()=>{const {Library}=await import('/src/library.js');const l=await new Library().open();try{return (await l.list()).length}finally{l.db.close()}}");assert count==0
 page.get_by_label('Document name').fill('Native fixture');page.get_by_role('button',name='Save scan').click();page.wait_for_function("document.querySelector('#pageFrame').dataset.pageReady==='true' && document.querySelector('#pageLabel').textContent==='1 / 3'")
 # Exact original bytes verified through actual library.
 assert page.evaluate("""async()=>{const {Library,sha256}=await import('/src/library.js');const l=await new Library().open();try{const d=(await l.list())[0];return await sha256(await l.bytes(d.id))}finally{l.db.close()}}""")==hashlib.sha256(f.read_bytes()).hexdigest()
 for mode in ('share','save'):
  page.locator('#exportPDF').click();page.get_by_role('button',name='Prepare PDF',exact=True).click();page.get_by_role('button',name='Share PDF' if mode=='share' else 'Save PDF',exact=True).wait_for()
  assert page.evaluate("window.testNative.events.filter(x=>x.startsWith('chooser:')).length")==('share','save').index(mode)
  page.get_by_role('button',name='Share PDF' if mode=='share' else 'Save PDF',exact=True).click();page.wait_for_function("!document.querySelector('#dialog').open")
  out=page.evaluate("window.testNative.shared");assert out['mode']==mode and out['mimeType']=='application/pdf'
  with fitz.open(stream=base64.b64decode(out['data']),filetype='pdf') as q:assert len(q)==3 and 'Native synthetic page 3' in q[-1].get_text()
  assert page.evaluate("window.testNative.events.at(-1).startsWith('release:out-')")
 # User cancellation and no actual external target.
 page.evaluate("window.testNative.shareResult={cancelled:true}");page.locator('#exportPDF').click();page.get_by_role('button',name='Prepare PDF',exact=True).click();page.get_by_role('button',name='Share PDF',exact=True).click();page.wait_for_function("!document.querySelector('#dialog').open");assert 'cancelled' in page.locator('#toast').text_content().lower()
 print('PASS native bridge fixture: cancelled/unavailable/captured, explicit save, unchanged verified original, PDF chooser Share/Save/CANCEL and bounded transfer release. No actual camera or email/WhatsApp.',flush=True);browser.close()

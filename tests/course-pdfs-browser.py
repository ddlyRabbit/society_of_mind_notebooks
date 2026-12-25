"""Actual embedded Learn and standalone Notebooks UIs, independent browser stores, private Drive fixture."""
import base64, functools, http.server, threading, os, time, json, hashlib
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
host="""<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><iframe id="editor" title="Notebook" src="/index.html?embed=1" style="width:100%;height:calc(100dvh - 20px)"></iframe><script>window.messages=[];window.account='A';addEventListener('message',e=>{if(e.source===document.querySelector('iframe').contentWindow&&e.origin===location.origin)messages.push(e.data)});window.send=(type,context)=>document.querySelector('iframe').contentWindow.postMessage({type,context},location.origin)</script>"""
fixture="""const account=()=>parent.account;
const req=async(action,path='',data=null)=>{const response=await fetch('/fixture-drive',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({account:account(),action,path,data})});if(!response.ok)throw Error('offline');return response.json();};
const b64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);};
const adapter={listConnections:async()=>account()?[{provider:'google',accountId:account()}]:[],listPrivate:async(p,prefix,options)=>{if(account()!==options.accountId)throw Error('account mismatch');return req('list',prefix);},readPrivate:async(p,path,options)=>{if(account()!==options.accountId)throw Error('account mismatch');const v=await req('read',path);if(account()!==options.accountId)throw Error('account mismatch');return v.data&&Uint8Array.from(atob(v.data),c=>c.charCodeAt(0));},uploadPrivate:async(p,path,bytes,options)=>{if(account()!==options.accountId)throw Error('account mismatch');return req('write',path,b64(bytes));},disconnect:async()=>{parent.account=null;}};export const studyDriveAdapter=adapter;export const {listConnections,listPrivate,readPrivate,uploadPrivate,disconnect}=adapter;"""
files={};reads={};offline=False
def drive(route,request):
 global offline
 j=request.post_data_json;a=j['account'];path=j['path'];action=j['action'];bucket=files.setdefault(a,{})
 if offline:route.fulfill(status=503,body='offline');return
 if action=='list':out=[{'path':k,'hash':hashlib.sha256(v).hexdigest(),'size':len(v),'id':k} for k,v in bucket.items() if k.startswith(path)]
 elif action=='read':
  reads[(a,path)]=reads.get((a,path),0)+1;out={'data':base64.b64encode(bucket[path]).decode() if path in bucket else None}
 elif action=='write':
  b=base64.b64decode(j['data'])
  assert path not in bucket or bucket[path]==b,'immutable conflict'
  bucket[path]=b;out={'path':path,'hash':hashlib.sha256(b).hexdigest()}
 else:raise AssertionError(action)
 route.fulfill(json=out)
def init(ctx):
 ctx.add_init_script("window.account='A'")
 ctx.route(base+'host',lambda r:r.fulfill(body=host,content_type='text/html'))
 ctx.route(base+'src/host-cloud.js',lambda r:r.fulfill(body=fixture,content_type='text/javascript'))
 ctx.route(base+'src/cloud.js',lambda r:r.fulfill(body=fixture,content_type='text/javascript'))
 ctx.route(base+'fixture-drive',drive)
def wait_ready(locator):locator.locator('#pageFrame[data-page-ready="true"]').wait_for(timeout=15000)
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 mobile=os.getenv('NOTEBOOKS_MOBILE')=='1'
 viewport={'width':393,'height':852} if mobile else {'width':1200,'height':900}
 c1=browser.new_context(viewport=viewport,is_mobile=mobile,has_touch=mobile,accept_downloads=True);init(c1)
 learn=c1.new_page();errors=[];learn.on('pageerror',lambda e:errors.append(str(e)));learn.goto(base+'host')
 learn.wait_for_function("messages.some(m=>m.type==='som-notebooks:ready')")
 # Synthetic PDFs authored in actual pdf-lib; publish exactly the importer contract.
 refs=learn.evaluate('''async()=>{
 const {PDFDocument}=await import('/vendor/pdf-lib.mjs'),{sha256}=await import('/src/library.js'),{coursePdfRecord,canonicalCourseJSON}=await import('/src/course-pdfs.js'),{studyDriveAdapter:adapter}=await import('/src/host-cloud.js');
 const pdf=await PDFDocument.create();pdf.addPage().drawText('PRIVATE LECTURE ONE');pdf.addPage().drawText('PRIVATE LECTURE TWO');const bytes=await pdf.save(),hash=await sha256(bytes),r=await coursePdfRecord('A',{sha256:hash,size:bytes.length});
 const put=(path,data)=>adapter.uploadPrivate('google',path,data,{accountId:'A'});await put(r.originalPath,bytes);await put(r.eventPath,r.eventBytes);
 const make=async(courseTitle,title,id)=>{const authored={title:courseTitle,days:[{title:'Lesson'}]},assets=[{id,title,sha256:hash,size:bytes.length,kind:'pdf',pageCount:2}],courseHash=await sha256(new TextEncoder().encode(canonicalCourseJSON({authored,assets}))),m={schemaVersion:1,courseHash,courseId:'drive-'+courseHash.slice(0,32),courseTitle,authored,assets,course:{},quizPack:null};await put('courses/v1/'+courseHash+'/manifest.json',new TextEncoder().encode(JSON.stringify(m)));return {courseHash,assetId:id,page:2};};
 return {first:await make('Robotics Private','Lecture slides','slides'),second:await make('Second Course','Same slides alias','alias'),docId:r.docId,original:r.originalPath,hash};}''')
 learn.evaluate("r=>send('som-notebooks:open-pdf',r.first)",refs)
 learn.wait_for_function("messages.some(m=>m.type==='som-notebooks:pdf-opened')")
 f=learn.frame_locator('iframe');wait_ready(f);assert f.locator('#docName').inner_text()=='Lecture slides';assert f.locator('#pageLabel').inner_text()=='2 / 2'
 assert f.locator('#courseContext strong').inner_text()=='Robotics Private · Private course PDF';assert f.get_by_role('link',name='Course materials ↗').get_attribute('href').endswith('#/books')
 box=f.locator('#inkCanvas').bounding_box();assert box and box['height']>100
 learn.mouse.move(box['x']+box['width']*.3,box['y']+box['height']*.3);learn.mouse.down();learn.mouse.move(box['x']+box['width']*.5,box['y']+box['height']*.5,steps=8);learn.mouse.up()
 frame=learn.frames[-1]
 ink_count='''async id=>{const {InkStore}=await import('/src/ink.js'),{Library}=await import('/src/library.js'),{inkDocumentId}=await import('/src/sync.js');const d=await (await new Library().open()).get(id);return (await (await InkStore.open()).getPage(inkDocumentId(d),'pdf-2')).length;}'''
 frame.wait_for_function(ink_count,arg=refs['docId']);assert frame.evaluate(ink_count,refs['docId'])==1
 deadline=time.monotonic()+15
 while not any(k.startswith('i/'+refs['docId']+'/pdf-2/') for k in files['A']):
  assert time.monotonic()<deadline,'Learn ink failed to sync';learn.wait_for_timeout(100)
 # New browser context stands in for independent installed app's local storage.
 c2=browser.new_context(viewport=viewport,is_mobile=mobile,has_touch=mobile,accept_downloads=True);init(c2);notes=c2.new_page();notes.on('pageerror',lambda e:errors.append(str(e)));notes.goto(base+'index.html')
 # Stress actual first-run tour line wrapping; its optional panel may never cover a discovered document.
 notes.add_style_tag(content='.som-tour{min-height:min(290px,calc(100dvh - 28px))}')
 if mobile:notes.locator('#libraryToggle').click()
 alias=notes.get_by_role('button',name='Same slides alias',exact=False);alias.wait_for(timeout=20000)
 alias.scroll_into_view_if_needed()
 alias.evaluate("async e=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const b=e.getBoundingClientRect();if(![.15,.5,.85].every(x=>[.15,.5,.85].every(y=>document.elementFromPoint(b.x+b.width*x,b.y+b.height*y)?.closest('button')===e)))throw Error('Tour obscures library document action');}")
 alias.click();wait_ready(notes)
 assert notes.locator('#docName').inner_text()=='Same slides alias'
 notes.locator('#next').click();wait_ready(notes);assert notes.locator('#pageLabel').inner_text()=='2 / 2'
 assert notes.evaluate(ink_count,refs['docId'])==1
 assert notes.locator('#baseInkCanvas').evaluate("(c)=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0)")
 # Export the same canonical PDF; original bytes are untouched.
 notes.locator('#exportPDF').click();notes.get_by_role('button',name='Prepare PDF',exact=True).click();notes.get_by_role('button',name='Save PDF',exact=True).wait_for(timeout=60000)
 with notes.expect_download() as exported:notes.get_by_role('button',name='Save PDF',exact=True).click()
 assert Path(exported.value.path()).read_bytes().startswith(b'%PDF-')
 assert hashlib.sha256(files['A'][refs['original']]).hexdigest()==refs['hash']
 assert len([k for k in files['A'] if k.startswith('p/')])==1
 # Offline cached reopen cannot fetch another PDF or lose annotations.
 count=reads[('A',refs['original'])];offline=True
 notes.reload();wait_ready(notes);assert notes.locator('#docName').inner_text() in ('Lecture slides','Same slides alias');assert notes.evaluate(ink_count,refs['docId'])==1;assert reads[('A',refs['original'])]==count
 offline=False
 # An authoritative tombstone closes that course alias, but the other course
 # is still allowed to use exact same canonical PDF and ink.
 learn.evaluate("""async r=>{const {studyDriveAdapter}=await import('/src/host-cloud.js');await studyDriveAdapter.uploadPrivate('google','courses/v1/'+r.first.courseHash+'/removed.json',new TextEncoder().encode('{}'),{accountId:'A'});document.querySelector('iframe').contentWindow.dispatchEvent(new Event('online'));}""",refs)
 f.locator('#editor').wait_for(state='hidden',timeout=15000)
 learn.evaluate("r=>document.querySelector('iframe').contentWindow.postMessage({type:'som-notebooks:open-pdf',context:r.second,readOnly:true},location.origin)",refs)
 learn.wait_for_function("messages.filter(m=>m.type==='som-notebooks:pdf-opened').length===2");wait_ready(f);assert f.locator('#docName').inner_text()=='Same slides alias';assert frame.evaluate(ink_count,refs['docId'])==1
 assert f.locator('#penKind').is_disabled() and f.locator('#rename').is_disabled()
 f.locator('#exportPDF').click();f.get_by_role('button',name='Prepare PDF',exact=True).click();f.get_by_role('button',name='Save PDF',exact=True).wait_for(timeout=60000)
 with learn.expect_download() as expired_export:f.get_by_role('button',name='Save PDF',exact=True).click()
 assert Path(expired_export.value.path()).read_bytes().startswith(b'%PDF-')
 assert frame.evaluate(ink_count,refs['docId'])==1
 learn.evaluate("window.account='B';send('som-notebooks:clear')")
 f.locator('#editor').wait_for(state='hidden');assert f.locator('#documents').get_by_text('Same slides alias',exact=True).count()==0
 learn.evaluate("r=>send('som-notebooks:open-pdf',r.second)",refs)
 learn.wait_for_function("messages.at(-1)?.type==='som-notebooks:error'");assert not f.locator('#editor').is_visible()
 # Restore A, standalone eviction through actual document options.
 notes.evaluate("window.account='A';window.dispatchEvent(new Event('online'))");notes.wait_for_timeout(2500)
 if not notes.locator('#editor').is_visible():
  if mobile:notes.locator('#libraryToggle').click()
  notes.get_by_role('button',name='Same slides alias',exact=False).click();wait_ready(notes)
 notes.locator('#docActions').click();notes.get_by_role('button',name='Remove this device’s cached PDF').click();notes.locator('#editor').wait_for(state='hidden')
 assert notes.evaluate("""async id=>{const {Library}=await import('/src/library.js');return !(await (await new Library().open()).bytes(id));}""",refs['docId'])
 assert notes.evaluate(ink_count,refs['docId'])==1;assert len([k for k in files['A'] if k.startswith('p/')])==1
 # Errors generated by explicit offline fixture network failure are displayed
 # as sync status; uncaught page errors are a regression.
 assert not errors,errors
 print('PASS actual '+('mobile' if mobile else 'desktop')+' Learn/Notebooks shared private course PDF route, alias, persisted ink, unchanged original/export, offline/cache removal, tombstone, account isolation')
 browser.close()

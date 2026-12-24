"""Real 320px editor: local upload/unrelated/no-op sync never gates; actual visible changes and failure recovery do."""
import os,threading,http.server,functools,json
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 b=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 page=b.new_page(viewport={'width':320,'height':568},device_scale_factor=2);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(f'http://127.0.0.1:{server.server_address[1]}/')
 page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)")
 page.locator('#newNotebook').click();page.get_by_label('Name').fill('Visible sync fixture');page.get_by_role('button',name='Create',exact=True).click()
 ready=lambda:page.wait_for_function("document.querySelector('#pageFrame').dataset.pageReady==='true'&&document.querySelector('#pageLoading').hidden")
 ready();page.locator('#addPage').click();page.get_by_role('button',name='Add',exact=True).click();page.wait_for_function("document.querySelector('#pageLabel').textContent==='2 / 2'&&document.querySelector('#pageFrame').dataset.pageReady==='true'")
 page.locator('#prev').click();page.wait_for_function("document.querySelector('#pageLabel').textContent==='1 / 2'&&document.querySelector('#pageFrame').dataset.pageReady==='true'");page.locator('#pen').click();print('fixture two pages ready',flush=True)
 identities=page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),{SyncEngine}=await import('/src/sync.js');const lib=await new Library().open(),ink=await InkStore.open(),doc=(await lib.list()).find(d=>d.title==='Visible sync fixture'),oldSync=SyncEngine.prototype.syncAll,oldInk=InkStore.prototype.getPage;
 window.__syncFixture=null;window.__traces=[];window.__calls=0;window.__holding=false;window.__holdRender=false;window.__holdSync=false;
 SyncEngine.prototype.syncAll=async function(...args){if(window.__syncFixture){const result=window.__syncFixture;window.__syncFixture=null;window.__calls++;if(window.__holdSync)await window.__syncWait;return result;}return oldSync.apply(this,args);};
 InkStore.prototype.getPage=async function(...args){if(window.__holdRender&&document.querySelector('#pageFrame').dataset.pageReady==='false'){window.__holding=true;await window.__holdWait;}return oldInk.apply(this,args);};
 const frame=document.querySelector('#pageFrame');new MutationObserver(rows=>{for(const r of rows)if(r.oldValue!==frame.dataset.pageReady)window.__traces.push({ready:frame.dataset.pageReady,overlay:!document.querySelector('#pageLoading').hidden,aria:document.querySelector('#pageArea').getAttribute('aria-busy')});}).observe(frame,{attributes:true,attributeOldValue:true,attributeFilter:['data-page-ready']});
 window.__down=[];document.addEventListener('pointerdown',e=>{window.__down.push({target:e.target.id,ready:frame.dataset.pageReady,accepted:e.defaultPrevented&&document.querySelector('#inkCanvas').hasPointerCapture(e.pointerId)});});
 window.__raw=async pg=>(await oldInk.call(ink,doc.id,pg)).length;
 window.__erase=async(pg,id)=>{await ink.mergeRemote(doc.id,pg,[{id:crypto.randomUUID(),doc:doc.id,page:pg,time:Date.now(),kind:'erase',targets:[id]}]);};
 window.__remote=async pg=>{const id=crypto.randomUUID(),op={id,doc:doc.id,page:pg,time:Date.now(),kind:'add',stroke:{id,tool:'pen',color:'#d00000',width:.009,points:[{x:.1,y:.2,pressure:.6},{x:.5,y:.2,pressure:.6}]}};await ink.mergeRemote(doc.id,pg,[op]);return id;};
 window.__seed=async(pg,n)=>{const ops=Array.from({length:n},(_,j)=>{const x=.05+(j%12)*.07,y=.05+(Math.floor(j/12)%12)*.07,id=crypto.randomUUID();return {id,doc:doc.id,page:pg,time:Date.now()+j,kind:'add',stroke:{id,tool:'pen',color:'#123456',width:.004,points:[{x,y,pressure:.5},{x:x+.01,y:y+.01,pressure:.5}]}};});await ink.mergeRemote(doc.id,pg,ops);};
 window.__rename=title=>lib.update(doc.id,{title});window.__paper=(pg,style)=>lib.setPageTemplate(doc.id,pg,style);window.__remove=()=>lib.remove(doc.id);
 return {id:doc.id,pages:doc.pages.map(p=>p.id)};
 }""")
 doc,first,second=identities['id'],*identities['pages']
 def sync(kind='downloaded',pages=(),documents=(),reject=False):
  old=page.evaluate('window.__calls')
  result={'status':'rejected','error':'synthetic later upload failure'} if reject else {'status':'fulfilled','result':{'uploaded':int(kind=='uploaded'),'downloaded':int(kind=='downloaded'),'changes':{'documents':list(documents),'inkPages':[{'docId':doc,'pageId':x} for x in pages],'assetPages':[]}}}
  page.evaluate("r=>{window.__traces=[];window.__syncFixture=[r];window.dispatchEvent(new Event('online'));}",result)
  page.wait_for_function('n=>window.__calls>n',arg=old);page.wait_for_timeout(200)
 def no_gate():assert not page.evaluate("window.__traces.some(e=>e.ready==='false')"),page.evaluate('window.__traces')
 def red():return page.locator('#baseInkCanvas').evaluate("c=>{const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<p.length;i+=4)if(p[i]>120&&p[i+1]<70&&p[i+2]<70&&p[i+3]>80)n++;return n;}")
 def draw_start():
  r=page.locator('#inkCanvas').bounding_box();x=r['x']+r['width']*.45;y=r['y']+r['height']*.45
  assert page.evaluate('([x,y])=>document.elementFromPoint(x,y)?.id',[x,y])=='inkCanvas'
  page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+5,y+5,steps=3)
  assert page.evaluate("window.__down.at(-1).accepted&&window.__down.at(-1).ready==='true'")
  return x,y
 # 735 real local stored strokes ensure unchanged upload never locks even a heavy page.
 print('seeding 735 actual strokes',flush=True);page.evaluate("async pg=>window.__seed(pg,735)",first);print('seeded',flush=True)
 page.locator('#libraryToggle').click();page.locator('#documents button').filter(has_text='Visible sync fixture').click();ready()
 print('upload-only',flush=True);sync('uploaded');no_gate();assert page.evaluate('pg=>window.__raw(pg)',first)==735
 print('hidden-page',flush=True);hidden_mark=page.evaluate('pg=>window.__remote(pg)',second);sync(pages=[second]);no_gate();assert page.evaluate('pg=>window.__raw(pg)',second)==1
 # Metadata-only changes update title and navigation without disrupting ink.
 print('metadata-only',flush=True);page.evaluate("window.__rename('Renamed visible fixture')");sync(documents=[doc]);page.wait_for_function("document.querySelector('#docName').textContent==='Renamed visible fixture'");no_gate()
 # Repeated same-page archive has no actual visible change.
 print('unchanged incoming',flush=True);sync(pages=[first]);no_gate()
 # Incoming visible change during accepted local input must not reset capture;
 # finish may already paint both operations before deferred no-op comparison.
 print('accepted-pointer incoming',flush=True);old=page.evaluate('window.__calls')
 page.evaluate("""data=>{window.__holdSync=true;window.__syncWait=new Promise(r=>window.__releaseSync=r);window.__syncFixture=[{status:'fulfilled',result:{uploaded:0,downloaded:1,changes:{documents:[],inkPages:[{docId:data[0],pageId:data[1]}],assetPages:[]}}}];window.dispatchEvent(new Event('online'));}""",[doc,first])
 page.wait_for_function('n=>window.__calls>n',arg=old)
 x,y=draw_start();page.evaluate('pg=>window.__remote(pg)',first);page.evaluate("window.__holdSync=false;window.__releaseSync()");page.wait_for_timeout(200)
 assert page.locator('#pageFrame').get_attribute('data-page-ready')=='true'
 page.mouse.move(x+12,y+12,steps=5);page.mouse.up()
 page.wait_for_function('async pg=>(await window.__raw(pg))===737',arg=first,timeout=5000);ready();assert red()>0
 # Actual current-page template edit changes pixels: old frame is unavailable
 # during deliberate held render; only after ready is new page writable.
 print('template gate',flush=True);page.evaluate("pg=>window.__paper(pg,'grid')",first);page.evaluate("()=>{window.__holdRender=true;window.__holding=false;window.__holdWait=new Promise(r=>window.__releaseRender=r);}")
 sync(documents=[doc]);page.wait_for_function("window.__holding&&document.querySelector('#pageFrame').dataset.pageReady==='false'")
 assert page.locator('#pageLoading').is_visible() and page.locator('#inkCanvas').get_attribute('aria-disabled')=='true'
 page.evaluate("window.__holdRender=false;window.__releaseRender()");ready()
 assert page.evaluate('pg=>window.__raw(pg)',first)==737
 # A later upload failure may follow a durable incoming merge; compare actual
 # current state rather than trusting missing success stats.
 print('partial failure',flush=True);prior_red=red();page.evaluate('pg=>window.__remote(pg)',first);sync(reject=True);ready()
 assert page.evaluate('pg=>window.__raw(pg)',first)==738 and red()>=prior_red
 # The hidden page's remote mark appears when learner actually opens that page.
 print('hidden page reopen',flush=True);page.locator('#next').click();page.wait_for_function("document.querySelector('#pageLabel').textContent==='2 / 2'&&document.querySelector('#pageFrame').dataset.pageReady==='true'");assert page.evaluate('pg=>window.__raw(pg)',second)==1 and red()>0
 page.evaluate('([pg,id])=>window.__erase(pg,id)',[second,hidden_mark]);sync(pages=[second]);ready();assert page.evaluate('pg=>window.__raw(pg)',second)==0 and red()==0
 # Deletion is always reconciled; no stale writable view after tombstone.
 print('delete',flush=True);page.evaluate('window.__remove()');sync(documents=[doc]);page.locator('#editor').wait_for(state='hidden')
 assert not errors,errors
 print('PASS 735-stroke upload-only/hidden-page/metadata/no-op no-gate, captured stroke+remote convergence, actual template authority, partial sync recovery, deletion')
 b.close()

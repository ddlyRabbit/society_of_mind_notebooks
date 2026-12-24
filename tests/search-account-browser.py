"""Shared hosted editor search, account switch, clear, tombstone and reauthorization."""
import functools,http.server,threading,os
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
host="""<!doctype html><iframe title="Notebook" src="/index.html?embed=1" width="100%" height="780"></iframe><script>window.account='A';window.messages=[];addEventListener('message',e=>{if(e.source===document.querySelector('iframe').contentWindow&&e.origin===location.origin)messages.push(e.data)});window.send=(type,context)=>document.querySelector('iframe').contentWindow.postMessage({type,context},location.origin)</script>"""
fixture="""import {sha256} from './library.js';const files=new Map();const key=(path)=>parent.account+':'+path;export const studyDriveAdapter={listConnections:async()=>parent.account?[{provider:'google',accountId:parent.account}]:[],listPrivate:async(_p,prefix)=>[...files].filter(([k,v])=>k.startsWith(parent.account+':'+prefix)).map(([k,v])=>({path:k.slice(parent.account.length+1),hash:v.hash,size:v.data.length})),readPrivate:async(_p,path)=>files.get(key(path))?.data,uploadPrivate:async(_p,path,data)=>{const hash=await sha256(data);files.set(key(path),{data,hash});return{path,hash}}};"""
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 b=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox']);page=b.new_page(viewport={'width':1200,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.route(base+'host',lambda r:r.fulfill(body=host,content_type='text/html'));page.route(base+'src/host-cloud.js',lambda r:r.fulfill(body=fixture,content_type='text/javascript'));page.goto(base+'host');page.wait_for_function("messages.some(m=>m.type==='som-notebooks:ready')")
 f=page.frame_locator('iframe');frame=page.frame(url=lambda u:'/index.html?embed=1' in u)
 ctx={'courseId':'private-course','courseTitle':'Private course','dayId':'day1','dayTitle':'Private day one','sections':[{'dayId':'day1','dayTitle':'Private day one'}]}
 def route():
  count=page.evaluate("messages.filter(m=>m.type==='som-notebooks:opened').length")
  page.evaluate("ctx=>send('som-notebooks:open',ctx)",ctx);page.wait_for_function('n=>messages.filter(m=>m.type==="som-notebooks:opened").length>n',arg=count)
  f.locator('#pageFrame[data-page-ready=true]').wait_for()
 def query(q):
  if not f.locator('#searchContent').is_visible():f.locator('#libraryToggle').click()
  f.locator('#searchContent').click();f.get_by_label('Search term').fill(q);f.get_by_role('button',name='Search',exact=True).click()
  f.get_by_text('Local index ready',exact=False).wait_for(timeout=30000)
 route()
 # Seed real persisted note in account-A private document. No cross-account identity conversion.
 a=frame.evaluate("""async()=>{const {Library}=await import('/src/library.js');const l=await new Library().open(),doc=(await l.list()).find(d=>d.course?.courseId==='private-course');await l.addObject(doc.id,doc.pages[0].id,{kind:'text',text:'Alpha secret marker',x:.2,y:.2,w:.5,h:.1,color:'#222222',fontSize:.03,fontFamily:'sans',bold:false,italic:false,align:'left'});return doc.id;}""")
 query('Alpha secret');f.locator('.content-search-result').filter(has_text='Alpha secret marker').wait_for()
 # Record scope hash from actual worker IndexedDB. It must be removed on host clear/account change.
 def rows():return frame.evaluate("""()=>new Promise((r,j)=>{const q=indexedDB.open('workspace-private-search-v1',1);q.onsuccess=()=>{const db=q.result,t=db.transaction('pages'),v=t.objectStore('pages').getAll();v.onsuccess=()=>{r(v.result.map(x=>({docId:x.docId,scope:x.scope,text:x.entries.map(e=>e.text)})));db.close()};v.onerror=()=>j(v.error)}})""")
 assert any(x['docId']==a and 'Alpha secret marker' in x['text'] for x in rows())
 page.evaluate("()=>{account='B';send('som-notebooks:clear')}");f.locator('#editor').wait_for(state='hidden');f.get_by_role('heading',name='Search notebook and PDF content').wait_for(state='hidden')
 route();query('Alpha secret');f.get_by_text('No matches in the indexed content.',exact=True).wait_for();assert not f.locator('.content-search-result').count()
 assert not any(x['docId']==a for x in rows()),rows()
 f.locator('#dialogClose').click()
 page.evaluate("()=>{account='A';send('som-notebooks:clear')}");f.locator('#editor').wait_for(state='hidden');route();query('Alpha secret');f.locator('.content-search-result').filter(has_text='Alpha secret marker').wait_for();f.locator('#dialogClose').click()
 # Tombstone original A doc via local authority and force a route clear/reopen.
 frame.evaluate("""async id=>{const {Library}=await import('/src/library.js');const l=await new Library().open();await l.remove(id);}""",a)
 page.evaluate("()=>send('som-notebooks:clear')");f.locator('#editor').wait_for(state='hidden');f.locator('#searchContent').click();f.get_by_label('Search term').fill('Alpha secret');f.get_by_text('No matches in the indexed content.',exact=True).wait_for(timeout=30000)
 assert not any(x['docId']==a for x in rows()),rows()
 assert not errors,errors
 print('PASS shared hosted editor actual search A↔B account switch, local result clearing/worker scope purge, same-account reopen, tombstone exclusion')
 b.close()

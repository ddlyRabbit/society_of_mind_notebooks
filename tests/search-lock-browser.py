"""Real search worker + UI with a synthetic non-prompt notebook lock authority."""
import functools,http.server,threading,os
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None);b=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 page=b.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.route(base+'search-lock-test',lambda r:r.fulfill(body='<!doctype html><dialog id="d"></dialog>',content_type='text/html'));page.goto(base+'search-lock-test')
 doc_id=page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),{SearchUI}=await import('/src/search-ui.js');const lib=await new Library().open(),ink=await InkStore.open();let doc=await lib.createNotebook('Locked private marker','blank');doc=await lib.addObject(doc.id,doc.pages[0].id,{kind:'text',text:'Hidden notebook phrase',x:.1,y:.2,w:.5,h:.1,color:'#222222',fontSize:.03,fontFamily:'sans',bold:false,italic:false,align:'left'});window.locked=false;window.navigations=0;const dialog=document.querySelector('#d'),el=(tag,text,attrs={})=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);return e;},button=(t,f,c)=>{const e=el('button',t,{class:c||''});e.onclick=f;return e;};window.search=new SearchUI({library:lib,ink,sync:{bindingFor:async()=>null},cloud:{listConnections:async()=>[]},embedded:false,getDocs:()=>[{...doc,locked:window.locked}],getActivePdf:()=>null,getLanguage:()=> 'en-US',dialog,modal:(title,...nodes)=>{dialog.replaceChildren(el('h2',title),...nodes);dialog.showModal();},closeModal:()=>dialog.close(),el,button,navigate:async()=>window.navigations++,canReadLocked:async()=>!window.locked,authorizeDoc:async()=>!window.locked});window.id=doc.id;return doc.id;}""")
 def query(q):
  page.evaluate("()=>{window.search.open()}");page.get_by_label('Search term').fill(q);page.get_by_role('button',name='Search',exact=True).click();page.get_by_text('Local index ready',exact=False).wait_for(timeout=30000)
 query('Hidden notebook phrase');page.locator('.content-search-result').filter(has_text='Hidden notebook phrase').wait_for()
 page.evaluate("()=>{window.locked=true;window.search.lockChanged(window.id)}");assert not page.locator('#d').is_visible();assert page.evaluate('window.navigations')==0
 page.wait_for_function("""id=>new Promise((ok,no)=>{const r=indexedDB.open('workspace-private-search-v1',1);r.onsuccess=()=>{const db=r.result,t=db.transaction('pages'),q=t.objectStore('pages').getAll();q.onsuccess=()=>{ok(!q.result.some(x=>x.docId===id));db.close();}};r.onerror=()=>no(r.error);})""",arg=doc_id)
 query('Locked private marker');page.get_by_text('No matches in the indexed content.',exact=True).wait_for();assert not page.locator('.content-search-result').count()
 page.get_by_label('Search term').fill('Hidden notebook phrase');page.get_by_text('No matches in the indexed content.',exact=True).wait_for();assert not page.locator('.content-search-result').count()
 page.evaluate("()=>{window.search.close();document.querySelector('#d').close();window.locked=false}");query('Hidden notebook phrase');page.locator('.content-search-result').filter(has_text='Hidden notebook phrase').wait_for()
 page.evaluate("()=>{window.search.lockChanged(window.id);window.locked=false;window.search.open();setTimeout(()=>{window.locked=true;window.search.lockChanged(window.id)},20)}");page.locator('#d').wait_for(state='hidden');assert page.evaluate('window.navigations')==0
 assert not errors,errors
 print('PASS search authority fixture: relock clears visible results and worker derived text, locked name/content excluded, unlock reindexes, scan cancellation prevents stale navigation')
 b.close()

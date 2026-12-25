"""Exact shared editor hosted in a synthetic same-origin Learn page, no live account."""
import functools,http.server,threading,os,sys,re,time
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();source=(root/'tests/course-notebooks-browser.py').read_text()
host=re.search(r'host="""(.*?)"""',source,re.S).group(1)
host=host.replace('window.messages=[];',"""window.messages=[];window.proofs=[];window.proofMode='good';window.tabletAuthenticateNotebook=async request=>{proofs.push(request);if(proofMode==='cancel')return{verified:false,cancelled:true};return{...request,verified:true,expiresAt:Date.now()+30000}};""")
host=host.replace('window.send=(type,context)=>document.querySelector(\'iframe\').contentWindow.postMessage({type,context},location.origin)','window.send=(type,context,readOnly=false,requestId=null)=>document.querySelector(\'iframe\').contentWindow.postMessage({type,context,readOnly,requestId},location.origin)')
fixture=re.search(r'fixture="""(.*?)"""',source,re.S).group(1)
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root/'web')));threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1200,'height':900},accept_downloads=True);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));outbound=[]
 page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else (outbound.append(r.request.url),r.abort()))
 page.route(base+'host',lambda r:r.fulfill(body=host,content_type='text/html'))
 page.route(base+'src/host-cloud.js',lambda r:r.fulfill(body=fixture,content_type='text/javascript'))
 page.goto(base+'host');page.wait_for_function("messages.some(m=>m.type==='som-notebooks:ready')")
 ctx={'courseId':'robotics','courseTitle':'Private robotics','dayId':'d1','dayTitle':'Day one','sections':[{'dayId':'d1','dayTitle':'Day one'}]}
 page.evaluate("ctx=>send('som-notebooks:open',ctx)",ctx);page.wait_for_function("messages.some(m=>m.type==='som-notebooks:opened')")
 frame=page.frames[-1];f=page.frame_locator('iframe')
 lookup="""async()=>{const {Library}=await import('./src/library.js');const l=await new Library().open();try{return (await l.list({includeDeleted:true})).filter(d=>d.course).map(d=>({id:d.id,pages:d.pages.length,refs:d.study.references.length,locked:!!d.locked,lockTokens:d.lockTokens||[]}));}finally{l.db.close()}}"""
 first=frame.evaluate(lookup)[0];id=first['id']
 # Enable lock explicitly (host bridge only).
 f.locator('#docActions').click();f.get_by_role('button',name='Lock notebook with device authentication…').click();f.get_by_role('button',name='Authenticate and lock').click();f.locator('#editor').wait_for(state='hidden')
 # A new lesson with auto source must not materialize pages/refs before unlock.
 ctx2={**ctx,'dayId':'d2','dayTitle':'Day two','sourceUrl':'https://learn.societyofmind.co/c++/?course=robotics','sections':[{'dayId':'d1','dayTitle':'Day one'},{'dayId':'d2','dayTitle':'Day two'}]}
 opened=page.evaluate("messages.filter(m=>m.type==='som-notebooks:opened').length")
 page.evaluate("ctx=>send('som-notebooks:open',ctx)",ctx2);f.get_by_role('button',name='Unlock',exact=True).wait_for()
 assert frame.evaluate(lookup)[0]['pages']==1 and frame.evaluate(lookup)[0]['refs']==0
 assert page.evaluate("messages.filter(m=>m.type==='som-notebooks:opened').length")==opened
 page.evaluate("window.proofMode='cancel'");f.get_by_role('button',name='Unlock',exact=True).click();f.get_by_text('Device authentication cancelled or expired.',exact=True).wait_for()
 assert frame.evaluate(lookup)[0]['pages']==1;f.locator('#dialogClose').click()
 # Read-only route existing section may open after proof, but no new source/template.
 page.evaluate("window.proofMode='good'")
 page.evaluate("ctx=>send('som-notebooks:open',ctx,true)",{**ctx,'sourceUrl':'https://learn.societyofmind.co/c++/?course=robotics'})
 f.get_by_role('button',name='Unlock',exact=True).click();f.locator('#pageFrame[data-page-ready=true]').wait_for(timeout=15000);assert f.locator('#insertText').is_disabled()
 assert frame.evaluate(lookup)[0]['pages']==1 and frame.evaluate(lookup)[0]['refs']==0
 # Course owner switches. Old grant cleared; same course ID belongs to another account.
 page.evaluate("window.account='B';send('som-notebooks:clear')");f.locator('#editor').wait_for(state='hidden')
 page.evaluate("ctx=>send('som-notebooks:open',ctx)",ctx);f.locator('#pageFrame[data-page-ready=true]').wait_for(timeout=15000)
 new=page.evaluate("messages.filter(m=>m.type==='som-notebooks:opened').at(-1).docId");assert new!=id
 assert not f.locator('#documents').get_by_text('Locked notebook',exact=True).count()
 page.evaluate("window.account='A';send('som-notebooks:clear')");f.locator('#editor').wait_for(state='hidden');page.evaluate("ctx=>send('som-notebooks:open',ctx,true)",ctx)
 f.get_by_role('button',name='Unlock',exact=True).wait_for();assert f.locator('#editor').is_hidden()
 assert not errors,errors
 print('PASS embedded course locked-route no mutation, cancelled proof, expired existing read-only, account switch/relock; external requests:',len(outbound))
 browser.close()

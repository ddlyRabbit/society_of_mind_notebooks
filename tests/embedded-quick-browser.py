"""Trusted same-origin Quick Note and continuous preview account isolation."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import functools,http.server,threading,os
root=Path(__file__).resolve().parent.parent
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root/'web')));threading.Thread(target=s.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{s.server_address[1]}/'
fixture_src=(root/'tests/course-notebooks-browser.py').read_text()
host=fixture_src.split('host="""',1)[1].split('"""',1)[0].replace("window.account='A'","window.account=null")
fixture=fixture_src.split('fixture="""',1)[1].split('"""',1)[0]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/tmp/chromium'),args=['--no-sandbox']);q=b.new_page(viewport={'width':393,'height':852},has_touch=True,is_mobile=True);errs=[];q.on('pageerror',lambda e:errs.append(str(e)))
 q.route(base+'host',lambda r:r.fulfill(body=host,content_type='text/html'));q.route(base+'src/host-cloud.js',lambda r:r.fulfill(body=fixture,content_type='text/javascript'))
 q.goto(base+'host');q.wait_for_function("messages.some(m=>m.type==='som-notebooks:ready')");f=q.frame_locator('iframe')
 def send(id,readOnly=False):q.evaluate("([id,readOnly])=>document.querySelector('iframe').contentWindow.postMessage({type:'som-notebooks:quick-note',requestId:id,readOnly},location.origin)",[id,readOnly])
 send('quick-signed-out');q.wait_for_function("messages.some(m=>m.type==='som-notebooks:connect')");assert not f.locator('#editor').is_visible()
 q.evaluate("window.account='A'");send('quick-a');q.wait_for_function("messages.some(m=>m.type==='som-notebooks:quick-note-opened'&&m.requestId==='quick-a')");a=q.evaluate("messages.find(m=>m.type==='som-notebooks:quick-note-opened').docId")
 send('quick-a',True);q.wait_for_function("messages.filter(m=>m.type==='som-notebooks:quick-note-opened'&&m.requestId==='quick-a').length===2");assert q.evaluate("new Set(messages.filter(m=>m.type==='som-notebooks:quick-note-opened').map(m=>m.docId)).size===1")
 assert f.locator('#penKind').is_disabled();send('quick-blocked',True);q.wait_for_function("messages.some(m=>m.type==='som-notebooks:membership')");assert not q.evaluate("messages.some(m=>m.requestId==='quick-blocked'&&m.type==='som-notebooks:quick-note-opened')")
 send('quick-a');q.wait_for_function("messages.filter(m=>m.type==='som-notebooks:quick-note-opened'&&m.requestId==='quick-a').length===3")
 f.locator('#docActions').click();f.get_by_role('button',name='Continuous pages',exact=True).click();f.locator('#pageFrame[data-page-ready=true]').wait_for();assert f.locator('#pageArea').evaluate("e=>e.classList.contains('continuous-mode')")
 q.evaluate("window.account='B';send('som-notebooks:clear')");f.locator('#editor').wait_for(state='hidden');assert f.locator('.continuous-preview').count()==0
 send('quick-a');q.wait_for_timeout(400);assert not f.locator('#editor').is_visible()
 send('quick-b');q.wait_for_function("messages.some(m=>m.type==='som-notebooks:quick-note-opened'&&m.requestId==='quick-b')");bb=q.evaluate("messages.find(m=>m.type==='som-notebooks:quick-note-opened'&&m.requestId==='quick-b').docId");assert bb!=a
 assert not errs,errs
 print('PASS signed-out no-write, same-account stable shortcut dedupe, cross-account rejection and preview clear',flush=True);b.close()

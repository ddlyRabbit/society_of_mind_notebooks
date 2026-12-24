"""Actual browser pen PointerEvents via CDP; pressure preserved and capable barrel erases temporarily."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import functools,http.server,threading,os
root=Path(__file__).resolve().parent.parent
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root/'web')));threading.Thread(target=s.serve_forever,daemon=True).start()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/tmp/chromium'),args=['--no-sandbox']);ctx=b.new_context(viewport={'width':768,'height':1024},device_scale_factor=2);q=ctx.new_page();errs=[];q.on('pageerror',lambda e:errs.append(str(e)));q.goto(f'http://127.0.0.1:{s.server_address[1]}/');q.locator('#newNotebook').click();q.get_by_role('button',name='Create',exact=True).click();q.wait_for_function("document.querySelector('#pageFrame').dataset.pageReady==='true'")
 cdp=ctx.new_cdp_session(q);r=q.locator('#inkCanvas').bounding_box();x=r['x']+r['width']*.25;y=r['y']+r['height']*.25
 def event(kind,x,y,button='none',buttons=0,force=0):
  cdp.send('Input.dispatchMouseEvent',{'type':kind,'x':x,'y':y,'button':button,'buttons':buttons,'force':force,'pointerType':'pen','clickCount':1 if kind!='mouseMoved' else 0})
 reader="""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js');const l=await new Library().open(),i=await InkStore.open();try{const d=(await l.list())[0];return await i.getPage(d.id,d.pages[0].id)}finally{l.db.close();i.close()}}"""
 event('mousePressed',x,y,'left',1,.15);event('mouseMoved',x+15,y+12,buttons=1,force=.25);event('mouseMoved',x+30,y+25,buttons=1,force=.8);event('mouseReleased',x+40,y+30,'left',0,0)
 q.wait_for_function("async()=>{const arr=await ("+reader+")();return arr.length===1}");raw=q.evaluate(reader);assert min(p['pressure'] for p in raw[0]['points'])<.3 and max(p['pressure'] for p in raw[0]['points'])>.7,raw
 # WebView/Chrome may expose barrel button as right mouse button only for pen.
 event('mousePressed',x+15,y+12,'right',2,.5);event('mouseMoved',x+30,y+25,buttons=2,force=.5);event('mouseReleased',x+30,y+25,'right',0,0)
 q.wait_for_function("async()=>{const arr=await ("+reader+")();return arr.length===0}");q.wait_for_function("document.querySelector('#pen').getAttribute('aria-pressed')==='true'");assert not errs,errs
 print('PASS real browser pen pressure samples, barrel erasure and original tool restoration (CDP synthetic hardware)',flush=True);b.close()

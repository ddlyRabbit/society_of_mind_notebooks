import os, threading, http.server, functools
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox']);ctx=browser.new_context(viewport={'width':393,'height':852},is_mobile=True,has_touch=True);page=ctx.new_page();errs=[];page.on('pageerror',lambda e:errs.append(str(e)));page.goto(base);page.get_by_role('button',name='New notebook').click();page.get_by_role('button',name='Create',exact=True).click();page.locator('#inkCanvas').wait_for();page.wait_for_timeout(300)
 r=page.locator('#inkCanvas').bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2;cdp=ctx.new_cdp_session(page)
 def send(t,pts):cdp.send('Input.dispatchTouchEvent',{'type':t,'touchPoints':[{'x':a,'y':b,'id':i} for i,a,b in pts]})
 send('touchStart',[(1,x-30,y),(2,x+30,y)]);send('touchMove',[(1,x-70,y),(2,x+70,y)]);send('touchEnd',[]);page.wait_for_timeout(500)
 assert page.locator('#inkCanvas').bounding_box()['width']>r['width']*1.7
 assert page.evaluate("(()=>{const c=document.querySelector('#baseInkCanvas');return !c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((x,i)=>i%4===3&&x>0)})()")
 assert not errs,errs
 print('PASS: two physical browser touch contacts zoom without depositing unwanted ink')
 browser.close()

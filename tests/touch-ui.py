import os, threading, http.server, functools
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
from ui_flow import returning,new_notebook,page_ready,open_library,tab,save_pdf,INK
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 ctx=returning(browser.new_context(viewport={'width':393,'height':852},is_mobile=True,has_touch=True));page=ctx.new_page();errs=[];page.on('pageerror',lambda e:errs.append(str(e)));page.goto(base);new_notebook(page);page.locator('#docName').press('Escape');tab(page,'draw');page.wait_for_timeout(300)
 r=page.locator('#inkCanvas').bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2;cdp=ctx.new_cdp_session(page)
 def send(t,pts):cdp.send('Input.dispatchTouchEvent',{'type':t,'touchPoints':[{'x':a,'y':b,'id':i} for i,a,b in pts]})
 send('touchStart',[(1,x-30,y),(2,x+30,y)]);send('touchMove',[(1,x-70,y),(2,x+70,y)]);send('touchEnd',[]);page.wait_for_timeout(500)
 assert page.locator('#inkCanvas').bounding_box()['width']>r['width']*1.7
 assert not page.evaluate(INK)
 # On its side a phone is low: the list of notebooks must still show and open one.
 page.set_viewport_size({'width':844,'height':390});open_library(page);row=page.locator('#documents .document').first;row.scroll_into_view_if_needed();assert row.bounding_box()['height']>30;row.click();page_ready(page)
 assert not errs,errs
 print('PASS: two physical browser touch contacts zoom without depositing unwanted ink; a phone on its side still lists and opens notebooks')
 browser.close()

import os, sys, time, threading, http.server, functools
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
from ui_flow import returning,new_notebook,page_ready,open_library,tab,save_pdf,INK
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 context=returning(browser.new_context(viewport={'width':1280,'height':900},accept_downloads=True))
 page=context.new_page()
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(base)
 new_notebook(page,'Robotics notes')
 tab(page,'page');page.get_by_role('button',name='Squared paper').click()
 page.wait_for_function("document.querySelector('[data-paper=grid]').getAttribute('aria-pressed')==='true'")
 tab(page,'draw');page_ready(page)
 rect=page.locator('#inkCanvas').bounding_box()
 page.mouse.move(rect['x']+100,rect['y']+100);page.mouse.down();page.mouse.move(rect['x']+180,rect['y']+180,steps=10);page.mouse.up()
 page.wait_for_function(INK)
 page.reload();page_ready(page);page.wait_for_function(INK)
 assert page.locator('#docName').input_value()=='Robotics notes'
 # Undo takes back work from this sitting; ink from before a reload is erased by hand.
 page.mouse.move(rect['x']+300,rect['y']+100);page.mouse.down();page.mouse.move(rect['x']+380,rect['y']+180,steps=10);page.mouse.up()
 page.wait_for_timeout(250)
 strokes="""async()=>{const {Library}=await import('./src/library.js'),{InkStore}=await import('./src/ink.js'),l=await new Library().open(),i=await InkStore.open(),d=(await l.list())[0];return (await i.getPage(d.id,d.pages[0].id)).length;}"""
 both=page.evaluate(strokes);page.get_by_role('button',name='Undo',exact=True).click();page.wait_for_timeout(250)
 assert page.evaluate(strokes)==both-1,(both,page.evaluate(strokes))
 page.get_by_role('button',name='Redo',exact=True).click();page.wait_for_timeout(250);assert page.evaluate(strokes)==both
 output=save_pdf(page);page.wait_for_timeout(200)
 page.locator('#pdfInput').set_input_files(output)
 page.wait_for_function("document.querySelector('#docSub').textContent.includes('PDF')&&document.querySelector('#pageFrame').dataset.pageReady==='true'")
 # A public HTTPS PDF through the link box; the network response is a fixture.
 raw=open(output,'rb').read()
 page.route('https://example.com/scratch.pdf',lambda route:route.fulfill(status=200,body=raw,headers={'content-type':'application/pdf','access-control-allow-origin':'*'}))
 open_library(page);page.get_by_label('Link to import').fill('https://example.com/scratch.pdf')
 page.get_by_role('button',name='Import',exact=True).click();page.locator('#documents .document',has_text='scratch').wait_for()
 # An opaque attachment address shows the file's own name, not the identifier.
 attachment='https://example.com/8ae04fba-dbc2-4aeb-acec-606caa4888de.pdf'
 page.route(attachment,lambda route:route.fulfill(status=200,body=raw,headers={'content-type':'application/pdf','access-control-allow-origin':'*','access-control-expose-headers':'Content-Disposition','content-disposition':'attachment; filename="Robotics reference.pdf"'}))
 open_library(page);page.get_by_label('Link to import').fill(attachment)
 page.get_by_role('button',name='Import',exact=True).click();page.locator('#documents .document',has_text='Robotics reference').wait_for()
 page.screenshot(path='/tmp/som-notebooks-desktop.png')
 # Fresh phone profile, independent from desktop.
 mobile=returning(browser.new_context(viewport={'width':393,'height':852},is_mobile=True,has_touch=True,device_scale_factor=2))
 m=mobile.new_page();m.on('pageerror',lambda e:errors.append(str(e)));m.goto(base)
 new_notebook(m,'Pocket notebook')
 assert m.evaluate('document.body.scrollWidth===window.innerWidth')
 # Every tool is on the screen, in every tab: nothing hides behind a sideways scroll.
 for name in ('draw','insert','page'):
  tab(m,name);m.wait_for_timeout(100)
  out=m.evaluate("[...document.querySelectorAll('.bar button,.bar input')].map(e=>[e.id||e.title,e.getBoundingClientRect()]).filter(([,r])=>r.width&&(r.right>innerWidth+1||r.left<0)).map(([n])=>n)")
  assert not out,(name,out)
 tab(m,'draw');assert m.locator('#eraser').is_visible() and m.locator('#pan').is_visible()
 m.screenshot(path='/tmp/som-notebooks-mobile.png')
 m.emulate_media(color_scheme='dark');m.wait_for_timeout(150);m.screenshot(path='/tmp/som-notebooks-mobile-dark.png')
 assert m.evaluate("getComputedStyle(document.body).backgroundColor==='rgb(19, 20, 25)'")
 assert not errors,errors
 print('PASS: desktop + mobile library/create/name/paper/draw/persist/undo/redo/export/import/link import, zero uncaught page errors')
 browser.close()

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

# Android phone, with a digitizer discovered later. Reopen at the title
# even when a later page and zoom were remembered by an earlier version.
with sync_playwright() as p:
 browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 ctx=returning(browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,service_workers='block',user_agent='Mozilla/5.0 (Linux; Android 16) Mobile'))
 page=ctx.new_page()
 page.set_default_timeout(20000)
 page.goto(base)
 page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)")
 assert page.locator('#folderColumn').is_hidden() and page.locator('.storage-panel').is_hidden()
 page.tap('#accountsMenu')
 assert page.locator('.storage-panel').is_visible() and page.locator('#newNotebook').is_hidden()
 page.tap('#accountsMenu')
 page.tap('#folderPicker')
 assert page.locator('#folderColumn').is_visible()
 page.tap('#folderColumn .folder-row')
 new_notebook(page,'Title stays visible')
 page.evaluate("""async()=>{
  const {Library}=await import('./src/library.js'),l=await new Library().open(),d=(await l.list())[0];
  await l.addPage(d.id,'blank',d.pages[0].id);
  const later=(await l.get(d.id)).pages.at(-1);
  await l.setCacheState('resume:'+d.id,{pageId:later.id,zoom:2});
 }""")
 page.reload()
 page_ready(page)
 page.wait_for_timeout(500)
 assert page.locator('#pageArea').evaluate('a=>a.scrollTop')==0
 assert page.locator('#docName').bounding_box()['y']>=page.locator('.bar').bounding_box()['height']
 assert page.locator('[data-show=draw]').is_hidden()
 cdp=ctx.new_cdp_session(page)
 # A fixed-width phone note stays aligned through pinch, scroll and editing.
 def canvas_point(y):
  r=page.locator('#inkCanvas').bounding_box()
  return r['y']+r['height']*y
 def hold(y,dy=0):
  send('touchStart',[(1,103,y)])
  page.wait_for_timeout(580)
  if dy:send('touchMove',[(1,103,y+dy)])
  send('touchEnd',[])
 def rows():
  return page.evaluate("""async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();
   return (await l.list())[0].objects.map(o=>({text:o.text,y:o.y,w:o.w,kind:o.kind}))}""")
 def width_fits():
  assert page.evaluate("Math.abs(document.querySelector('#pageFrame').offsetWidth-document.querySelector('#pageArea').clientWidth)<=1 && !document.querySelector('#pageArea').scrollLeft")
 y=canvas_point(.25)
 send('touchStart',[(1,140,y),(2,230,y)])
 send('touchMove',[(1,80,y),(2,290,y)])
 send('touchEnd',[])
 page.wait_for_timeout(400)
 width_fits()
 assert not page.locator('.text-box').count()
 page.touchscreen.tap(153,y)
 lines=page.locator('.text-lines')
 lines.wait_for()
 assert lines.evaluate("e=>parseFloat(getComputedStyle(e).fontSize)>=15")
 page.keyboard.insert_text('Field notes')
 page.keyboard.press('Control+a')
 page.tap('#textBold')
 page.tap('#phoneDone')
 page.locator('.text-box').wait_for(state='detached')
 page_ready(page)
 assert rows()[0]['w']>.8 and '**Field notes**' in rows()[0]['text'],rows()
 original=rows()[0]['y']
 hold(canvas_point(original)+10,55)
 page.wait_for_timeout(520)
 moved=rows()[0]['y']
 assert moved>original+.06,(original,moved)
 # Hold on empty paper and drag: what is below comes along.
 hold(canvas_point(.12),90)
 page.locator('.open-space').wait_for(state='detached')
 page.wait_for_timeout(600)
 assert not page.locator('dialog[open]').count()
 assert rows()[0]['y']>moved+.08,rows()
 page.tap('#undo')
 page.wait_for_timeout(600)
 assert abs(rows()[0]['y']-moved)<.001
 page.tap('[data-show=page]')
 page.tap('#phoneRead')
 page.locator('.phone-reader article',has_text='Field notes').tap()
 lines.wait_for()
 page.tap('#phoneDone')
 page.locator('.text-box').wait_for(state='detached')
 page_ready(page)
 page.tap('#phoneAdd')
 with page.expect_file_chooser() as picker:page.get_by_role('button',name='Image',exact=True).tap()
 picker.value.set_files({'name':'test.png','mimeType':'image/png','buffer':page.screenshot(clip={'x':10,'y':20,'width':120,'height':40})})
 page.locator('.object-selection').wait_for()
 assert any(x['kind']=='image' for x in rows())
 page.reload();page_ready(page);page.wait_for_timeout(600)
 assert len(rows())==2
 width_fits()
 print('PASS: phone width, format, hold to move, insert space, undo, reflow, image and reopen')
 def swipe():
  y=page.locator('#inkCanvas').bounding_box()['y']+310
  before=page.locator('#pageArea').evaluate('a=>a.scrollTop')
  send('touchStart',[(1,160,y)])
  for dy in (10,40,80,120):send('touchMove',[(1,160,y-dy)])
  send('touchEnd',[])
  assert page.locator('#pageArea').evaluate('a=>a.scrollTop')>before+60
  assert not page.evaluate(INK) and not page.locator('.text-box').count()
 swipe()
 page.evaluate("window.dispatchEvent(new PointerEvent('pointerover',{pointerType:'pen'}))")
 page.tap('[data-show=draw]')
 swipe()
 page.set_viewport_size({'width':844,'height':390})
 open_library(page)
 assert page.locator('#folderColumn').is_visible() and page.locator('#folderPicker').is_hidden()
 print('PASS: Android accounts, folders, top of notebook, stylus detection, touch scrolling in Text and Draw')
 browser.close()
server.shutdown()

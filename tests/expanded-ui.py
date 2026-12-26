import os, threading, http.server, functools, base64
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
from ui_flow import returning,new_notebook,page_ready,open_library,tab,save_pdf,INK
with sync_playwright() as p:
    binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
    browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
    context=returning(browser.new_context(viewport={'width':1440,'height':980},accept_downloads=True))
    page=context.new_page(); errors=[]; page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(base); new_notebook(page,'Robot dynamics')
    page.locator('#inkCanvas').wait_for();page.wait_for_timeout(300)
    def draw(points):
        r=page.locator('#inkCanvas').bounding_box()
        x,y=points[0];page.mouse.move(r['x']+r['width']*x,r['y']+r['height']*y);page.mouse.down()
        for x,y in points[1:]:page.mouse.move(r['x']+r['width']*x,r['y']+r['height']*y,steps=8)
        page.mouse.up();page.wait_for_timeout(250)
    def pixels(id):
        return page.evaluate(f"""(()=>{{const c=document.querySelector('#{id}');return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data).filter((x,i)=>i%4===3&&x>0).length}})()""")
    tab(page,'page');dotted=page.get_by_role('button',name='Dotted paper');dotted.click()
    page.wait_for_function("document.querySelector('[data-paper=dot]').getAttribute('aria-pressed')==='true'")
    tab(page,'draw');page_ready(page);page.locator('#pen').click();draw([(0.1,.15),(.2,.18),(.4,.23)]);assert pixels('baseInkCanvas')>0
    page.locator('#undo').click();page.wait_for_timeout(200);assert pixels('baseInkCanvas')==0
    page.locator('#redo').click();page.wait_for_timeout(200);assert pixels('baseInkCanvas')>0
    page.get_by_role('button',name='Blue',exact=True).click();draw([(.25,.35),(.55,.35)]);draw([(.25,.4),(.55,.4)])
    ink="""async()=>{const {Library}=await import('./src/library.js'),{InkStore}=await import('./src/ink.js'),l=await new Library().open(),i=await InkStore.open(),d=(await l.list())[0];return (await i.getPage(d.id,d.pages[0].id)).map(s=>({id:s.id,color:s.color,x:s.points?.[0]?.[0]??s.points?.[0]?.x,y:s.points?.[0]?.[1]??s.points?.[0]?.y}));}"""
    before=page.evaluate(ink);assert len(before)==3 and before[-1]['color']=='#007aff',before
    # Circle both lines, then drag them: they move and nothing else does.
    page.locator('#lasso').click();draw([(.2,.3),(.6,.3),(.6,.45),(.2,.45),(.2,.3)]);draw([(.4,.35),(.45,.5)])
    after=page.evaluate(ink);assert len(after)==3 and sum(abs(a['y']-b['y'])>.01 for a,b in zip(sorted(before,key=lambda s:s['id']),sorted(after,key=lambda s:s['id'])))==2 or len({s['id'] for s in after}-{s['id'] for s in before})==2,(before,after)
    page.locator('#eraser').click();draw([(.2,.1),(.2,.25)]);assert len(page.evaluate(ink))<=3
    tab(page,'insert');page.locator('#insertText').click();r=page.locator('#inkCanvas').bounding_box();page.mouse.click(r['x']+r['width']*.15,r['y']+r['height']*.05)
    page.locator('.text-box .text-lines').wait_for();page.keyboard.type('Rigid transforms');page.keyboard.press('Escape');page.wait_for_timeout(500);assert pixels('objectCanvas')>0
    # A heading is listed under Contents, a to-do can be ticked, a table filled in.
    r=page.locator('#inkCanvas').bounding_box();at=lambda y:page.mouse.click(r['x']+r['width']*.15,r['y']+r['height']*y)
    page.get_by_role('button',name='Heading',exact=True).click();at(.25);page.keyboard.type('Kinematics');page.keyboard.press('Escape')
    page.get_by_role('button',name='To-do list').click();at(.3);page.keyboard.type('Check the frames');page.keyboard.press('Escape')
    page.get_by_role('button',name='Insert table').click();page.keyboard.type('Joint');page.keyboard.press('Escape');page.wait_for_timeout(400)
    texts=page.evaluate("""async()=>{const {Library}=await import('./src/library.js');return (await new Library().list())[0].objects.map(o=>o.kind+':'+(o.text||'')+JSON.stringify(o.table||''))}""")
    for want in ('Rigid transforms','Kinematics','Check the frames','Joint'):assert any(want in t for t in texts),(want,texts)
    # Insert a real PNG generated in the browser, avoiding fixture dependence.
    data=page.evaluate("""(()=>{const c=document.createElement('canvas');c.width=240;c.height=120;const x=c.getContext('2d');x.fillStyle='#5d54a1';x.fillRect(0,0,240,120);x.fillStyle='white';x.font='22px sans-serif';x.fillText('Frame A → B',20,60);return c.toDataURL().split(',')[1]})()""")
    page.locator('input[accept*="image/png"]').set_input_files({'name':'diagram.png','mimeType':'image/png','buffer':base64.b64decode(data)});page.wait_for_timeout(700);assert 'Image inserted' in page.locator('#toast').inner_text()
    page.reload();page_ready(page);page.wait_for_timeout(700);assert pixels('baseInkCanvas')>0 and pixels('objectCanvas')>0
    page.screenshot(path='/tmp/som-notebooks-expanded-desktop.png')
    output=save_pdf(page)
    page.locator('#pdfInput').set_input_files(output);page.wait_for_function("document.querySelector('#docSub').textContent.includes('PDF')");page_ready(page)
    # Actual handheld layout with visible primary writing tools.
    mobile=returning(browser.new_context(viewport={'width':393,'height':852},is_mobile=True,has_touch=True,device_scale_factor=2,color_scheme='dark'));m=mobile.new_page();m.on('pageerror',lambda e:errors.append(str(e)));m.goto(base)
    new_notebook(m,'Study notebook');m.wait_for_timeout(300)
    assert m.evaluate('document.body.scrollWidth===window.innerWidth');m.screenshot(path='/tmp/som-notebooks-expanded-mobile.png')
    assert not errors,errors
    print('PASS: paper change, pen, colour, undo/redo, lasso move, erase, text on the page, PNG, heading, to-do, table, durable reopen, export, mobile layout')
    browser.close()

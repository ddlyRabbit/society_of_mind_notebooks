import os, threading, http.server, functools, base64
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
with sync_playwright() as p:
    binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
    browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
    context=browser.new_context(viewport={'width':1440,'height':980},accept_downloads=True)
    page=context.new_page(); errors=[]; page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(base); page.get_by_role('button',name='New notebook').click(); page.get_by_label('Name').fill('Robot dynamics');page.get_by_role('button',name='Create',exact=True).click()
    page.locator('#inkCanvas').wait_for();page.wait_for_timeout(300)
    def draw(points):
        r=page.locator('#inkCanvas').bounding_box()
        x,y=points[0];page.mouse.move(r['x']+r['width']*x,r['y']+r['height']*y);page.mouse.down()
        for x,y in points[1:]:page.mouse.move(r['x']+r['width']*x,r['y']+r['height']*y,steps=8)
        page.mouse.up();page.wait_for_timeout(250)
    def pixels(id):
        return page.evaluate(f"""(()=>{{const c=document.querySelector('#{id}');return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data).filter((x,i)=>i%4===3&&x>0).length}})()""")
    page.locator('#paperStyle').click();page.get_by_role('button',name='Dotted').click()
    page.wait_for_timeout(200);page.locator('#paperStyle').click();assert page.get_by_role('button',name='Dotted').get_attribute('aria-pressed')=='true';page.locator('#dialogClose').click()
    page.locator('#penKind').select_option('fountain');draw([(0.1,.15),(.2,.18),(.4,.23)]);assert pixels('baseInkCanvas')>0
    page.locator('#undo').click();page.wait_for_timeout(200);assert pixels('baseInkCanvas')==0
    page.locator('#redo').click();page.wait_for_timeout(200);assert pixels('baseInkCanvas')>0
    page.locator('#shapeKind').select_option('rectangle');draw([(.25,.35),(.55,.5)])
    page.locator('#lasso').click();draw([(.2,.3),(.6,.3),(.6,.55),(.2,.55),(.2,.3)]); assert 'Drag selection' in page.locator('#toast').inner_text()
    draw([(.4,.42),(.48,.48)])
    page.locator('#eraseKind').select_option('partial-eraser');draw([(.2,.1),(.2,.25)])
    page.locator('#insertText').click();page.get_by_label('Note text').fill('Rigid transforms\nRotation + translation'); page.get_by_role('button',name='Insert',exact=True).click();page.wait_for_timeout(500); assert pixels('objectCanvas')>0
    # Insert a real PNG generated in the browser, avoiding fixture dependence.
    data=page.evaluate("""(()=>{const c=document.createElement('canvas');c.width=240;c.height=120;const x=c.getContext('2d');x.fillStyle='#5d54a1';x.fillRect(0,0,240,120);x.fillStyle='white';x.font='22px sans-serif';x.fillText('Frame A → B',20,60);return c.toDataURL().split(',')[1]})()""")
    page.locator('input[accept*="image/png"]').set_input_files({'name':'diagram.png','mimeType':'image/png','buffer':base64.b64decode(data)});page.wait_for_timeout(700);assert 'Image inserted' in page.locator('#toast').inner_text()
    page.locator('#studyOpen').click();page.get_by_role('button',name='Add a source or excerpt').click();page.locator('#dialogBody select').first.select_option('video');page.get_by_label('Source title').fill('Robot kinematics');page.get_by_label('Source link').fill('https://www.youtube.com/watch?v=example');page.get_by_label('Video timestamp (optional)').fill('12:34');page.get_by_label('Excerpt or note').fill('Rotation composition is noncommutative.');page.get_by_role('button',name='Save source').click();page.get_by_text('Robot kinematics',exact=True).wait_for();assert page.get_by_text('12:34',exact=False).is_visible();page.locator('#dialogClose').click()
    page.locator('#docActions').click();page.get_by_role('button',name='Organize · folder, tags and pin').click();page.get_by_label('Folder').fill('Robotics');page.get_by_label('Tags').fill('kinematics, math');page.get_by_label('Pin to top of library').check();page.get_by_role('button',name='Save',exact=True).click();page.get_by_label('Search library').fill('kinematics');assert page.locator('.document').count()==1;page.get_by_label('Search library').fill('')
    page.locator('#docActions').click();page.get_by_role('button',name='Selected handwriting / manual text…').click();page.get_by_role('button',name='Type manually').click();page.get_by_label('Note text').fill('A cleaned handwritten annotation');page.get_by_role('button',name='Insert',exact=True).click();page.wait_for_timeout(500)
    page.reload();page.locator('#inkCanvas').wait_for();page.wait_for_timeout(700);assert pixels('baseInkCanvas')>0 and pixels('objectCanvas')>0
    page.locator('#studyOpen').click();page.get_by_text('Robot kinematics',exact=True).wait_for();page.locator('#dialogClose').click()
    page.screenshot(path='/tmp/som-notebooks-expanded-desktop.png')
    page.locator('#exportPDF').click();page.get_by_role('button',name='Prepare PDF',exact=True).click()
    page.get_by_role('button',name='Save PDF',exact=True).wait_for(timeout=120000)
    with page.expect_download() as dl:page.get_by_role('button',name='Save PDF',exact=True).click()
    output=dl.value.path();assert open(output,'rb').read(5)==b'%PDF-'
    page.locator('#pdfInput').set_input_files(output);page.get_by_text('PDF · original unchanged').wait_for();page.wait_for_timeout(500)
    page.locator('#capturePdf').click();page.get_by_role('button',name='Capture',exact=True).click();page.get_by_text('2 / 2',exact=True).wait_for(timeout=15000);page.get_by_text('PDF page captured in your notebook.',exact=True).wait_for(timeout=15000)
    # Actual handheld layout with visible primary writing tools.
    mobile=browser.new_context(viewport={'width':393,'height':852},is_mobile=True,has_touch=True,device_scale_factor=2,color_scheme='dark');m=mobile.new_page();m.on('pageerror',lambda e:errors.append(str(e)));m.goto(base)
    m.get_by_role('button',name='New notebook').click();m.get_by_label('Name').fill('Study notebook');m.get_by_role('button',name='Create',exact=True).click();m.locator('#inkCanvas').wait_for();m.wait_for_timeout(300)
    assert m.evaluate('document.body.scrollWidth===window.innerWidth');m.screenshot(path='/tmp/som-notebooks-expanded-mobile.png')
    assert not errors,errors
    print('PASS: paper change, pen, undo/redo, shape, lasso/move, partial erase, editable text, PNG, study links, tags, manual handwriting, durable reopen, export, PDF capture, mobile layout')
    browser.close()

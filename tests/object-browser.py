"""Real Chromium: type, format, paste screenshot, move/resize, reopen, export, and reimport."""
import base64, functools, http.server, os, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
    binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
    browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
    context=browser.new_context(viewport={'width':1280,'height':920},accept_downloads=True)
    page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(f'http://127.0.0.1:{server.server_address[1]}/')
    page.get_by_role('button',name='New notebook').click();page.get_by_label('Name').fill('Object integration');page.get_by_role('button',name='Create',exact=True).click()
    page.locator('#inkCanvas').wait_for()
    page.locator('#insertText').click();page.locator('.object-dialog textarea').fill('An editable typed note.\nSecond line.');page.locator('.object-dialog').get_by_text('Bold',exact=False).click()
    page.locator('.object-dialog').get_by_role('button',name='Insert',exact=True).click();page.locator('.object-dialog').wait_for(state='hidden')
    getobjects="""async ()=>{const {Library}=await import('./src/library.js');const db=new Library();const docs=await db.list();return docs[0].objects;}"""
    page.wait_for_function("document.querySelector('#objectCanvas').getContext('2d').getImageData(0,0,document.querySelector('#objectCanvas').width,document.querySelector('#objectCanvas').height).data.some((v,i)=>i%4===3&&v>0)")
    first=page.evaluate(getobjects)[0];assert first['text'].startswith('An editable');assert first['bold']
    if page.locator('#selectObjects').is_visible():page.locator('#selectObjects').click()
    else:
        page.locator('#moreTools').click();page.get_by_role('button',name='Move or edit objects',exact=True).click()
    rect=page.locator('#inkCanvas').bounding_box()
    x=rect['x']+(first['x']+.2)*rect['width'];y=rect['y']+(first['y']+first['h']/2)*rect['height']
    page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+25,y+80,steps=8);page.mouse.up()
    page.wait_for_timeout(250);moved=page.evaluate(getobjects)[0];assert moved['y']>first['y']
    # Actual synthetic clipboard paste of a generated screenshot (same path as native/browser clipboard input).
    page.evaluate("""async ()=>{const c=document.createElement('canvas');c.width=320;c.height=180;const ctx=c.getContext('2d');ctx.fillStyle='#db3555';ctx.fillRect(0,0,320,180);const blob=await new Promise(r=>c.toBlob(r));const data=new DataTransfer();data.items.add(new File([blob],'screenshot.png',{type:'image/png'}));document.querySelector('#inkCanvas').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,clipboardData:data}));}""")
    page.wait_for_function("document.querySelector('#toast').textContent.includes('Image inserted')")
    assert len(page.evaluate(getobjects))==2
    # The toolbar's undo/redo routes to object history in object selection mode.
    page.locator('#undo').click();page.wait_for_timeout(100);assert len(page.evaluate(getobjects))==1
    page.locator('#redo').click();page.wait_for_timeout(100);assert len(page.evaluate(getobjects))==2
    image=[o for o in page.evaluate(getobjects) if o['kind']=='image'][0];assert image['pixelWidth']==320
    # Resize drag and persistence; the visible object canvas stays separate from ink.
    if page.locator('#selectObjects').is_visible():page.locator('#selectObjects').click()
    else:
        page.locator('#moreTools').click();page.get_by_role('button',name='Move or edit objects',exact=True).click()
    rect=page.locator('#inkCanvas').bounding_box();x=rect['x']+(image['x']+image['w']/2)*rect['width'];y=rect['y']+(image['y']+image['h']/2)*rect['height']
    page.mouse.click(x,y);page.wait_for_timeout(80)
    x=rect['x']+(image['x']+image['w'])*rect['width'];y=rect['y']+(image['y']+image['h'])*rect['height']
    # Click slightly inside handle, away from overlay controls.
    page.mouse.move(x-2,y-2);page.mouse.down();page.mouse.move(x-36,y-20,steps=6);page.mouse.up()
    page.wait_for_timeout(250);resized=[o for o in page.evaluate(getobjects) if o['kind']=='image'][0];assert resized['w']<image['w']
    # Ink remains writable on top of the inserted image.
    page.locator('#pen').click();page.mouse.move(rect['x']+rect['width']*.5,rect['y']+rect['height']*.25);page.mouse.down();page.mouse.move(rect['x']+rect['width']*.6,rect['y']+rect['height']*.29);page.mouse.up()
    page.wait_for_function("document.querySelector('#baseInkCanvas').getContext('2d').getImageData(0,0,document.querySelector('#baseInkCanvas').width,document.querySelector('#baseInkCanvas').height).data.some((v,i)=>i%4===3&&v>0)")
    page.reload();page.locator('#inkCanvas').wait_for();assert len(page.evaluate(getobjects))==2
    page.wait_for_function("document.querySelector('#objectCanvas').getContext('2d').getImageData(0,0,document.querySelector('#objectCanvas').width,document.querySelector('#objectCanvas').height).data.some((v,i)=>i%4===3&&v>0)")
    page.screenshot(path='/tmp/som-notebooks-rich-page.png')
    page.locator('#exportPDF').click();page.get_by_role('button',name='Prepare PDF',exact=True).click()
    page.get_by_role('button',name='Save PDF',exact=True).wait_for(timeout=120000)
    with page.expect_download() as dl:page.get_by_role('button',name='Save PDF',exact=True).click()
    output=dl.value.path();assert open(output,'rb').read(5)==b'%PDF-'
    # Verify exported rasterized image actually appears in PDF through rendered pixels.
    page.locator('#pdfInput').set_input_files(output);page.get_by_text('PDF · original unchanged').wait_for()
    page.wait_for_function("""()=>{const c=document.querySelector('#paperCanvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=0;i<d.length;i+=4)if(d[i]>175&&d[i+1]<110&&d[i+2]<135)return true;return false;}""")
    assert not errors,errors
    print('PASS: typed/format, screenshot paste, move/resize, ink over objects, reopen, PDF export/reimport pixels; no page errors')
    browser.close()

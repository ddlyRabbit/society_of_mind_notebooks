import os, threading, http.server, functools
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 context=browser.new_context(viewport={'width':1280,'height':900},accept_downloads=True)
 page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(base)
 page.get_by_role('button',name='New notebook').click();page.get_by_label('Name').fill('Recovery notebook');page.get_by_role('button',name='Create',exact=True).click()
 page.wait_for_function("document.querySelector('#pageFrame').dataset.pageReady==='true'")
 r=page.locator('#inkCanvas').bounding_box();page.mouse.move(r['x']+r['width']*.2,r['y']+r['height']*.2);page.mouse.down();page.mouse.move(r['x']+r['width']*.6,r['y']+r['height']*.4,steps=10);page.mouse.up()
 page.wait_for_function("(()=>{const c=document.querySelector('#baseInkCanvas');return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0)})()")
 page.locator('#addPage').click();page.get_by_role('button',name='Add',exact=True).click();page.locator('#pageLabel').get_by_text('2 / 2').wait_for()
 page.locator('#pages').click();page.get_by_role('button',name='Move page 2 to Trash').click();page.get_by_role('button',name='Move to Trash',exact=True).click();page.locator('#dialogClose').click();page.locator('#pageLabel').get_by_text('1 / 1').wait_for()
 page.locator('#accountButton').click();page.locator('#trashOpen').click();page.get_by_text('Page ·',exact=False).wait_for();page.get_by_role('button',name='Restore',exact=True).click();page.get_by_text('Trash is empty',exact=False).wait_for();page.locator('#dialogClose').click();page.locator('#accountClose').click()
 page.locator('#pageLabel').get_by_text('1 / 2').wait_for()
 page.locator('#docActions').click();page.get_by_role('button',name='Export editable archive…').click()
 with page.expect_download(timeout=20000) as d:page.get_by_role('button',name='Save archive',exact=True).click()
 archive=d.value.path();assert open(archive,'rb').read(4)==b'PK\x03\x04'
 page.locator('#archiveInput').set_input_files({'name':'Recovery.somnb','mimeType':'application/zip','buffer':open(archive,'rb').read()});page.get_by_role('button',name='Restore local copy').click()
 page.get_by_text('Archive restored as an independent local copy.',exact=True).wait_for(timeout=20000);assert page.locator('.document').count()==2
 page.wait_for_function("(()=>{const c=document.querySelector('#baseInkCanvas');return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0)})()")
 page.locator('#docActions').click();page.get_by_role('button',name='Make available offline').click();page.get_by_text('Current copy is available offline.',exact=False).wait_for()
 page.locator('#docActions').click();page.get_by_role('button',name='Move to Trash…').click();page.get_by_role('button',name='Move to Trash',exact=True).click();page.locator('#editor').wait_for(state='hidden');assert page.locator('.document').count()==1
 page.locator('#accountButton').click();page.locator('#trashOpen').click();page.get_by_text('Whole document').wait_for();page.get_by_role('button',name='Restore',exact=True).click();page.get_by_text('Trash is empty',exact=False).wait_for();page.locator('#dialogClose').click();page.locator('#accountClose').click();assert page.locator('.document').count()==2
 # Corrupt archive cannot expose a partial document.
 page.locator('#archiveInput').set_input_files({'name':'Broken.somnb','mimeType':'application/zip','buffer':b'PK\x03\x04bad'});page.get_by_role('button',name='Restore local copy').click();page.get_by_text('Invalid archive size',exact=True).wait_for();assert page.locator('.document').count()==2
 # report() intentionally logs expected invalid import; no uncaught page error.
 assert not errors,errors
 print('PASS real Chromium ink, Trash page/document restore, editable archive download and restore, offline preparation, invalid archive atomicity')
 browser.close()

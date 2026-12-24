import os, threading, http.server, functools
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
    binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
    b=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
    c=b.new_context(viewport={'width':1440,'height':980},accept_downloads=True)
    page=c.new_page(); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    # Native boundary fixture: OCR itself is mocked, actual UI, storage, canvas and PDF export are not.
    page.add_init_script("""localStorage.setItem('workspace.handwriting-language','fr-FR');window.__ocrMode='good';window.__ocrCalls=0;window.Capacitor={Plugins:{HandwritingNative:{status:async()=>({available:true,ready:true,engine:'android-digital-ink'}),recognizeInk:async()=>{window.__ocrCalls++;if(window.__ocrMode==='fail')throw Error('fixture failure');return {candidates:['Hello world','Hella world'],scores:window.__ocrMode==='good'?[.1,4]:[.1,.2]};}}}};""")
    page.goto(f'http://127.0.0.1:{server.server_address[1]}/')
    page.get_by_role('button',name='New notebook').click();page.get_by_label('Name').fill('Automatic cleanup fixture');page.get_by_role('button',name='Create',exact=True).click()
    page.locator('#inkCanvas').wait_for();page.wait_for_timeout(250)
    page.locator('#cleanInk').click();page.get_by_text('No visible handwriting on this page.',exact=True).wait_for()
    assert page.evaluate('window.__ocrCalls')==0
    def draw(points):
        r=page.locator('#inkCanvas').bounding_box()
        def move(x,y):page.mouse.move(r['x']+r['width']*x,r['y']+r['height']*y,steps=4)
        move(*points[0]);page.mouse.down()
        for pt in points[1:]: move(*pt)
        page.mouse.up()
        page.wait_for_timeout(100)
    for x in [.1,.13,.16,.19]:draw([(x,.15),(x+.01,.169),(x+.019,.153)])
    draw([(.1,.4),(.7,.4)])
    def state():
        return page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),lib=await new Library().open(),ink=await InkStore.open(),doc=(await lib.list()).find(d=>d.title==='Automatic cleanup fixture');if(!doc)return null;const raw=await ink.getPage(doc.id,doc.pages[0].id);return{ids:raw.map(s=>s.id).sort(),objects:doc.objects};}""")
    # Wait for exact persisted ink count; no optimistic UI values.
    page.wait_for_function("""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),lib=await new Library().open(),ink=await InkStore.open(),doc=(await lib.list()).find(d=>d.title==='Automatic cleanup fixture');return doc&&(await ink.getPage(doc.id,doc.pages[0].id)).length===5;}""")
    original=state()['ids']
    page.evaluate("window.__ocrMode='uncertain'");page.locator('#cleanInk').click();page.get_by_text('No confidently recognized text lines. Original handwriting unchanged.',exact=True).wait_for();assert state()['objects']==[]
    page.evaluate("window.__ocrMode='fail'");page.locator('#cleanInk').click();page.get_by_text('Recognition failed. Original handwriting unchanged.',exact=True).wait_for();assert state()['ids']==original
    page.evaluate("window.__ocrMode='good'");page.locator('#cleanInk').click();page.get_by_text('Cleaned 1 line.',exact=False).wait_for();assert state()['ids']==original and len(state()['objects'])==1
    page.locator('#undo').click();page.wait_for_timeout(250);assert state()['objects']==[] and state()['ids']==original
    page.locator('#redo').click();page.wait_for_timeout(250);assert len(state()['objects'])==1 and state()['ids']==original
    page.reload();page.locator('#inkCanvas').wait_for();page.wait_for_timeout(400);assert len(state()['objects'])==1 and state()['ids']==original
    page.locator('#exportPDF').click();page.get_by_role('button',name='Prepare PDF',exact=True).click()
    page.get_by_role('button',name='Save PDF',exact=True).wait_for(timeout=120000)
    with page.expect_download() as dl:page.get_by_role('button',name='Save PDF',exact=True).click()
    assert Path(dl.value.path()).read_bytes().startswith(b'%PDF-')
    page.locator('#docActions').click();page.get_by_role('button',name='Restore original handwriting').click();page.get_by_text('Original handwriting restored.',exact=True).wait_for();assert state()['objects']==[] and state()['ids']==original
    assert not errors,errors
    print('PASS: true native-boundary mock UI blank/low-confidence/failure/one-click/undo/redo/reopen/PDF export/restore; raw vectors unchanged')
    b.close()

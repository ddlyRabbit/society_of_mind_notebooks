"""Real Chromium fake microphone; capture is initiated only by a Record click."""
import functools,http.server,os,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
    binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
    browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required'])
    context=browser.new_context(viewport={'width':1200,'height':900},accept_downloads=True,permissions=['microphone'])
    page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script("""window.__tracks=[];window.__micRequests=0;const orig=navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);if(orig)navigator.mediaDevices.getUserMedia=async(...args)=>{window.__micRequests++;let s=await orig(...args);window.__tracks.push(...s.getTracks());return s;};""")
    page.goto(f'http://127.0.0.1:{server.server_address[1]}/')
    page.get_by_role('button',name='New notebook').click();page.get_by_label('Name').fill('Voice test');page.get_by_role('button',name='Create',exact=True).click();page.locator('#inkCanvas').wait_for()
    def open_record():
        if page.locator('#recordAudio').is_visible(): page.locator('#recordAudio').click()
        else:
            page.locator('#moreTools').click()
            page.get_by_role('button',name='Record voice note',exact=True).click()
        page.locator('.object-dialog').wait_for()
    open_record()
    assert page.evaluate('window.__micRequests===0')
    page.locator('.object-dialog').get_by_role('button',name='Record',exact=True).click()
    page.wait_for_function("document.querySelector('.voice-status').textContent.startsWith('Recording')")
    page.wait_for_timeout(1200)
    page.locator('.object-dialog').get_by_role('button',name='Stop and save').click()
    page.wait_for_function("document.querySelector('#toast').textContent.includes('Voice note saved')",timeout=15000)
    assert page.evaluate('window.__tracks.every(t=>t.readyState==="ended")')
    objects="""async()=>{const {Library}=await import('./src/library.js');let lib=new Library();return (await lib.list())[0].objects;}"""
    clips=page.evaluate(objects);assert len(clips)==1 and clips[0]['kind']=='audio' and clips[0]['assetSize']>40
    assert clips[0]['mime'] in ('audio/mp4','audio/wav')
    page.locator('.object-controls').get_by_role('button',name='Play').click()
    page.locator('.voice-player').wait_for();page.wait_for_function("document.querySelector('.voice-player audio').readyState>=2")
    assert page.evaluate("document.querySelector('.voice-player audio').duration>0")
    page.locator('.voice-player').get_by_role('button',name='Close').click()
    # Closing a recording discards it, stops all audio tracks immediately.
    open_record();page.locator('.object-dialog').get_by_role('button',name='Record',exact=True).click();page.wait_for_function("document.querySelector('.voice-status').textContent.startsWith('Recording')")
    page.locator('.object-dialog').get_by_role('button',name='Cancel').click();page.wait_for_timeout(200)
    assert page.evaluate('window.__tracks.every(t=>t.readyState==="ended")');assert len(page.evaluate(objects))==1
    page.reload();page.locator('#inkCanvas').wait_for();assert len(page.evaluate(objects))==1
    page.locator('#exportPDF').click();page.get_by_role('button',name='Prepare PDF',exact=True).click()
    page.get_by_role('button',name='Save PDF',exact=True).wait_for(timeout=120000)
    with page.expect_download() as dl:page.get_by_role('button',name='Save PDF',exact=True).click()
    assert open(dl.value.path(),'rb').read(5)==b'%PDF-'
    assert not errors,errors
    print('PASS: fake-mic explicit Record, private audio, actual playback metadata, cancel stops tracks, reopen and PDF placeholder export')
    browser.close()

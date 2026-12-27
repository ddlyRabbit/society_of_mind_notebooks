"""Jump through real notebook pages and the phone text reader in Chromium."""
import functools, http.server, os, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_flow import returning, page_ready, tab, new_notebook

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(Path(__file__).resolve().parents[1]/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/'

def check(page,area,buttons,touch):
    up=buttons.get_by_role('button',name='Jump to start',include_hidden=True)
    down=buttons.get_by_role('button',name='Jump to end',include_hidden=True)
    assert up.is_hidden() and down.is_hidden()
    def jump(button,end):
        button.tap() if touch else button.click()
        page.wait_for_function('(a)=>Math.abs(a.scrollHeight-a.scrollTop-a.clientHeight)<2' if end else '(a)=>a.scrollTop===0',arg=area.element_handle(),timeout=2400)
        page.wait_for_timeout(330)
        assert up.is_visible()==end and down.is_visible()!=end
    area.evaluate('a=>a.scrollTop=180')
    up.wait_for();down.wait_for()
    page.wait_for_timeout(230)
    if os.getenv('SHOTS'):
        page.screenshot(path=str(Path(os.environ['SHOTS'])/('jump-'+str(page.viewport_size['width'])+('-read' if area.evaluate('e=>e.tagName')=='DIALOG' else '')+'.png')))
    jump(down,True)
    jump(up,False)
    assert area.evaluate('a=>a.scrollTop')==0
    down.wait_for(state='hidden',timeout=3000)
    assert buttons.evaluate("e=>[...e.children].every(b=>getComputedStyle(b).pointerEvents==='none')")

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
    for w,h,touch in [(393,852,True),(834,1112,True),(1280,800,True),(1360,900,False)]:
        context=returning(browser.new_context(viewport={'width':w,'height':h},has_touch=touch,is_mobile=touch,service_workers='block',color_scheme='dark' if w==834 else 'light',**({'user_agent':'Mozilla/5.0 (Linux; Android 16) Mobile'} if touch else {})))
        page=context.new_page();page.set_default_timeout(5500)
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(url);page.wait_for_function("!!document.querySelector('#newNotebook').onclick")
        page.evaluate("""async()=>{
          const {Library}=await import('./src/library.js'),{createTextObject}=await import('./src/objects.js'),l=await new Library().open();
          await l.createFilledNotebook('Field notes',Array.from({length:10},(_,i)=>[createTextObject('Page '+(i+1)+'\\n'+('Field notes about the afternoon walk. '.repeat(4)))]));
          l.db.close()
        }""")
        page.reload();page_ready(page);page.wait_for_timeout(350)
        check(page,page.locator('#pageArea'),page.locator('#editor>.scroll-jumps'),touch)
        assert page.locator('#docName').bounding_box()['y']>=page.locator('.bar').bounding_box()['height']-1
        if w==393:
            # Interrupt the phone's own fling while it is still moving.
            cdp=context.new_cdp_session(page)
            def touch_event(kind,y=None):
                cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[] if y is None else [{'id':1,'x':152,'y':y}]})
            touch_event('touchStart',461)
            for y in (448,425,385,320):touch_event('touchMove',y)
            touch_event('touchEnd')
            page.locator('#editor>.scroll-jumps button').first.tap()
            page.wait_for_timeout(900)
            assert page.locator('#pageArea').evaluate('a=>a.scrollTop')==0
            tab(page,'page');page.locator('#phoneRead').tap()
            check(page,page.locator('.phone-reader'),page.locator('.phone-reader .scroll-jumps'),True)
            page.get_by_role('button',name='Close reading view').tap()
            new_notebook(page)
            page.wait_for_timeout(300)
            short=page.locator('#pageArea')
            assert short.evaluate('a=>a.scrollHeight===a.clientHeight')
            short.evaluate("a=>a.dispatchEvent(new Event('scroll'))")
            assert page.locator('#editor>.scroll-jumps button:visible').count()==0
        assert not errors,errors
        print('PASS scroll jumps, both boundaries and fade',w,flush=True)
        context.close()
    browser.close()
server.shutdown()

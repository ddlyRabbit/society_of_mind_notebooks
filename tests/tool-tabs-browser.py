"""Insert picks the text cursor, Draw brings back the tool used there, Page changes nothing."""
import functools, http.server, os, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_flow import new_notebook, returning, page_ready


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_): pass


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(Path(__file__).resolve().parent.parent / 'web')))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_address[1]}/'
STROKES = "async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js');const l=await new Library().open(),i=await InkStore.open(),d=await l.get(await l.cacheState('resume:library'));return (await i.getPage(d.id,d.pages[0].id)).map(s=>[s.tool,s.color,s.width])}"
SIZES = {'phone': dict(viewport={'width': 393, 'height': 852}, has_touch=True), 'tablet': dict(viewport={'width': 834, 'height': 1112}, has_touch=True),
         'computer': dict(viewport={'width': 1440, 'height': 900})}

with sync_playwright() as p:
    engine = os.environ.get('ENGINE', 'chromium')
    options = {'executable_path': os.environ.get('CHROMIUM'), 'args': ['--no-sandbox']} if engine == 'chromium' else {}
    browser = getattr(p, engine).launch(**options)
    for size, extra in SIZES.items():
        for hand in ('mouse', 'touch', 'pen'):
            if hand == 'touch' and not extra.get('has_touch'): continue
            context = returning(browser.new_context(**extra)); page = context.new_page(); page.set_default_timeout(15000); errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
            page.goto(url); page.locator('#newNotebook').wait_for(); page.wait_for_timeout(500); new_notebook(page, 'Tabs')
            if size != 'computer' and page.locator('#closeLibrary').is_visible(): page.locator('#closeLibrary').click()
            page.wait_for_timeout(400)

            def press(selector):
                spot = page.locator(selector)
                if hand == 'mouse': spot.click()
                elif hand == 'touch': spot.tap()
                else:
                    # A pen press as the browser reports it, then the click it makes.
                    spot.evaluate("e=>{const r=e.getBoundingClientRect(),o={bubbles:true,cancelable:true,composed:true,pointerType:'pen',pointerId:7,isPrimary:true,button:0,clientX:r.x+r.width/2,clientY:r.y+r.height/2};e.dispatchEvent(new PointerEvent('pointerdown',{...o,buttons:1,pressure:.5}));e.dispatchEvent(new PointerEvent('pointerup',o));e.click()}")

            def tab(name): press(f'.bar-tabs [data-show={name}]')

            def on(): return page.evaluate("['pen','highlighter','eraser','lasso','pan','insertText'].filter(id=>document.getElementById(id).getAttribute('aria-pressed')==='true').join()")

            def stroke(y):
                box = page.locator('#inkCanvas').bounding_box(); x0, y0 = box['x'] + box['width'] * .3, box['y'] + y
                if hand == 'mouse':
                    page.mouse.move(x0, y0); page.mouse.down(); page.mouse.move(x0 + 60, y0 + 12, steps=5); page.mouse.up()
                else:
                    page.evaluate("""([type,x,y])=>{const c=document.querySelector('#inkCanvas');c.setPointerCapture=()=>{};c.releasePointerCapture=()=>{};c.hasPointerCapture=()=>false;const f=(n,i,b)=>c.dispatchEvent(new PointerEvent(n,{bubbles:true,cancelable:true,composed:true,pointerType:type,pointerId:9,isPrimary:true,button:n==='pointermove'?-1:0,buttons:b,pressure:b?.5:0,clientX:x+i*12,clientY:y+i*2}));f('pointerdown',0,1);for(let i=1;i<6;i++)f('pointermove',i,1);f('pointerup',5,0)}""", [hand, x0, y0])
                page.wait_for_timeout(350)

            assert page.locator('.bar-tabs [data-show=insert]').is_visible(), size + ' shows the tabs'
            assert on() == 'pen'
            page.evaluate("document.querySelector('#width').value='7'")
            press('.swatch[data-color="#ff3b30"]')
            for tool in ('pen', 'highlighter', 'eraser', 'lasso'):
                press('#' + tool); assert on() == tool
                tab('page'); assert on() == tool, 'Page changes nothing'
                tab('insert'); assert on() == 'insertText', 'Insert types'
                tab('insert'); assert on() == 'insertText'
                tab('page'); assert on() == 'insertText', 'Page changes nothing after Insert'
                tab('draw'); assert on() == tool, f'Draw brings back the {tool}, not {on()}'
                tab('insert'); tab('draw'); assert on() == tool
                tab('draw'); assert on() == tool
            # What is drawn after coming back has the old colour and width.
            press('#highlighter'); stroke(150); tab('insert'); tab('draw'); stroke(200)
            press('#pen'); stroke(250); tab('insert'); tab('page'); tab('draw'); stroke(300)
            strokes = page.evaluate(STROKES)
            if hand == 'touch':
                assert not strokes, 'A finger must only navigate, even before first pen contact'
            else:
                assert [s[:2] for s in strokes] == [['highlighter', '#ffcc00']] * 2 + [['pen', '#ff3b30']] * 2, strokes
                assert strokes[0] == strokes[1] and strokes[2] == strokes[3], strokes
            # Insert really types where the page is pressed, and draws nothing.
            tab('insert'); stroke(350)
            if hand == 'touch': assert not page.locator('.text-box').count(), 'Dragging must not start typing'
            box = page.locator('#inkCanvas').bounding_box()
            if hand == 'touch': page.touchscreen.tap(box['x'] + box['width'] * .3, box['y'] + 420)
            else: page.mouse.click(box['x'] + box['width'] * .3, box['y'] + 420)
            page.keyboard.type('typed here'); tab('draw'); assert on() == 'pen'; page.wait_for_timeout(400)
            typed = page.evaluate("async()=>{const {Library}=await import('/src/library.js');const l=await new Library().open(),d=await l.get(await l.cacheState('resume:library'));return JSON.stringify(d)}")
            assert 'typed here' in typed, 'the text is kept'
            assert len(page.evaluate(STROKES)) == len(strokes), 'Insert draws nothing'
            assert not errors, errors
            print('PASS', engine, size, hand); context.close()
    browser.close()
server.shutdown()

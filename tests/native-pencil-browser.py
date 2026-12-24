import os,threading,http.server,functools
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
    binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
    b=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
    page=b.new_page(viewport={'width':1440,'height':980});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script("""window.__pencil={enabled:true};window.learnPencilHost={register:(canvas,callback,options)=>{Object.assign(window.__pencil,{canvas,callback,options});return()=>delete window.__pencil.callback},isCaptureEnabled:canvas=>window.__pencil.enabled&&canvas===window.__pencil.canvas,refresh:()=>{}};""")
    page.goto(f'http://127.0.0.1:{server.server_address[1]}/')
    page.get_by_role('button',name='New notebook').click();page.get_by_label('Name').fill('Native pencil fixture');page.get_by_role('button',name='Create',exact=True).click()
    page.locator('#inkCanvas').wait_for();page.wait_for_function('window.__pencil.options.active()')
    def send(phase,samples,epoch=1,pointer=-1001):
        page.evaluate("""([phase,samples,epoch,pointer])=>window.__pencil.callback({phase,regionId:'fixture',epoch,pointerId:pointer,samples:samples.map(([x,y,pressure,time])=>({x,y,pressure,time,altitude:.6,azimuth:0}))})""",[phase,samples,epoch,pointer])
    def docstate():
        return page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),lib=await new Library().open(),ink=await InkStore.open(),doc=(await lib.list()).find(d=>d.title==='Native pencil fixture');return doc?await ink.getPage(doc.id,doc.pages[0].id):[];}""")
    send('begin',[[.2,.2,.2,1]])
    # Duplicate DOM Pencil events must be suppressed while capture is acknowledged.
    page.evaluate("""()=>{const c=document.querySelector('#inkCanvas');for(const type of ['pointerdown','pointermove','pointerup'])c.dispatchEvent(new PointerEvent(type,{pointerId:44,pointerType:'pen',button:0,clientX:100,clientY:100,bubbles:true,pressure:.9}));}""")
    send('move',[[.23,.23,.4,2],[.27,.28,.8,3]])
    send('end',[[.3,.31,.9,4]])
    page.wait_for_timeout(400);strokes=docstate();assert len(strokes)==1,strokes
    assert len(strokes[0]['points'])==4,strokes
    assert [round(pt['pressure'],2) for pt in strokes[0]['points']]==[.2,.4,.8,.9],strokes
    assert all(abs(pt['x']-x)<.002 for pt,x in zip(strokes[0]['points'],[.2,.23,.27,.3])),strokes
    # Native epoch cancellation and stale end do not leave a partial stroke.
    send('begin',[[.5,.5,.6,10]],2)
    send('move',[[.55,.6,.7,11]],2)
    send('cancel',[],2);send('end',[[.6,.7,.8,12]],2)
    page.wait_for_timeout(200);assert len(docstate())==1
    # Opening a modal/context invalidates active native gesture.
    send('begin',[[.55,.55,.6,20]],3);send('move',[[.6,.7,.8,21]],3)
    page.locator('#docActions').click();send('end',[[.7,.8,.9,22]],3)
    page.locator('#dialogClose').click();page.wait_for_timeout(200);assert len(docstate())==1
    # Once host does not acknowledge capture, actual browser pen events work.
    page.evaluate('window.__pencil.enabled=false')
    r=page.locator('#inkCanvas').bounding_box();x=r['x']+.2*r['width'];y=r['y']+.5*r['height']
    cdp=page.context.new_cdp_session(page)
    for kind,dx,dy,buttons in [('mousePressed',0,0,1),('mouseMoved',20,15,1),('mouseReleased',40,25,0)]:
        cdp.send('Input.dispatchMouseEvent',{'type':kind,'x':x+dx,'y':y+dy,'button':'left','buttons':buttons,'clickCount':1,'pointerType':'pen','force':.7})
    page.wait_for_timeout(400);assert len(docstate())==2,docstate()
    # Registration acknowledgement arriving halfway through a fallback DOM stroke
    # must not swallow the matching DOM up and leave editor stuck.
    page.evaluate('window.__pencil.enabled=false')
    cdp.send('Input.dispatchMouseEvent',{'type':'mousePressed','x':x+50,'y':y+35,'button':'left','buttons':1,'clickCount':1,'pointerType':'pen','force':.5})
    page.evaluate('window.__pencil.enabled=true')
    cdp.send('Input.dispatchMouseEvent',{'type':'mouseMoved','x':x+70,'y':y+50,'button':'left','buttons':1,'pointerType':'pen','force':.8})
    cdp.send('Input.dispatchMouseEvent',{'type':'mouseReleased','x':x+85,'y':y+60,'button':'left','buttons':0,'clickCount':1,'pointerType':'pen'})
    page.wait_for_timeout(400);assert len(docstate())==3,docstate()
    # UIKit can deliver an empty coalesced end after the last sample.
    send('begin',[[.7,.2,.4,30]],4,-1004);send('move',[[.72,.23,.8,31]],4,-1004);send('end',[],4,-1004)
    page.wait_for_timeout(350);assert len(docstate())==4,docstate()
    assert not errors,errors
    print('PASS native Pencil bridge coalesced samples, exact pressure, duplicate DOM suppression, cancel/epoch/modal invalidation and real DOM pen fallback')
    b.close()

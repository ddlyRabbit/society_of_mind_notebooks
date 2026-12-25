"""Real browser layout-only library drawer; isolated local fixtures, no cloud."""
import os,threading,http.server,functools,json
from pathlib import Path
from playwright.sync_api import sync_playwright
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(Path(__file__).resolve().parent.parent/'web')));threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
key='som-library-drawer-layout-v1'
state="""async()=>{const {Library}=await import('/src/library.js'),l=await new Library().open();return await l.list();}"""
def width(page,sel):return page.locator(sel).bounding_box()['width']
def ready(page):page.wait_for_function("document.querySelector('#pageFrame').dataset.pageReady==='true'")
def expected(page,show):
 assert page.locator('#library').is_visible()==show
 assert page.locator('#libraryToggle').get_attribute('aria-expanded')==str(show).lower()
def new_note(page):
 page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)")
 page.locator('#folderFilter').select_option(value='@unfiled');page.locator('#newNotebook').click();ready(page)
def mark(page):
 r=page.locator('#inkCanvas').bounding_box();x=r['x']+r['width']*.35;y=r['y']+r['height']*.3
 page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+40,y+30,steps=7);page.mouse.up();page.wait_for_function("document.querySelector('#baseInkCanvas').getContext('2d').getImageData(0,0,document.querySelector('#baseInkCanvas').width,document.querySelector('#baseInkCanvas').height).data.some((v,i)=>i%4===3&&v>0)")
def ink(page):return page.evaluate("document.querySelector('#baseInkCanvas').getContext('2d').getImageData(0,0,document.querySelector('#baseInkCanvas').width,document.querySelector('#baseInkCanvas').height).data.some((v,i)=>i%4===3&&v>0)")
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path=os.environ['CHROMIUM'],args=['--no-sandbox','--disable-dev-shm-usage'])
  for name,w,h,touch in [('desktop',1280,900,False),('tablet landscape',1024,640,True),('phone portrait',393,852,True)]:
   c=b.new_context(viewport={'width':w,'height':h},is_mobile=touch,has_touch=touch,color_scheme='dark' if touch else 'light');c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort());page=c.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.add_init_script("localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}))");page.goto(base);page.wait_for_function("document.body.classList.contains('library-empty')&&document.body.classList.contains('standalone-library-drawer')")
   expected(page,True);new_note(page);expected(page,w>720)
   mark(page);ready(page);before=page.evaluate(state);assert len(before)==1
   toggle=page.locator('#libraryToggle');grip=page.locator('#libraryResize')
   if w>720:
    assert width(page,'#library')==300 and grip.is_visible();old=width(page,'#main')
    r=grip.bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2
    if touch:
     session=c.new_cdp_session(page);session.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]});session.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+100,'y':y}]});session.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
    else:page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+100,y,steps=12);page.mouse.up()
    page.wait_for_function("document.querySelector('#library').getBoundingClientRect().width===400")
    ready(page);assert width(page,'#main')==old-100 and ink(page)
    grip.focus();page.keyboard.press('ArrowRight');assert width(page,'#library')==416
    page.keyboard.press('End');assert width(page,'#library')==540
    page.keyboard.press('Home');assert width(page,'#library')==240
    page.keyboard.press('ArrowRight');expected_width=256;assert width(page,'#library')==expected_width
    toggle.click();expected(page,False);assert not grip.is_visible() and width(page,'#main')==w;ready(page);assert ink(page)
    page.reload();ready(page);expected(page,False);assert width(page,'#main')==w and ink(page)
    toggle.click();expected(page,True);assert width(page,'#library')==expected_width;ready(page);assert ink(page)
    page.set_viewport_size({'width':760,'height':h});assert width(page,'#library')<=400;page.set_viewport_size({'width':w,'height':h});assert width(page,'#library')==expected_width
    assert json.loads(page.evaluate(f'localStorage.getItem({key!r})'))=={'width':expected_width,'hidden':False}
   else:
    assert not grip.is_visible() and width(page,'#main')==w
    toggle.tap();expected(page,True);assert width(page,'#library')==w
    page.locator('#closeLibrary').tap();expected(page,False);assert width(page,'#main')==w and ink(page)
    toggle.tap();expected(page,True);page.locator('#documents').locator('button').first.tap();ready(page);expected(page,False);assert ink(page)
    assert page.evaluate(f'localStorage.getItem({key!r})') is None
   after=page.evaluate(state);assert [d['id'] for d in before]==[d['id'] for d in after];assert [(d['pages'],d.get('sections')) for d in before]==[(d['pages'],d.get('sections')) for d in after];assert not errors,errors
   print('PASS',name,'actual drawer hide/open, canvas geometry+ink, width/keyboard/touch/persistence where applicable, no content mutation',flush=True);c.close()
  b.close()
finally:server.shutdown()

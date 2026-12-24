"""Five-step first-run tour in actual Notebooks app, not a mock UI."""
import functools,http.server,os,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 for width,height,dark in [(1280,900,False),(390,844,True),(320,568,False),(568,320,True)]:
  page=browser.new_page(viewport={'width':width,'height':height},color_scheme='dark' if dark else 'light',has_touch=width<800)
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(base);panel=page.get_by_role('dialog',name='Choose where notes live');panel.wait_for()
  assert panel.get_attribute('aria-modal')=='false'
  assert page.locator('#cloudOpen.som-tour-highlight').count()==1
  assert page.locator('#documents .document').count()==0
  before=page.evaluate("JSON.stringify(Object.fromEntries(Object.keys(localStorage).filter(k=>!k.includes('-tour-v')).sort().map(k=>[k,localStorage.getItem(k)])))")
  card=page.locator('.som-tour');assert card.get_by_role('button',name='Skip tour').is_enabled()
  for i in range(1,6):
   card.get_by_text(f'Quick tour · {i} of 5').wait_for()
   b=card.bounding_box();assert b and b['x']>=0 and b['y']>=0 and b['x']+b['width']<=width+1 and b['y']+b['height']<=height+1,(b,width,height)
   card.get_by_role('button',name='Finish' if i==5 else 'Next').click()
  card.wait_for(state='hidden');assert page.locator('.som-tour-highlight').count()==0
  assert page.locator('#documents .document').count()==0
  assert page.evaluate("JSON.stringify(Object.fromEntries(Object.keys(localStorage).filter(k=>!k.includes('-tour-v')).sort().map(k=>[k,localStorage.getItem(k)])))")==before
  page.reload();card.wait_for(state='hidden')
  replay=page.locator('[data-som-tour-replay]')
  if not replay.is_visible():page.locator('#libraryToggle').click()
  replay.click();assert card.locator('h2').evaluate('(e)=>e===document.activeElement')
  page.keyboard.press('Escape');card.wait_for(state='hidden');assert replay.evaluate('(e)=>e===document.activeElement')
  replay.click();card.get_by_role('button',name='Next').click();card.get_by_role('button',name='Later').click();card.wait_for(state='hidden')
  assert replay.inner_text()=='Resume tour';replay.click();card.get_by_text('Quick tour · 2 of 5').wait_for()
  card.get_by_role('button',name='Skip tour').click();page.reload();card.wait_for(state='hidden')
  assert not errors,errors;page.close()
 # Embedded course editor must not display a second independent tour.
 page=browser.new_page();page.goto(base)
 page.evaluate(f"let f=document.createElement('iframe');f.src='{base}?embed=1';document.body.append(f)")
 frame=page.frame_locator('iframe');frame.locator('#library').wait_for(state='attached')
 assert frame.locator('.som-tour').count()==0
 browser.close()
print('PASS Notebooks actual first-run tour: responsive portrait/landscape, dark, 5 steps, keyboard, local persistence, no notebook creation and no embedded tour.')

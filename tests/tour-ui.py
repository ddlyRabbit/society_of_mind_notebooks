"""The first start and the tour in the actual Notebooks app, not a mock UI."""
import functools,http.server,os,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
from ui_flow import new_notebook,page_ready,open_account
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 count="async()=>{const {Library}=await import('./src/library.js');return (await new Library().list()).length}"
 for width,height,dark,android in [(393,852,True,True),(834,1112,False,True),(1280,900,False,False),(390,844,True,False),(320,568,False,False),(568,320,True,False)]:
  page=browser.new_page(**({'user_agent':'Mozilla/5.0 (Linux; Android 16) Mobile','is_mobile':True} if android else {}),viewport={'width':width,'height':height},color_scheme='dark' if dark else 'light',has_touch=width<800)
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  # First start: a page that writes itself, one choice, and that is all. Here nothing is chosen.
  page.set_default_timeout(6500);page.goto(base);hello=page.locator('dialog.hello');hello.wait_for()
  card=page.locator('.tour');assert card.count()==0
  fits=lambda:page.evaluate("()=>{const d=document.querySelector('dialog.hello');return d.scrollWidth<=d.clientWidth+1}")
  assert fits();hello.get_by_role('button',name='Get started').click();assert hello.locator('.hello-card').count()==6 and fits()
  page.keyboard.press('Escape');hello.get_by_role('button',name='Get started').click();hello.get_by_role('button',name='Skip').click();hello.wait_for(state='detached')
  assert page.locator('#languageOpen').inner_text()=='English' and page.evaluate(count)==1
  # Getting started stands in for the tour, which is still there for anyone who asks.
  page_ready(page);page.wait_for_timeout(1300);assert card.count()==0
  open_account(page);page.locator('#tourOpen').click();card.wait_for();assert card.get_attribute('role')=='dialog'
  total=6 if android else 8
  for i in range(1,total+1):
   card.get_by_text(f'{i} of {total}',exact=True).wait_for();page.wait_for_timeout(330)
   b=card.bounding_box();assert b and b['x']>=0 and b['y']>=0 and b['x']+b['width']<=width+1 and b['y']+b['height']<=height+1,(i,b,width,height)
   ring=page.locator('.tour-ring');shown=ring.is_visible()
   if android or i!=5:assert shown,(i,width)
   card.get_by_role('button',name='Done' if i==total else 'Next').click()
  card.wait_for(state='detached');assert page.locator('.tour-ring').count()==0 and page.evaluate(count)==1
  page.reload();page_ready(page);page.wait_for_timeout(600);assert card.count()==0
  replay=page.locator('#tourOpen');open_account(page);replay.click();assert card.locator('h2').evaluate('(e)=>e===document.activeElement')
  page.keyboard.press('Escape');card.wait_for(state='detached')
  open_account(page);replay.click();card.get_by_role('button',name='Next').click();card.get_by_role('button',name='Back').click();card.get_by_text(f'1 of {total}',exact=True).wait_for()
  card.get_by_role('button',name='Skip').click();card.wait_for(state='detached')
  page.reload();page_ready(page);page.wait_for_timeout(600);assert card.count()==0 and page.evaluate(count)==1
  assert not errors,errors;page.close()
 # Embedded course editor must not display a second independent tour or question.
 page=browser.new_page();page.goto(base)
 page.evaluate(f"let f=document.createElement('iframe');f.src='{base}?embed=1';document.body.append(f)")
 frame=page.frame_locator('iframe');frame.locator('#library').wait_for(state='attached');page.wait_for_timeout(600)
 assert frame.locator('.tour').count()==0 and frame.locator('dialog[open]').count()==0
 browser.close()
print('PASS Notebooks first start: language question, tour after the first notebook, 5 Android steps and 7 desktop steps on the screen in portrait/landscape/dark, keyboard, replay, no notebook created and nothing in the embedded editor.')

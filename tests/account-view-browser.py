"""One account button on the web and on computers. Phones and tablets keep the drawer they had.

The photo, signing in and a failed sync are in site-src/app/check/account.mjs, and the
real Ubuntu app in desktop/tests/account.cjs.
"""
import functools,http.server,os,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_flow import returning,new_notebook,open_library,open_account
root=Path(__file__).resolve().parent.parent/'web'
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*_): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root)));threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
APP="globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'%s',Plugins:{WorkspaceNative:{addListener:async()=>({remove:async()=>{}}),secureGet:async()=>({value:null}),getSecret:async()=>({value:null}),setSecret:async()=>({ok:true}),deleteSecret:async()=>({ok:true})}}};"
FOOTER=['languageOpen','trashOpen','tourOpen','accountOpen','exportAll','updatesOpen','networkState']
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM') or None,args=['--no-sandbox'])
 def start(platform=None,size=(1280,900),touch=False):
  page=returning(browser.new_context(viewport={'width':size[0],'height':size[1]},has_touch=touch)).new_page();page.set_default_timeout(10000);page.errors=[];page.on('pageerror',lambda e:page.errors.append(str(e)))
  if platform:page.add_init_script(APP%platform)
  page.goto(base);new_notebook(page,'Moon notes');return page
 for platform,size in [('android',(412,915)),('android',(1480,924)),('ios',(390,844)),('ios',(1194,834))]:
  page=start(platform,size,True);open_library(page)
  assert page.locator('#accountButton,#accountView').count()==0,platform
  assert page.evaluate("[...document.querySelector('#library>footer').children].map(n=>n.id)")==FOOTER,platform
  assert page.evaluate("[...document.querySelector('#library>.storage-panel').children].map(n=>n.id)")==['storagePanel','localAIPanel','importObsidian'],platform
  assert page.locator('#documents').is_visible()
  options=['#trashOpen','#exportAll','#importObsidian']
  if platform=='android':
   assert page.locator('#accountsMenu').is_visible()
   for q in options:assert page.locator(q).is_hidden(),(platform,q)
   open_account(page)
   assert page.locator('#documents').is_hidden()
  else:
   assert page.evaluate("[...document.querySelector('.asidehead').children].map(n=>n.id||n.textContent)")==['Notebooks','closeLibrary'],platform
  for q in options:assert page.locator(q).is_visible(),(platform,q)
  assert page.locator('#accountOpen').inner_text()==('About' if platform=='ios' else 'Account') and not page.errors,page.errors
  page.context.close();print('PASS',platform,size[0],'keeps its drawer',flush=True)
 for platform in ['linux','macos',None]:
  page=start(platform);open_library(page)
  for q in ['#trashOpen','#exportAll','#importObsidian','#storagePanel','#tourOpen','#languageOpen','#updatesOpen','#networkState']:assert not page.locator(q).is_visible(),(platform,q)
  button=page.locator('#accountButton');assert button.get_attribute('aria-label')=='Account' and button.locator('svg').count()==1
  button.click();assert page.evaluate('document.activeElement.id')=='accountClose' and not page.locator('#documents').is_visible() and not page.locator('#newNotebook').is_visible()
  for q in ['#trashOpen','#exportAll','#importObsidian','#storagePanel','#tourOpen','#languageOpen','#updatesOpen','#networkState','#accountOpen']:assert page.locator(q).is_visible(),(platform,q)
  assert page.locator('#accountView').evaluate('e=>e.scrollWidth<=e.clientWidth')
  # Each option still does what it did.
  page.locator('#languageOpen').click();page.get_by_role('heading',name='Your language').wait_for();page.keyboard.press('Escape');page.locator('#dialog').wait_for(state='hidden')
  page.locator('#accountOpen').click();page.get_by_role('heading',name='Society of Mind account').wait_for();page.keyboard.press('Escape');page.locator('#dialog').wait_for(state='hidden')
  assert page.locator('#accountView').is_visible()
  if platform is None:
   # The line about a finished export stays until the view is closed.
   with page.expect_download():page.locator('#exportAll').click()
   line=page.locator('#exportStatus',has_text='Exported 1 document');line.wait_for();page.locator('#accountClose').click();assert not page.locator('#exportStatus').is_visible() and page.locator('#documents').is_visible();button.click()
  page.locator('#exportAll').focus();page.keyboard.press('Escape');assert page.locator('#documents').is_visible() and page.evaluate('document.activeElement.id')=='accountButton'
  # The tour shows the options where they are now, and puts the notebooks back.
  open_account(page);page.locator('#tourOpen').click();card=page.locator('.tour')
  for i in range(1,9):
   card.get_by_text(f'{i} of 8',exact=True).wait_for();page.wait_for_timeout(330)
   if i in (6,7):assert page.locator('#documents').is_visible() and page.locator('.tour-ring').is_visible()
   if i==8:assert page.locator('#accountView').is_visible() and page.locator('.tour-ring').is_visible()
   card.get_by_role('button',name='Done' if i==8 else 'Next').click()
  card.wait_for(state='detached');assert page.locator('#documents').is_visible() and not page.locator('#accountView').is_visible() and page.evaluate('document.activeElement.id')=='accountButton'
  assert not page.errors,page.errors;page.context.close();print('PASS',platform or 'web','has one account button',flush=True)
 # Embedded in a course there is no account of its own.
 page=browser.new_page();page.goto(base);page.evaluate(f"let f=document.createElement('iframe');f.src='{base}?embed=1';document.body.append(f)")
 frame=page.frame_locator('iframe');frame.locator('#library').wait_for(state='attached');page.wait_for_timeout(600);assert frame.locator('#accountButton').count()==0
 browser.close()
print('PASS account button')

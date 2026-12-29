"""Exercise real Notebooks Account UI; synthetic native adapter, no user account."""
import functools,http.server,os,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_flow import returning
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 errors=[];page=returning(browser.new_context()).new_page();page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(f'http://127.0.0.1:{server.server_address[1]}/')
 page.get_by_role('button',name='Account',exact=True).click();page.get_by_role('button',name='Society of Mind account').click()
 page.get_by_text('Sign-in is available in the installed mobile apps.',exact=False).wait_for()
 assert not page.get_by_role('button',name='Sign in with Google').count()
 page.close()
 for platform in ['android','ios']:
  page=returning(browser.new_context()).new_page();page.on('pageerror',lambda e:errors.append(str(e)))
  page.add_init_script("""
  window.calls=[];window.changes=0;addEventListener('som-account-change',()=>changes++);
  let session=null;const id='ed6ca881-0d79-4aa8-bdb1-9358179aad21';
  window.Capacitor={getPlatform:()=> %s,isNativePlatform:()=>true,Plugins:{
   WorkspaceNative:{addListener:async()=>{},takeIncomingShare:async()=>({})},
   AccountNative:{
    getSession:async()=>session||{},
    signIn:async input=>{calls.push(['signIn',input]);session={canonicalId:id,user:{canonicalId:id,login:'Fixture',appleLinked:input.provider==='apple',...(input.provider==='google'?{googleSub:'fixture'}:{})}};return session},
    requestMembership:async input=>{calls.push(['requestMembership',input]);return {active:false}},
    signOut:async()=>{calls.push(['signOut']);session=null},
    deleteAccount:async input=>{calls.push(['deleteAccount',input]);session=null;return {status:'queued',ticket:'fixture-private-receipt'}}
   }
  }};
  """%repr(platform))
  page.goto(f'http://127.0.0.1:{server.server_address[1]}/')
  # The phone and tablet apps keep it under Accounts.
  def open_accounts():page.wait_for_function("!!document.querySelector('#newNotebook')?.onclick");page.locator('#accountsMenu').click()
  if platform=='ios':
   # The first iPhone version has no account of ours: a window with links instead.
   open_accounts();page.get_by_role('button',name='About',exact=True).click();page.get_by_role('heading',name='About Notebooks').wait_for()
   assert page.locator('#dialog a').all_text_contents()==['Learn, our free courses','Privacy','Support'],page.locator('#dialog').inner_text()
   assert not page.get_by_role('button',name='Sign in').count() and not page.get_by_role('button',name='Account',exact=True).count()
   page.close();continue
  open_accounts()
  page.get_by_role('button',name='Account',exact=True).click()
  # Google is the only sign-in, on every platform.
  page.get_by_role('button',name='Sign in with Google').wait_for()
  assert not page.get_by_role('button',name='Apple').count()
  page.get_by_role('button',name='Sign in with Google').click()
  page.get_by_text('Signed in: Fixture').wait_for()
  assert page.evaluate('changes')==1
  assert page.evaluate('somAccount.getMembershipSession().then(x=>x.canonicalId)')=='ed6ca881-0d79-4aa8-bdb1-9358179aad21'
  assert page.evaluate("somAccount.requestMembership('/membership/v1/status')")=={'active':False}
  assert page.evaluate("somAccount.requestMembership('/outside').then(()=>false,()=>true)")
  assert not page.get_by_role('button',name='Apple').count()
  page.get_by_text('Delete account',exact=True).click()
  delete=page.get_by_role('button',name='Request permanent deletion');assert delete.is_disabled()
  page.get_by_label('Type DELETE MY ACCOUNT').fill('DELETE MY ACCOUNT')
  delete.click();page.get_by_text('Deletion queued.',exact=False).wait_for()
  assert page.get_by_text('fixture-private-receipt',exact=False).count()==1
  assert page.evaluate('changes')==2
  assert page.evaluate('somAccount.getMembershipSession()') is None
  assert page.evaluate("calls.filter(x=>x[0]==='deleteAccount')")==[['deleteAccount',{'confirm':'DELETE MY ACCOUNT'}]]
  page.close()
 assert not errors,errors
 browser.close()
print('PASS Notebooks actual account UI on web/Android/iOS bridge fixtures, no browser auth, metadata-only membership and explicit deletion receipt.')

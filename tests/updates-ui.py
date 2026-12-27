"""Exercise the actual App updates entry point using deterministic native bridge fixtures."""
import functools,http.server,os,threading
from pathlib import Path
from playwright.sync_api import sync_playwright

server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
from ui_flow import returning,open_account
with sync_playwright() as p:
    binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
    browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
    # Browser version does not install code.
    page=returning(browser.new_context()).new_page()
    errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
    page.goto(base);page.get_by_role('button',name='Account',exact=True).click();page.get_by_role('button',name='Updates',exact=True).click()
    page.get_by_text('This is the browser version.',exact=False).wait_for()
    assert page.get_by_role('button',name='Install update').count()==0
    page.close()
    # Android direct update: simulated native download, one failed attempt, then
    # permission handoff and installer. Never install without an explicit click.
    page=returning(browser.new_context()).new_page();page.on('pageerror',lambda error:errors.append(str(error)))
    page.add_init_script("""
      localStorage.setItem('notebooks-update-checked-at',String(Date.now()));
      window.updateCalls=[];let tries=0,installs=0;
      window.Capacitor={getPlatform:()=> 'android', isNativePlatform:()=>true, Plugins:{WorkspaceNative:{addListener:async()=>{},takeIncomingShare:async()=>({})},UpdateNative:{
        check:async()=>{updateCalls.push('check');return {channel:'direct',status:'available',installedVersion:'1.0.0',version:'1.0.1',notes:'<b>Plain text release notes</b>',size:52428800}},
        download:async()=>{updateCalls.push('download');if(!tries++)throw Error('Download failed; try again.');return {channel:'direct',status:'ready',version:'1.0.1'}},
        install:async()=>{updateCalls.push('install');return {channel:'direct',status:installs++?'installerOpened':'permissionRequired'}}
      }}};
    """)
    page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)");open_account(page);page.get_by_role('button',name='Updates',exact=True).click()
    page.get_by_role('button',name='Download update').wait_for()
    assert page.locator('.update-notes').text_content()=='<b>Plain text release notes</b>'
    assert page.locator('.update-notes b').count()==0
    assert page.evaluate('updateCalls')==['check']
    page.get_by_role('button',name='Download update').click()
    page.get_by_text('Download failed; try again.').wait_for()
    assert page.evaluate('updateCalls')==['check','download']
    page.get_by_role('button',name='Download update').click()
    page.get_by_role('button',name='Install update').wait_for()
    assert page.evaluate('updateCalls')==['check','download','download']
    page.get_by_role('button',name='Install update').click()
    page.get_by_text('Android needs permission',exact=False).wait_for()
    page.get_by_role('button',name='Install update').click()
    page.get_by_text('Confirm the update in the system installer.',exact=False).wait_for()
    assert page.evaluate('updateCalls')==['check','download','download','install','install']
    page.close()
    # Play and iOS are store-managed; no direct APK button.
    for platform in ('android','ios'):
        page=returning(browser.new_context()).new_page();page.on('pageerror',lambda error:errors.append(str(error)))
        page.add_init_script("""
          localStorage.setItem('notebooks-update-checked-at',String(Date.now()));
          window.storeCalls=[];
          window.Capacitor={getPlatform:()=> %s,Plugins:{
            UpdateNative:{check:async()=>({channel:'play',status:'store'}),openStore:async()=>{storeCalls.push('play');return {channel:'play',status:'storeOpened'}}},
            WorkspaceNative:{addListener:async()=>{},takeIncomingShare:async()=>({}),updateInfo:async()=>({channel:'appstore',status:'store'}),openAppStore:async()=>{storeCalls.push('ios');return {channel:'appstore',status:'storeOpened'}}}
          }};
        """ % repr(platform))
        page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)");open_account(page);page.get_by_role('button',name='Updates',exact=True).click()
        page.get_by_role('button',name='Open Google Play' if platform=='android' else 'Open App Store').click()
        page.get_by_text('The store will handle availability',exact=False).wait_for()
        assert page.get_by_role('button',name='Download update').count()==0
        assert page.evaluate('storeCalls')==['play' if platform=='android' else 'ios']
        page.close()
    assert not errors,errors
    browser.close()
print('PASS: actual updater dialog, web/direct/Play/iOS bridge fixtures, retry and explicit installer permission handoff')

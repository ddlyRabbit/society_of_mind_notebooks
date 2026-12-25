"""Actual standalone app, no external account/download, and signed metadata fixture."""
import functools,http.server,threading,os
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent/'web'
class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
    def copyfile(self,source,outputfile):
      try:super().copyfile(source,outputfile)
      except (BrokenPipeError,ConnectionResetError):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None,args=['--no-sandbox'])
    for width,scheme in [(320,'dark'),(393,'light'),(1366,'dark')]:
      ctx=browser.new_context(viewport={'width':width,'height':850},color_scheme=scheme)
      ctx.add_init_script("localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}));")
      ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
      page=ctx.new_page();page.goto(base);footer=page.locator('#notebooksDownloads')
      footer.wait_for(state='visible')
      page.locator('#installNotebooksApp').wait_for(state='visible')
      assert page.locator('#notebooksHomeNav a').get_attribute('href')=='https://learn.societyofmind.co/'
      footer.locator('summary').click()
      assert footer.locator('li').count()==5
      assert footer.locator('a').count()==0
      assert footer.locator('small').all_text_contents()==['Not yet available']*4+['Not publicly available yet']
      assert footer.evaluate('e=>e.scrollWidth<=e.clientWidth')
      assert footer.locator('ul').evaluate('e=>e.scrollWidth<=e.clientWidth')
      footer.locator('summary').click()
      page.locator('#newNotebook').click()
      d=page.locator('#dialog[open]');d.wait_for();d.get_by_role('textbox',name='Name',exact=True).fill('Download UI fixture');d.get_by_role('button',name='Create',exact=True).click()
      page.locator('#editor').wait_for(state='visible')
      footer.wait_for(state='hidden');assert not page.locator('#notebooksHomeNav').is_visible()
      print('PASS actual page',width,scheme,'five statuses, no dead links, preserved nav/PWA, editor hides footer')
      ctx.close()
    c=browser.new_context();c.add_init_script("window.Capacitor={isNativePlatform:()=>true}; localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}));")
    c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort());page=c.new_page();page.goto(base);page.wait_for_function("document.querySelector('#notebooksHomeNav').hidden===false")
    assert not page.locator('#notebooksDownloads').is_visible();c.close()
    # Synthetic verified metadata only. Actual network is not used.
    c=browser.new_context();c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort());page=c.new_page();page.goto(base)
    result=page.evaluate("""async()=>{const {mountPlatformDownloads}=await import('./src/platform-downloads.js');const f=document.createElement('details');f.open=true;f.append(document.createElement('ul'));document.body.append(f);let fp='b'.repeat(64),v='1.2.3',prefix='https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/',base={channel:'direct',appId:'co.societyofmind.notebooks',version:v,build:12,sizeBytes:1024**2,sha256:'a'.repeat(64),verifiedAt:'2026-12-25T12:00:00Z',signerFingerprint:fp,verification:{signature:'verified',authenticode:'verified',manifestSignature:'verified',packageIdentity:'verified',publishedBytes:'verified'}},config={expectedSigners:{windows:fp,linux:fp,android:fp}};for(const [key,arch,name] of [['windows','x64','Notebooks-'+v+'-windows-x64.exe'],['linux','amd64','Notebooks-'+v+'-ubuntu-amd64.deb'],['android','universal','Notebooks-'+v+'.apk']])config[key]={...base,platform:key,architecture:arch,artifactName:name,url:prefix+'notebooks-'+key+'-'+v+'/'+name};config.ios={platform:'ios',channel:'app-store',bundleId:'co.societyofmind.notebooks',verifiedPublic:true,verifiedAt:base.verifiedAt,url:'https://apps.apple.com/in/app/notebooks/id123456789'};const macConfig={expectedTeamId:'ABCDEFGHIJ',direct:{platform:'macos',version:v,architecture:'arm64',bundleId:'co.societyofmind.notebooks.mac',teamId:'ABCDEFGHIJ',build:12,sha256:'a'.repeat(64),sizeBytes:1024**2,verifiedAt:base.verifiedAt,verification:{signature:'verified',notarization:'stapled',gatekeeper:'accepted',publishedBytes:'verified'},artifactName:'Notebooks-'+v+'.dmg',url:prefix+'notebooks-macos-'+v+'/Notebooks-'+v+'.dmg'}};mountPlatformDownloads(f,{config,macConfig});return [...f.querySelectorAll('a')].map(a=>[a.textContent,a.href,a.rel])}""")
    assert len(result)==5 and all(x[2]=='noopener noreferrer' for x in result),result
    print('PASS synthetic receipt rendering and native suppression')
    c.close();browser.close()
server.shutdown()

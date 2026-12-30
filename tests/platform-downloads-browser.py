"""Actual standalone app, no external account/download, and signed metadata fixture.

Installers are offered on the website, not in the app. The list of them is still part of the app's files, so it is
opened here on the app's own page: without a verified release it says so and links nowhere."""
import functools,http.server,threading,os
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_flow import returning,new_notebook,open_library
root=Path(__file__).resolve().parent.parent/'web'
class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
    def copyfile(self,source,outputfile):
      try:super().copyfile(source,outputfile)
      except (BrokenPipeError,ConnectionResetError):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
MOUNT="""async()=>{const {mountPlatformDownloads}=await import('./src/platform-downloads.js'),f=document.createElement('details'),s=document.createElement('summary');f.id='notebooksDownloads';s.textContent='Apps';f.append(s,document.createElement('ul'));document.querySelector('#library').append(f);mountPlatformDownloads(f);}"""
OFFERS="[...document.querySelectorAll('a[href]')].map(a=>a.href).filter(h=>/releases\\/|\\.(exe|deb|dmg|apk|msix)$|apps\\.(apple|microsoft)\\.com/.test(h))"
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None,args=['--no-sandbox'])
    for width,scheme in [(320,'dark'),(393,'light'),(1366,'dark')]:
      ctx=returning(browser.new_context(viewport={'width':width,'height':850},color_scheme=scheme))
      ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
      page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)")
      assert page.evaluate(OFFERS)==[] and page.locator('#notebooksDownloads').count()==0
      open_library(page);page.evaluate(MOUNT);footer=page.locator('#notebooksDownloads')
      footer.locator('summary').click()
      assert footer.locator('li').count()==5
      assert footer.locator('a').count()==0
      assert footer.locator('small').all_text_contents()==['Not yet available']*4+['Not publicly available yet']
      assert footer.evaluate('e=>e.scrollWidth<=e.clientWidth')
      assert footer.locator('ul').evaluate('e=>e.scrollWidth<=e.clientWidth')
      footer.locator('summary').click()
      new_notebook(page,'Download UI fixture');assert page.evaluate(OFFERS)==[] and not errors,errors
      print('PASS actual page',width,scheme,'five statuses, no dead links, no installer offered in the app')
      ctx.close()
    c=returning(browser.new_context());c.add_init_script("window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',Plugins:{}};")
    c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort());page=c.new_page();page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)")
    assert page.evaluate(OFFERS)==[] and page.locator('#notebooksDownloads').count()==0;c.close()
    # Synthetic verified metadata only. Actual network is not used.
    c=returning(browser.new_context());c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort());page=c.new_page();page.goto(base)
    result=page.evaluate("""async()=>{const {mountPlatformDownloads}=await import('./src/platform-downloads.js');const f=document.createElement('details');f.open=true;f.append(document.createElement('ul'));document.body.append(f);let fp='b'.repeat(64),v='1.2.3',prefix='https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/',base={channel:'direct',appId:'co.societyofmind.notebooks',version:v,build:12,sizeBytes:1024**2,sha256:'a'.repeat(64),verifiedAt:'2026-12-25T12:00:00Z',signerFingerprint:fp,verification:{signature:'verified',authenticode:'verified',manifestSignature:'verified',packageIdentity:'verified',publishedBytes:'verified'}},config={expectedSigners:{windows:fp,linux:fp,android:fp}};for(const [key,arch,name] of [['windows','x64','Notebooks-'+v+'-windows-x64.exe'],['linux','amd64','Notebooks-'+v+'-ubuntu-amd64.deb'],['android','universal','Notebooks-'+v+'.apk']])config[key]={...base,platform:key,architecture:arch,artifactName:name,url:prefix+'notebooks-'+key+'-'+v+'/'+name};config.ios={platform:'ios',channel:'app-store',bundleId:'co.societyofmind.notebooks',verifiedPublic:true,verifiedAt:base.verifiedAt,url:'https://apps.apple.com/in/app/notebooks/id123456789'};const macConfig={expectedTeamId:'ABCDEFGHIJ',direct:{platform:'macos',version:v,architecture:'arm64',bundleId:'co.societyofmind.notebooks.mac',teamId:'ABCDEFGHIJ',build:12,sha256:'a'.repeat(64),sizeBytes:1024**2,verifiedAt:base.verifiedAt,verification:{signature:'verified',notarization:'stapled',gatekeeper:'accepted',publishedBytes:'verified'},artifactName:'Notebooks-'+v+'.dmg',url:prefix+'notebooks-macos-'+v+'/Notebooks-'+v+'.dmg'}};mountPlatformDownloads(f,{config,macConfig});return [...f.querySelectorAll('a')].map(a=>[a.textContent,a.href,a.rel])}""")
    assert len(result)==5 and all(x[2]=='noopener noreferrer' for x in result),result
    print('PASS synthetic receipt rendering and native suppression')
    c.close();browser.close()
server.shutdown()

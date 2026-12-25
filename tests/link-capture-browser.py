"""Actual browser UI and platform bridge fixtures. No real website is fetched."""
import functools,http.server,json,os,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*_): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(Path(__file__).resolve().parents[1]/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
html='''<!doctype html><html><head><title>Robotics field guide</title><link rel="stylesheet" href="https://blocked.example/hidden.css"><style>#cssHidden { display: none }</style><meta http-equiv="refresh" content="0;url=https://blocked.example/refresh"></head><body><nav>Navigation should not appear</nav><main><h1>Robotics field guide</h1><p>Safety and precision make robotic systems more reliable. Read <a href="https://example.org/reference">the reference</a>.</p><h2>Planning</h2><ol><li>First choose a destination</li><li>Then validate constraints</li></ol><table><tr><th>Parameter</th><th>Value</th></tr><tr><td>Velocity</td><td>3 m/s</td></tr></table><blockquote>Measure, then act.</blockquote><pre>if (ready) {\n  start();\n}</pre><img src="https://blocked.example/image.png" alt="Field diagram" onerror="window.executed=true"><p hidden>Do not expose hidden passage.</p><p id="cssHidden">CSS hidden passage.</p><script>window.executed=true;fetch('https://blocked.example/script')</script><iframe src="https://blocked.example/iframe"></iframe><svg><image href="https://blocked.example/svg.png" /></svg><object data="https://blocked.example/object"></object></main></body></html>'''
forbidden=['Navigation should not appear','Do not expose hidden passage','CSS hidden passage','window.executed','blocked.example']
required=['Robotics field guide','Safety and precision','https://example.org/reference','Planning','First choose a destination','Velocity','3 m/s','Measure, then act.','start();','Field diagram','https://example.com/article','Captured:']
fixture=r'''window.requests=[];window.nativeCalls=[];window.executed=false;window.externalOpens=[];window.folderFiles={};window.folderPicks=0;
const ordinaryFetch=window.fetch.bind(window);window.documentFixture=HTML;
if(PROFILE!=='web') window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>PROFILE,Plugins:{WorkspaceNative:{
 getSecret:async()=>({value:null}),setSecret:async()=>{},deleteSecret:async()=>{},updateInfo:async()=>({status:'unconfigured'}),
 downloadPdf:async args=>{nativeCalls.push(args);if(args.url.endsWith('/article')&&PROFILE==='android'&&args.allowHtml===true&&args.maxHtmlBytes===4194304){let b=new TextEncoder().encode(documentFixture);return {name:'article',mimeType:'text/html; charset=utf-8',base64:btoa(String.fromCharCode(...b))};}throw Error('Fixture native PDF only.');},
 pickFolder:async()=>{folderPicks++;return {token:'private-folder-token',name:'Private fixture folder'};},
 listFolder:async({token})=>{if(token!=='private-folder-token')throw Error('Wrong folder');return {files:Object.entries(folderFiles).map(([name,data])=>({path:name,name,size:atob(data).length}))};},
 writeFolder:async({token,path,base64})=>{if(token!=='private-folder-token')throw Error('Wrong private destination');folderFiles[path]=base64;return {};},
 readFolder:async({token,path})=>{if(token!=='private-folder-token')throw Error('Wrong private source');return {base64:folderFiles[path]};},
 openExternalLink:async args=>{externalOpens.push(args.url);return {};},addListener:async()=>({remove:async()=>{}}),takeIncomingShare:async()=>({})}}};
window.fetch=async(url,init={})=>{const u=new URL(typeof url==='string'?url:url.url||url,location.href);if(u.host===location.host)return ordinaryFetch(url,init);
 requests.push({url:u.href,credentials:init.credentials,redirect:init.redirect,mode:init.mode,referrerPolicy:init.referrerPolicy});
 if(u.href==='https://example.com/article'){if(PROFILE==='android')throw Error('Android must use native DNS-bound link transfer');return new Response(documentFixture,{headers:{'Content-Type':'text/html; charset=utf-8'}});}
 if(u.href==='https://example.com/paywall')return new Response('<article class="paywall">Private article body should not be converted.</article>',{headers:{'Content-Type':'text/html'}});
 if(u.href==='https://example.com/login')return new Response('<article><input type="password"><p>Private account data cannot be imported from this gated page.</p></article>',{headers:{'Content-Type':'text/html'}});
 if(u.href==='https://example.com/too-large')return new Response('sample',{headers:{'Content-Type':'text/html','Content-Length':'4194305'}});
 if(u.href==='https://example.com/cors')throw TypeError('Failed to fetch');
 throw Error('Unexpected fixture external request '+u.href);
};'''
read_state=r'''async()=>{const {Library}=await import('/src/library.js'),{loadPdf}=await import('/src/reader.js'),l=await new Library().open(),docs=await l.list(),result=[];for(const d of docs){const bytes=await l.bytes(d.id),pdf=await loadPdf(bytes),text=[];for(let i=1;i<=pdf.numPages;i++){const page=await pdf.getPage(i);text.push((await page.getTextContent()).items.map(x=>x.str).join(' '));}const links=[];for(let i=1;i<=pdf.numPages;i++){for(const a of await (await pdf.getPage(i)).getAnnotations())if(a.url)links.push(a.url);}await pdf.destroy();result.push({title:d.title,source:d.source,pages:d.pages.length,text:text.join(' '),links,size:bytes.length,folderId:d.folderId||null});}return result;}'''
try:
 with sync_playwright() as p:
  binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else '/usr/bin/chromium')
  browser=p.chromium.launch(executable_path=binary,args=['--no-sandbox','--disable-background-networking'])
  for profile in ['web','android','ios']:
   mobile=profile!='web';page=browser.new_page(viewport={'width':393,'height':852} if mobile else {'width':1280,'height':920},is_mobile=mobile,has_touch=mobile)
   page.add_init_script(f'const PROFILE={json.dumps(profile)},HTML={json.dumps(html)};'+fixture)
   network=[];errors=[]
   def route(r):
    if r.request.url.startswith(base):r.continue_()
    else:network.append(r.request.url);r.abort()
   page.route('**/*',route);page.on('pageerror',lambda e:errors.append(str(e)));page.goto(base)
   page.wait_for_function("Boolean(document.querySelector('#importUrl')?.onclick)")
   def click(locator):
    if mobile:locator.tap()
    else:locator.click()
   def preview(url):
    click(page.get_by_role('button',name='Import from link'));page.get_by_label('Web address').fill(url);click(page.get_by_role('button',name='Preview',exact=True))
   # Inert HTML fixture actual preview must not create a document, run script,
   # load references from original page, or request any external service.
   preview('https://example.com/article');page.get_by_role('heading',name='Preview private PDF').wait_for()
   assert page.get_by_text('Readable webpage capture',exact=False).is_visible()
   assert page.evaluate(read_state)==[]
   assert page.locator('.link-pdf-preview').evaluate('(c)=>c.width>0&&c.height>0')
   assert not page.evaluate('executed') and not network,network
   # With the folder foundation present, a capture can be filed into a new
   # account-scoped library folder in the same preview flow.
   if profile=='web':
    page.get_by_label('Notebook folder').select_option('@new')
    page.get_by_label('New folder name').fill('Captured references')
   click(page.get_by_role('button',name='Save private copy'));page.wait_for_function("!document.querySelector('#dialog').open")
   docs=page.evaluate(read_state);assert len(docs)==1,docs
   doc=docs[0];assert doc['title']=='Robotics field guide',doc;assert doc['source']['captureKind']=='html' and doc['source']['webUrl']=='https://example.com/article' and doc['source']['capturedAt'],doc
   for token in required:assert token in doc['text'],(token,doc)
   for token in forbidden:assert token not in doc['text'],(token,doc)
   assert doc['pages']>=1 and doc['size']>500 and 'https://example.org/reference' in doc['links'] and 'https://example.com/article' in doc['links'],doc
   if profile=='web':
    folders=page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{reduceFolders}=await import('/src/folder-model.js'),l=await new Library().open();return reduceFolders(await l.folderEvents(null))}""")
    assert any(f['name']=='Captured references' and f['id']==doc['folderId'] and f['created'] and not f['deleted'] for f in folders),(folders,doc)

   if profile=='android':assert len(page.evaluate('nativeCalls'))==1 and not page.evaluate('requests')
   else:
    req=page.evaluate('requests');assert len(req)==1 and req[0]['credentials']=='omit' and req[0]['redirect']=='error' and req[0]['mode']=='cors' and req[0]['referrerPolicy']=='no-referrer',req
   # A new preview is explicitly discardable without changing the library.
   click(page.get_by_role('button',name='Show library')) if page.get_by_role('button',name='Show library').count() and not page.get_by_role('button',name='Import from link').is_visible() else None
   if not page.get_by_role('button',name='Import from link').is_visible():click(page.locator('#libraryToggle'))
   preview('https://example.com/article');page.get_by_role('heading',name='Preview private PDF').wait_for();click(page.get_by_role('button',name='Discard'));assert len(page.evaluate(read_state))==1
   if not page.get_by_role('button',name='Import from link').is_visible():click(page.locator('#libraryToggle'))
   if profile!='web':
    preview('https://example.com/article');page.get_by_role('heading',name='Preview private PDF').wait_for();page.get_by_label('Save to').select_option('native');page.once('dialog',lambda d:d.accept());click(page.get_by_role('button',name='Save private copy'));page.wait_for_function("!document.querySelector('#dialog').open");
    assert len(page.evaluate(read_state))==2 and page.evaluate('folderPicks')==1
    proof=page.evaluate("""async()=>{const {Library,bytesBase64}=await import('/src/library.js'),{SyncEngine}=await import('/src/sync.js'),{InkStore}=await import('/src/ink.js'),l=await new Library().open(),ink=await InkStore.open(),sync=new SyncEngine(l,ink);const docs=await l.list();for(const d of docs){const binding=await sync.bindingFor(d.id);if(binding?.provider==='native')return {binding,original:bytesBase64(await l.bytes(d.id)),copies:Object.values(folderFiles)};}return null;}""")
    assert proof and proof['binding']['name']=='Private fixture folder' and proof['copies'].count(proof['original'])==1,proof
   if profile=='web':
    for bad in ['https://example.com/paywall','https://example.com/login','https://example.com/too-large','https://example.com/cors']:
     preview(bad);page.get_by_role('heading',name='Link capture unavailable').wait_for();assert page.get_by_text('Print > Save as PDF',exact=False).first.is_visible();click(page.get_by_role('button',name='Close dialog'))
     assert len(page.evaluate(read_state))==1
    before=len(page.evaluate('requests'));preview('https://127.0.0.1/private');page.get_by_text('Only public HTTPS links',exact=False).wait_for();assert len(page.evaluate('requests'))==before;click(page.get_by_role('button',name='Close dialog'))
   assert not network and not page.evaluate('executed') and not errors,(network,errors)
   print(f'PASS {profile}: actual link preview/save/discard, source metadata, PDF text, no script or subresource execution',flush=True);page.close()
  # Verify the browser's actual fetch path (not overridden JS) against explicit
  # CORS success, CORS rejection, and no cross-host redirect follow-up.
  page=browser.new_page();external=[];other=[]
  def real_route(route):
   url=route.request.url
   if url.startswith(base):route.continue_();return
   if url=='https://example.com/article':
    external.append(url);assert not route.request.headers.get('cookie');route.fulfill(status=200,body=html,headers={'Content-Type':'text/html','Access-Control-Allow-Origin':'*'});return
   if url=='https://example.com/cors':external.append(url);route.fulfill(status=200,body=html,headers={'Content-Type':'text/html','Access-Control-Allow-Origin':'https://not-this-origin.example'});return
   if url=='https://example.com/redirect':external.append(url);route.fulfill(status=302,headers={'Location':'https://blocked.example/private','Access-Control-Allow-Origin':'*'});return
   other.append(url);route.abort()
  page.route('**/*',real_route);page.goto(base);page.wait_for_function("Boolean(document.querySelector('#importUrl')?.onclick)")
  for source in ['article','cors','redirect']:
   page.get_by_role('button',name='Import from link').click();page.get_by_label('Web address').fill('https://example.com/'+source);page.get_by_role('button',name='Preview',exact=True).click()
   if source=='article':page.get_by_role('heading',name='Preview private PDF').wait_for();page.get_by_role('button',name='Discard').click()
   else:
    try:page.get_by_role('heading',name='Link capture unavailable').wait_for(timeout=10000)
    except Exception:raise AssertionError((source,page.locator('#dialogTitle').inner_text(),page.locator('#dialogBody').inner_text(),external,other))
    page.get_by_role('button',name='Close dialog').click()
  assert external==['https://example.com/article','https://example.com/cors','https://example.com/redirect'] and not other,(external,other)
  print('PASS actual browser CORS success/rejection, blocked redirect, no external resource request',flush=True)
  browser.close()
finally:server.shutdown()

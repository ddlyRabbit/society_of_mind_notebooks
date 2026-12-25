"""Real recovery share UI with synthetic Web Share API, no external send."""
import os,sys,threading,http.server,functools
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root/'web')));threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox'])
 mobile=os.getenv('MOBILE')=='1';ctx=b.new_context(viewport={'width':393,'height':852} if mobile else {'width':1280,'height':900},is_mobile=mobile,has_touch=mobile,device_scale_factor=2 if mobile else 1,accept_downloads=True);ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
 ctx.add_init_script("""window.shares=[];window.shareMode='good';Object.defineProperty(navigator,'canShare',{value:()=>true});Object.defineProperty(navigator,'share',{value:async({files})=>{const f=files[0];shares.push({name:f.name,type:f.type,head:Array.from(new Uint8Array(await f.slice(0,4).arrayBuffer())),activation:navigator.userActivation.isActive});if(shareMode==='cancel')throw new DOMException('Cancel','AbortError');}});try{localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}));}catch{}""")
 page=ctx.new_page();errs=[];page.on('pageerror',lambda e:errs.append(str(e)));page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newNotebook').onclick)")
 if mobile and not page.locator('#library').evaluate('(e)=>e.classList.contains("open")'):page.locator('#libraryToggle').click()
 page.locator('#newNotebook').click();page.get_by_label('Name',exact=True).fill('Share sample');page.get_by_role('button',name='Create',exact=True).click();page.locator('#pageFrame[data-page-ready=true]').wait_for()
 for index,mode in enumerate(('good','cancel')):
  page.locator('#docActions').click();page.get_by_role('button',name='Export editable archive…').click();page.get_by_role('button',name='Share archive',exact=True).click();page.get_by_text('Archive ready',exact=True).wait_for()
  assert page.evaluate('shares.length')==index # no auto-share during prepare
  # Ensure original click activation expired; final user click still grants activation.
  page.wait_for_timeout(5300);page.evaluate('(mode)=>window.shareMode=mode',mode);page.get_by_role('button',name='Share archive',exact=True).click();page.wait_for_function('n=>shares.length===n',arg=index+1)
  result=page.evaluate('shares.at(-1)');assert result['type']=='application/zip' and result['head']==[80,75,3,4] and result['name'].endswith('.somnb') and result['activation'],result
  page.locator('#dialog').wait_for(state='hidden')
 if page.locator('#toast').is_visible():assert 'cancel' in page.locator('#toast').inner_text().lower()
 assert not errs,errs
 print('PASS archive Share actual UI: prepare only, fresh final gesture after >5s, exact ZIP MIME, chooser cancellation (synthetic Web Share)')
 b.close()

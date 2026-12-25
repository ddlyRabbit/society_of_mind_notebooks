"""Actual editor, fixture-only signed compatibility policy; no live policy."""
import base64,json,os,time,threading,http.server,functools
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric import ec,utils
from cryptography.hazmat.primitives import hashes
from playwright.sync_api import sync_playwright
def b64(x):return base64.urlsafe_b64encode(x).decode().rstrip('=')
key=ec.generate_private_key(ec.SECP256R1());pub=key.public_key().public_numbers();jwk={'kty':'EC','crv':'P-256','x':b64(pub.x.to_bytes(32,'big')),'y':b64(pub.y.to_bytes(32,'big')),'ext':True}
build=2026122501
def envelope(seq,minimum):
 now=int(time.time()*1000);data=json.dumps({'schema':1,'sequence':seq,'issuedAt':now-100,'expiresAt':now+86400000,'entries':[{'app':'notebooks','platform':'web','channel':'web','minBuild':minimum,'availableBuild':minimum,'releaseId':'fixture-release','verifiedAt':now-200}]},separators=(',',':')).encode()
 r,s=utils.decode_dss_signature(key.sign(data,ec.ECDSA(hashes.SHA256())))
 return {'payload':b64(data),'signature':b64(r.to_bytes(32,'big')+s.to_bytes(32,'big'))}
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(Path(__file__).resolve().parent.parent/'web')));threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox'])
  for mobile in [False,True]:
   ctx=browser.new_context(viewport={'width':390 if mobile else 1100,'height':780},is_mobile=mobile,has_touch=mobile,accept_downloads=True,service_workers='block')
   current={'value':envelope(1,build),'fail':False,'requests':0};errors=[]
   ctx.route('**/src/release-policy-config.js',lambda r:r.fulfill(content_type='text/javascript',body='export const releasePolicyPublicKey='+json.dumps(jwk)+';export const notebooksWebBuild='+str(build)+';'))
   def serve(r):
    current['requests']+=1
    assert not r.request.headers.get('authorization') and not r.request.headers.get('cookie')
    if current['fail']:r.abort()
    else:r.fulfill(content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps(current['value']))
   ctx.route('https://learn.societyofmind.co/release-policy.json',serve)
   ctx.add_init_script("localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}))")
   page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.goto(base)
   page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)")
   page.wait_for_timeout(500);assert current['requests']>=1
   if not page.locator('#newNotebook').is_visible():page.locator('#libraryToggle').click()
   page.locator('#newNotebook').click()
   # Current one-tap folder flow; legacy direct dialog also accepted.
   if page.get_by_label('Name',exact=True).is_visible():page.get_by_label('Name',exact=True).fill('Recovery fixture');page.get_by_role('button',name='Create',exact=True).click()
   page.locator('#pageFrame[data-page-ready=true]').wait_for()
   rect=page.locator('#inkCanvas').bounding_box();x=rect['x']+rect['width']*.25;y=rect['y']+rect['height']*.2
   page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+35,y+35,steps=5)
   current['value']=envelope(2,build+1);page.evaluate("window.dispatchEvent(new Event('online'))")
   page.get_by_text('Update required',exact=True).first.wait_for()
   page.mouse.move(x+70,y+60,steps=5);page.mouse.up();page.wait_for_timeout(350)
   # Existing admitted stroke persists; no new edit action.
   ink="document.querySelector('#baseInkCanvas').getContext('2d').getImageData(0,0,document.querySelector('#baseInkCanvas').width,document.querySelector('#baseInkCanvas').height).data.some((v,i)=>i%4===3&&v>0)"
   assert page.evaluate(ink)
   assert page.locator('#pen').is_disabled() and page.locator('#newNotebook').is_disabled()
   # The drawer is presentation-only and stays available in read-only mode.
   toggle=page.locator('#libraryToggle');assert not toggle.is_disabled()
   initial=toggle.get_attribute('aria-expanded');toggle.click();assert toggle.get_attribute('aria-expanded')!=initial
   toggle.click();assert toggle.get_attribute('aria-expanded')==initial
   assert page.evaluate(ink) and page.locator('#pen').is_disabled()
   current['fail']=True;page.reload();page.get_by_text('Update required',exact=True).first.wait_for();page.locator('#pageFrame[data-page-ready=true]').wait_for();assert page.evaluate(ink)
   assert page.locator('#newNotebook').is_disabled();assert 'Last verified' in page.locator('.release-policy-banner').inner_text();assert not errors,errors
   print('PASS', 'mobile' if mobile else 'desktop', 'signed required policy during actual stroke, drawer remains available, cached offline reload and retained ink',flush=True);ctx.close()
  browser.close()
finally:server.shutdown()

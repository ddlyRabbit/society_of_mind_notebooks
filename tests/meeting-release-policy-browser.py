"""Actual recording, fixture-only signed compatibility policy and synthetic mic; no live policy or inference."""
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
pack="""const ids=['multilingual-thewhisper-turbo','qwen3.5-2b'];export async function getMeetingAIStatus(){return {available:true,ready:true,requiredModelIds:['thewhisper-turbo','qwen3.5-2b'],modelIds:ids,verifiedModelIds:ids,downloadRequired:false,requiredBytes:123};}export async function installMeetingAI(){throw Error('Unexpected download');}export async function summarizeMeetingAI(){throw Error('Synthetic media UI only; no inference');}"""
selector="""export const SELECTED_TRANSCRIPTION_FAMILY='thewhisper-turbo';export const THEWHISPER_NATIVE_TARGET={id:'native-thewhisper-turbo-q5_0'};export async function meetingSpeechSelector(){const preferred='multilingual-thewhisper-turbo',packs={[preferred]:{label:'Synthetic UI fixture—not real model',backend:'web',bytes:123}};return {preferred,packs,available:true,packSize:()=>123,fallbacks:()=>[],create:()=>({async status(){return {installed:true,verified:true}},async resetSpeakers(){},async transcribe(){throw Error('Synthetic media UI only; no inference')},stop(){}})}}"""
snapshot="""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),l=await new Library().open(),d=(await l.list())[0],s=d.sections[0],records=s.records||{},sessions=records.meetingSessions||{};return {docId:d.id,sectionId:s.id,pg:s.pageIds[0],session:Object.values(sessions)[0],chunks:Object.values(records.meetingChunks||{}),markers:Object.values(records.meetingInk||{})};}"""

try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--disable-dev-shm-usage'])
  ctx=browser.new_context(viewport={'width':1280,'height':920},permissions=['microphone'],service_workers='block')
  current={'value':envelope(1,build)};errors=[]
  ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
  ctx.route('**/src/release-policy-config.js',lambda r:r.fulfill(content_type='text/javascript',body='export const releasePolicyPublicKey='+json.dumps(jwk)+';export const notebooksWebBuild='+str(build)+';'))
  ctx.route('**/src/meeting-ai-pack.js',lambda r:r.fulfill(content_type='text/javascript',body=pack))
  ctx.route('**/src/meeting-speech-selector.js',lambda r:r.fulfill(content_type='text/javascript',body=selector))
  ctx.route('https://learn.societyofmind.co/release-policy.json',lambda r:r.fulfill(content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps(current['value'])))
  ctx.add_init_script("localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}))")
  page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newTemplateNotebook')?.onclick)")
  page.locator('#newTemplateNotebook').click();page.get_by_role('button',name='Meeting',exact=True).click();page.get_by_label('Section name').fill('Policy meeting fixture');page.get_by_role('button',name='Use template').click();page.get_by_role('button',name='Start recording').click();page.get_by_text('● Recording',exact=True).wait_for()
  page.evaluate("window.recordingPageGeneration='initial'");page.wait_for_timeout(1400);current['value']=envelope(2,build+1);page.evaluate("window.dispatchEvent(new Event('online'))");page.get_by_text('Update required',exact=True).first.wait_for()
  page.get_by_role('button',name='Update now',exact=True).click();page.get_by_text('Finish the current recording, save or export first.',exact=False).wait_for()
  assert page.evaluate("window.recordingPageGeneration==='initial'")
  page.get_by_role('button',name='Pause active recording').click();page.wait_for_function("document.querySelector('#recordingIndicator span').dataset.state==='paused'")
  assert page.get_by_role('button',name='Resume active recording').is_disabled()
  page.get_by_role('button',name='Stop active recording').click();page.locator('#recordingIndicator').wait_for(state='hidden')
  for _ in range(100):
   saved=page.evaluate(snapshot)
   if saved['session']['state']=='stopped' and saved['chunks']:break
   page.wait_for_timeout(100)
  else:raise AssertionError(saved)
  assert page.evaluate("window.recordingPageGeneration==='initial'") and page.locator('#newNotebook').is_disabled();assert not errors,errors
  print('PASS actual recording across signed required policy, Update cannot reload, Pause, Resume blocked, Stop with durable local final chunk',flush=True)
  browser.close()
finally:server.shutdown()

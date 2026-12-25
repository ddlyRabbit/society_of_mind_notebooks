"""Actual editor, browser MediaRecorder with synthetic mic and model capability.
Verify awake in-app navigation, durable journal, marker paging, and user-click Doc PiP when supported."""
import os,threading,http.server,functools
from pathlib import Path
from playwright.sync_api import sync_playwright
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(Path(__file__).resolve().parent.parent/'web')));threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
pack="""const ids=['dummy-multilingual','qwen3.5-2b'];export async function getMeetingAIStatus(){return {available:true,ready:true,modelIds:ids,verifiedModelIds:ids,downloadRequired:false,requiredBytes:123};}export async function installMeetingAI(){throw Error('Unexpected download');}"""
snapshot="""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),l=await new Library().open(),d=(await l.list())[0],s=d.sections[0],records=s.records||{},sessions=records.meetingSessions||{};return {docId:d.id,sectionId:s.id,pg:s.pageIds[0],session:Object.values(sessions)[0],chunks:Object.values(records.meetingChunks||{}),markers:Object.values(records.meetingInk||{})};}"""
seed="""async()=>{const {Library}=await import('/src/library.js'),l=await new Library().open(),d=(await l.list())[0],s=d.sections[0],id=Object.keys(s.records.meetingSessions)[0],pg=s.pageIds[0],auth={binding:null,lockTokens:[]};for(let i=0;i<3;i++){const markers=Array.from({length:i===2?30:50},(_,j)=>({recordingId:id,pageId:pg,strokeId:'marker-'+(i*50+j),atMs:(i*50+j)*20}));await l.putSectionRecord(d.id,s.id,'meetingInk','extra-'+i,{recordingId:id,startMs:markers[0].atMs,markers},auth);}return 130;}"""
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--disable-dev-shm-usage'])
  for mobile in [False,True]:
   context=browser.new_context(permissions=['microphone'],viewport={'width':393,'height':852} if mobile else {'width':1280,'height':920},is_mobile=mobile,has_touch=mobile,color_scheme='dark' if mobile else 'light');context.route('**/*',lambda r:r.fulfill(content_type='text/javascript',body=pack) if r.request.url==base+'src/meeting-ai-pack.js' else r.continue_() if r.request.url.startswith(base) else r.abort());page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.add_init_script("localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}))");page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newTemplateNotebook')?.onclick)")
   if not page.locator('#newTemplateNotebook').is_visible():page.locator('#libraryToggle').click()
   page.locator('#newTemplateNotebook').click();page.get_by_role('button',name='Meeting',exact=True).click();page.get_by_label('Section name').fill('Original meeting');page.get_by_role('button',name='Use template').click();page.get_by_role('button',name='Start recording').wait_for();page.get_by_role('checkbox',name='Recording consent').check();page.get_by_role('button',name='Start recording').click();page.locator('#recordingIndicator:not([hidden])').wait_for();page.get_by_text('● Recording',exact=True).wait_for()
   # PiP must never open on recording start; explicit trusted click only.
   supported=page.evaluate("typeof window.documentPictureInPicture?.requestWindow==='function'");assert not page.evaluate('Boolean(window.documentPictureInPicture?.window)')
   if supported and not mobile:
    page.get_by_role('button',name='Open floating recording controls over other apps').click();page.wait_for_function('Boolean(window.documentPictureInPicture?.window)',timeout=10000);assert page.evaluate("window.documentPictureInPicture.window.document.body.innerText.includes('REC')");assert 'Original meeting' not in page.evaluate('window.documentPictureInPicture.window.document.body.innerText');page.evaluate('window.documentPictureInPicture.window.close()');page.wait_for_function('!window.documentPictureInPicture.window');assert page.locator('#recordingIndicator').is_visible();print('PASS actual Document Picture-in-Picture user gesture and close leaves recording active',flush=True)
   else:print('Doc PiP unavailable in this browser profile; in-app status fallback',flush=True)
   page.locator('#addSection').click();page.get_by_role('button',name='Handwritten',exact=True).click();page.get_by_label('Section name').fill('Other notes');page.get_by_role('button',name='Use template').click();page.wait_for_function("document.querySelector('#sectionPicker').selectedOptions[0].textContent.includes('Other notes')");assert page.locator('#recordingIndicator').is_visible();page.wait_for_timeout(16000)
   live=page.evaluate(snapshot);assert live['session']['state']=='recording' and len(live['chunks'])>=1,live
   page.get_by_role('button',name='Pause active recording').click();page.wait_for_function("document.querySelector('#recordingIndicator span').dataset.state==='paused'");page.get_by_role('button',name='Resume active recording').click();page.wait_for_function("document.querySelector('#recordingIndicator span').dataset.state==='recording'");page.wait_for_timeout(1600);page.get_by_role('button',name='Stop active recording').click();page.locator('#recordingIndicator').wait_for(state='hidden',timeout=20000)
   for _ in range(40):
    stopped=page.evaluate(snapshot)
    if stopped['session']['state']=='stopped' and len(stopped['chunks'])>=2:break
    page.wait_for_timeout(100)
   else:raise AssertionError(stopped)
   page.evaluate(seed);page.reload();page.locator('#pageFrame[data-page-ready=true]').wait_for();page.locator('#sectionPicker').select_option(label='Original meeting · Meeting');page.get_by_text('Ink playback markers',exact=True).wait_for();page.get_by_text('Ink playback markers',exact=True).click();page.get_by_text('Markers 1–50 of 130',exact=True).wait_for();page.get_by_role('button',name='Later markers').click();page.get_by_text('Markers 51–100 of 130',exact=True).wait_for();page.get_by_role('button',name='Later markers').click();page.get_by_text('Markers 101–130 of 130',exact=True).wait_for();page.get_by_role('button',name='Earlier markers').click();page.get_by_text('Markers 51–100 of 130',exact=True).wait_for();assert not errors,errors
   print('PASS actual '+('touch mobile' if mobile else 'desktop')+' awake recording while navigating, detached chunks, global pause/resume/stop, all 130 timestamp markers',flush=True);context.close()
  browser.close()
finally:server.shutdown()

"""Actual app/editor integration, synthetic device microphone; no private audio."""
import os,functools,threading,http.server
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent/'web'
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:%s/'%server.server_address[1]
pack="""const ids=['multilingual-thewhisper-turbo','qwen3.5-2b'];export async function getMeetingAIStatus(){return {available:true,ready:true,requiredModelIds:['thewhisper-turbo','qwen3.5-2b'],modelIds:ids,verifiedModelIds:ids,downloadRequired:false,requiredBytes:123};}export async function installMeetingAI(){throw Error('Unexpected download');}export async function summarizeMeetingAI(){throw Error('Synthetic media UI only; no inference');}"""
selector="""export const SELECTED_TRANSCRIPTION_FAMILY='thewhisper-turbo';export const THEWHISPER_NATIVE_TARGET={id:'native-thewhisper-turbo-q5_0'};export async function meetingSpeechSelector(){const preferred='multilingual-thewhisper-turbo',packs={[preferred]:{label:'Synthetic UI fixture—not real model',backend:'web',bytes:123}};return {preferred,packs,available:true,packSize:()=>123,fallbacks:()=>[],create:()=>({async status(){return {installed:true,verified:true}},async resetSpeakers(){},async transcribe(){throw Error('Synthetic media UI only; no inference')},stop(){}})}}"""
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--disable-dev-shm-usage'])
  for mobile in [False,True]:
   ctx=browser.new_context(permissions=['microphone'],viewport={'width':390,'height':844} if mobile else {'width':1280,'height':900},is_mobile=mobile,has_touch=mobile,color_scheme='dark' if mobile else 'light')
   ctx.route('**/*',lambda r:r.fulfill(content_type='text/javascript',body=pack) if r.request.url==url+'src/meeting-ai-pack.js' else r.fulfill(content_type='text/javascript',body=selector) if r.request.url==url+'src/meeting-speech-selector.js' else r.continue_() if r.request.url.startswith(url) else r.abort());page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.add_init_script("localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}))")
   page.goto(url);page.wait_for_function("Boolean(document.querySelector('#newTemplateNotebook')?.onclick)")
   def ready():page.locator('#pageFrame[data-page-ready=true]').wait_for()
   def snapshot():
    return page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),{MeetingStorage}=await import('/src/meeting-storage.js'),{scopeHash}=await import('/src/meeting-model.js'),l=await new Library().open(),i=await InkStore.open(),m=new MeetingStorage(),d=(await l.list()).find(x=>x.title==='Client record');if(!d)return null;const result=[];for(const s of d.sections){const recordings=Object.values(s.records?.meetingSessions||{}),scope=await scopeHash({docId:d.id,sectionId:s.id,binding:null});result.push({title:s.title,type:s.type,pageIds:s.pageIds,records:s.records,audio:await Promise.all(recordings.map(r=>m.list(scope,r.recordingId))),ink:await Promise.all(s.pageIds.map(pg=>i.operationIds(d.id,pg)))})}return {id:d.id,pages:d.pages.length,sections:result}}""")
   page.locator('#foldersOpen').click();page.get_by_label('New folder name').fill('Client A');page.get_by_role('button',name='Create folder').click();page.locator('#dialogBody').get_by_text('Client A',exact=True).wait_for();page.get_by_role('button',name='Done',exact=True).click()
   page.locator('#folderFilter').select_option(label='Client A');page.locator('#newTemplateNotebook').click();page.get_by_role('button',name='Meeting',exact=True).click();page.get_by_label('Section name').fill('Kickoff');page.get_by_role('button',name='Use template').click()
   ready();page.get_by_role('button',name='Start recording').wait_for();page.locator('#rename').click();page.get_by_label('Name').fill('Client record');page.get_by_role('button',name='Rename',exact=True).click()
   def record(draw=False):
    page.get_by_role('button',name='Start recording').click();page.get_by_text('● Recording',exact=True).wait_for(timeout=15000)
    if draw:
     r=page.locator('#inkCanvas').bounding_box()
     page.mouse.move(r['x']+r['width']*.25,r['y']+min(r['height']*.25,60));page.mouse.down();page.mouse.move(r['x']+r['width']*.25+30,r['y']+min(r['height']*.25,60)+16,steps=5);page.mouse.up()
    page.wait_for_timeout(2000);page.get_by_role('button',name='Stop recording').click()
    page.get_by_text('stopped',exact=True).wait_for(timeout=15000)
    page.get_by_role('button',name='Play from time').wait_for(timeout=15000)
   record(draw=True)
   page.get_by_text('Transcript',exact=True).click();page.locator("textarea[placeholder='Add additional transcript text']").fill('Alice will send the revised design.');page.get_by_role('button',name='Add transcript segment').click()
   page.get_by_text('Summary, decisions and actions',exact=True).click();page.get_by_role('button',name='Create local summary').click()
   for _ in range(50):
    first=snapshot()
    if first and first['sections'][0]['records'].get('meetingSummary'):break
    page.wait_for_timeout(100)
   else:raise AssertionError('Summary not durable')
   assert next(iter(first['sections'][0]['records']['meetingSummary'].values()))['qwenFallback'] is True;assert first['sections'][0]['ink'][0] and first['sections'][0]['audio'][0],first
   page.locator('#addSection').click();page.get_by_role('button',name='Meeting',exact=True).click();page.get_by_label('Section name').fill('Follow-up');page.get_by_role('button',name='Use template').click()
   page.get_by_role('button',name='Start recording').wait_for();ready();record()
   two=snapshot();assert len(two['sections'])==2 and two['pages']==2 and all(s['audio'][0] for s in two['sections']),two
   page.locator('#sectionPicker').select_option(label='Kickoff · Meeting');page.get_by_text('Delete audio only',exact=True).click();page.locator('.meeting-delete input[type=checkbox]').check();page.get_by_role('button',name='Delete recording audio').click()
   page.get_by_text('Audio removed; transcript, summary and handwritten/typed notes are retained.',exact=True).wait_for()
   three=snapshot();assert not three['sections'][0]['audio'][0] and three['sections'][1]['audio'][0]
   assert three['sections'][0]['records']['meetingSummary'] and three['sections'][0]['records']['meetingTranscript'] and three['sections'][0]['ink'][0]
   page.reload();ready();page.locator('#sectionPicker').select_option(label='Follow-up · Meeting');page.get_by_role('button',name='Play from time').wait_for()
   assert snapshot()['sections'][1]['audio'][0]
   assert not errors,errors
   print('PASS actual '+('mobile viewport' if mobile else 'desktop')+' folder, two meeting sections/recordings, simultaneous ink, transcript + local summary, audio-only deletion and durable reload (synthetic microphone)',flush=True)
   ctx.close()
  browser.close()
finally:server.shutdown()

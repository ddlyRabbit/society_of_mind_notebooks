"""Actual editor+MediaRecorder, synthetic local chosen display audio and microphone.
No operating-system capture chooser or private audio is used."""
import os,threading,http.server,functools,io,wave,struct
from pathlib import Path
from playwright.sync_api import sync_playwright
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(Path(__file__).resolve().parent.parent/'web')));threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
pack="""const ids=['web-thewhisper-turbo-q5_0','qwen3.5-2b'];export async function getMeetingAIStatus(){return {available:true,ready:true,requiredModelIds:['thewhisper-turbo','qwen3.5-2b'],modelIds:ids,verifiedModelIds:ids,downloadRequired:false,requiredBytes:123};}export async function installMeetingAI(){throw Error('Unexpected download');}export async function summarizeMeetingAI(){throw Error('Synthetic media UI only; no inference');}"""
selector="""export const SELECTED_TRANSCRIPTION_FAMILY='thewhisper-turbo';export const THEWHISPER_NATIVE_TARGET={id:'native-thewhisper-turbo-q5_0'};export async function meetingSpeechSelector(){const preferred='web-thewhisper-turbo-q5_0',packs={[preferred]:{label:'Synthetic UI fixture—not real model',backend:'web',bytes:123}};return {preferred,packs,available:true,packSize:()=>123,fallbacks:()=>[],create:()=>({async status(){return {installed:true,verified:true}},async resetSpeakers(){},async transcribe(){return {segments:[{text:'Synthetic fixture speech only',start:.1,end:.4,speaker:'Unknown speaker'}],engine:'synthetic fixture',backend:'test-only'}},stop(){}})}}"""
init="""localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}));
window.fixture={kind:'no-audio',calls:[],streams:[],contexts:[]};
function tone(hz){const c=new AudioContext(),o=c.createOscillator(),g=c.createGain(),d=c.createMediaStreamDestination();o.frequency.value=hz;g.gain.value=.05;o.connect(g);g.connect(d);o.start();c.resume();fixture.contexts.push(c);return d.stream.getAudioTracks()[0]}
Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async()=>{fixture.calls.push(['display',navigator.userActivation.isActive]);let c=document.createElement('canvas');c.width=c.height=32;let v=c.captureStream(1).getVideoTracks()[0];let stream=new MediaStream(fixture.kind==='no-audio'?[v]:[v,tone(440)]);fixture.streams.push(stream);return stream}});
Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{fixture.calls.push(['mic']);if(fixture.kind==='mic-denied')throw Error('Microphone denied');let stream=new MediaStream([tone(880)]);fixture.streams.push(stream);return stream}});"""
snapshot="""async()=>{const {Library}=await import('/src/library.js'),l=await new Library().open(),d=(await l.list())[0],s=d.sections[0],records=s.records||{};return {sessions:Object.values(records.meetingSessions||{}),chunks:Object.values(records.meetingChunks||{})};}"""
nudge="""async()=>{const {scopeHash}=await import('/src/meeting-model.js'),{meetingNudgeState}=await import('/src/meeting-nudge.js'),owner=await scopeHash({docId:'meeting-nudge',sectionId:'all',binding:null});return {owner,...meetingNudgeState(owner)};}"""
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage']);ctx=b.new_context(viewport={'width':1280,'height':920});ctx.route('**/*',lambda r:r.fulfill(content_type='text/javascript',body=pack) if r.request.url==base+'src/meeting-ai-pack.js' else r.fulfill(content_type='text/javascript',body=selector) if r.request.url==base+'src/meeting-speech-selector.js' else r.continue_() if r.request.url.startswith(base) else r.abort());page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.add_init_script(init);page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newTemplateNotebook')?.onclick)");page.locator('#newTemplateNotebook').click();page.get_by_role('button',name='Meeting',exact=True).click();page.get_by_label('Section name').fill('Meeting finalization');page.get_by_role('button',name='Use template').click()
  def records():return page.evaluate(snapshot)
  def await_state(predicate):
   for _ in range(150):
    state=records()
    if predicate(state):return state
    page.wait_for_timeout(100)
   raise AssertionError(state)
  def await_nudge(count):
   for _ in range(100):
    n=page.evaluate(nudge)
    if n['count']==count:return n
    page.wait_for_timeout(100)
   raise AssertionError(n)
  page.get_by_label('Recording source').select_option('online');page.evaluate("fixture.kind='ok'");page.get_by_role('button',name='Start recording').click();page.get_by_text('● Recording',exact=True).wait_for();page.wait_for_timeout(1200);page.evaluate("fixture.streams.at(-2).getVideoTracks()[0].dispatchEvent(new Event('ended'))");page.locator('#recordingIndicator').wait_for(state='hidden');interrupted=await_state(lambda s:bool(s['sessions']) and s['sessions'][0]['state']=='interrupted' and len(s['chunks'])>=2);rid=interrupted['sessions'][0]['recordingId'];assert await_nudge(0)['pending'] is False
  page.get_by_text('Transcript',exact=True).click();page.get_by_role('button',name='Transcribe available audio').click();final=await_state(lambda s:any(x['recordingId']==rid and x.get('processing',{}).get('state')=='complete' for x in s['sessions']));row=next(x for x in final['sessions'] if x['recordingId']==rid);assert row['state']=='interrupted' and row['processing']['partialAccepted'] and row['reason'];page.get_by_text('Summary, decisions and actions',exact=True).click();page.get_by_text('Partial recording: only available finalized audio and section notes were used;',exact=False).wait_for();assert await_nudge(0)['pending'] is False
  # First completed recording: Stop while a different section is mounted.
  page.get_by_label('Recording source').select_option('in-person');page.get_by_role('button',name='Start recording').click();page.get_by_text('● Recording',exact=True).wait_for();page.locator('#addSection').click();page.get_by_role('button',name='Handwritten',exact=True).click();page.get_by_label('Section name').fill('Other notes');page.get_by_role('button',name='Use template').click();page.wait_for_timeout(1200);page.get_by_role('button',name='Stop active recording').click();page.locator('#recordingIndicator').wait_for(state='hidden');assert await_nudge(1)['pending'] is False
  page.locator('#sectionPicker').select_option(label='Meeting finalization · Meeting');page.locator('#pageFrame[data-page-ready=true]').wait_for()
  try:page.get_by_role('button',name='Import permitted recording').wait_for()
  except Exception:print('RETURN DEBUG',records(),page.locator('#sectionSupplement').inner_text(),errors,flush=True);raise
  # Cancelling the chooser does not count or create a new meeting.
  with page.expect_file_chooser() as fc:page.get_by_role('button',name='Import permitted recording').click()
  fc.value.set_files([]);assert await_nudge(1)['pending'] is False
  buf=io.BytesIO()
  with wave.open(buf,'wb') as wav:
   wav.setnchannels(1);wav.setsampwidth(2);wav.setframerate(16000);wav.writeframes(struct.pack('<h',1000)*16000)
  with page.expect_file_chooser() as fc:page.get_by_role('button',name='Import permitted recording').click()
  fc.value.set_files({'name':'synthetic.wav','mimeType':'audio/wav','buffer':buf.getvalue()})
  await_state(lambda s:any(x.get('mode')=='imported' and x['state']=='stopped' for x in s['sessions']));assert await_nudge(2)['pending'] is False
  # Third completed recording; simulate app interruption after durable finalization
  # but before completion receipt persists, then verify startup recovery.
  page.get_by_role('button',name='Start recording').click();page.get_by_text('● Recording',exact=True).wait_for();page.wait_for_timeout(1200);page.get_by_role('button',name='Stop active recording').click();page.locator('#recordingIndicator').wait_for(state='hidden');state=await_state(lambda s:len([x for x in s['sessions'] if x['state']=='stopped'])==3);owner=await_nudge(3)['owner'];latest=max([x for x in state['sessions'] if x['state']=='stopped'],key=lambda x:x['startedAt']);page.evaluate("([owner,id])=>localStorage.removeItem('som-meeting-completed-v2:'+owner+':'+id)",[owner,latest['recordingId']]);assert await_nudge(2)['pending'] is False
  page.reload();page.locator('#pageFrame[data-page-ready=true]').wait_for();await_nudge(3);page.get_by_text('A personal ChatGPT or Claude summary may be more useful',exact=False).wait_for();assert page.locator('.meeting-nudge-host').is_visible()
  page.evaluate("window.dispatchEvent(new Event('online'))");page.wait_for_timeout(300);assert await_nudge(3)['pending'] is True
  page.get_by_role('button',name='Never show this tip again').click();assert await_nudge(3)['never'] is True;page.reload();page.locator('#pageFrame[data-page-ready=true]').wait_for();assert await_nudge(3)['never'] is True;assert not page.locator('.meeting-nudge-host .meeting-nudge').count();assert not errors,errors
  print('PASS actual editor interrupted verified partial audio explicit processing, detached Stop, cancelled and successful import, recovered completion idempotence, visible third nudge and persistent never-again (synthetic transcript fixture)',flush=True);b.close()
finally:server.shutdown()

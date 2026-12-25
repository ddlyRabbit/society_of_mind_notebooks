"""Actual editor+MediaRecorder, synthetic local chosen display audio and microphone.
No operating-system capture chooser or private audio is used."""
import os,threading,http.server,functools,io,wave,struct
from pathlib import Path
from playwright.sync_api import sync_playwright
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(Path(__file__).resolve().parent.parent/'web')));threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
pack="""const ids=['multilingual-thewhisper-turbo','qwen3.5-2b'];export async function getMeetingAIStatus(){return {available:true,ready:true,requiredModelIds:['thewhisper-turbo','qwen3.5-2b'],modelIds:ids,verifiedModelIds:ids,downloadRequired:false,requiredBytes:123};}export async function installMeetingAI(){throw Error('Unexpected download');}export async function summarizeMeetingAI(){throw Error('Synthetic media UI only; no inference');}"""
selector="""export const SELECTED_TRANSCRIPTION_FAMILY='thewhisper-turbo';export const THEWHISPER_NATIVE_TARGET={id:'native-thewhisper-turbo-q5_0'};export async function meetingSpeechSelector(){const preferred='multilingual-thewhisper-turbo',packs={[preferred]:{label:'Synthetic UI fixture—not real model',backend:'web',bytes:123}};return {preferred,packs,available:true,packSize:()=>123,fallbacks:()=>[],create:()=>({async status(){return {installed:true,verified:true}},async resetSpeakers(){},async transcribe(){throw Error('Synthetic media UI only; no inference')},stop(){}})}}"""
init="""localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}));
window.fixture={kind:'no-audio',calls:[],streams:[],contexts:[]};
function tone(hz){const c=new AudioContext(),o=c.createOscillator(),g=c.createGain(),d=c.createMediaStreamDestination();o.frequency.value=hz;g.gain.value=.05;o.connect(g);g.connect(d);o.start();c.resume();fixture.contexts.push(c);return d.stream.getAudioTracks()[0]}
Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async()=>{fixture.calls.push(['display',navigator.userActivation.isActive]);let c=document.createElement('canvas');c.width=c.height=32;let v=c.captureStream(1).getVideoTracks()[0];let stream=new MediaStream(fixture.kind==='no-audio'?[v]:[v,tone(440)]);fixture.streams.push(stream);return stream}});
Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{fixture.calls.push(['mic']);if(fixture.kind==='mic-denied')throw Error('Microphone denied');let stream=new MediaStream([tone(880)]);fixture.streams.push(stream);return stream}});"""
snapshot="""async()=>{const {Library}=await import('/src/library.js'),l=await new Library().open(),d=(await l.list())[0],s=d.sections[0],records=s.records||{};return {sessions:Object.values(records.meetingSessions||{}),chunks:Object.values(records.meetingChunks||{})};}"""
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage']);ctx=b.new_context(viewport={'width':1280,'height':920})
  ctx.route('**/*',lambda r:r.fulfill(content_type='text/javascript',body=pack) if r.request.url==base+'src/meeting-ai-pack.js' else r.fulfill(content_type='text/javascript',body=selector) if r.request.url==base+'src/meeting-speech-selector.js' else r.continue_() if r.request.url.startswith(base) else r.abort());page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.add_init_script(init);page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newTemplateNotebook')?.onclick)");page.locator('#newTemplateNotebook').click();page.get_by_role('button',name='Meeting',exact=True).click();page.get_by_label('Section name').fill('Online meeting');page.get_by_role('button',name='Use template').click();page.get_by_label('Recording source').select_option('online')
  assert page.evaluate('fixture.calls.length')==0
  page.get_by_role('button',name='Start recording').click();page.get_by_text('No shared audio track.',exact=False).wait_for();assert not page.evaluate(snapshot)['sessions'];assert page.evaluate("fixture.streams.every(s=>s.getTracks().every(t=>t.readyState==='ended'))")
  page.evaluate("fixture.kind='mic-denied'");page.get_by_role('button',name='Start recording').click();page.get_by_text('Microphone denied',exact=False).wait_for();assert not page.evaluate(snapshot)['sessions'];assert page.evaluate("fixture.streams.every(s=>s.getTracks().every(t=>t.readyState==='ended'))")
  page.evaluate("fixture.kind='ok'");page.get_by_role('button',name='Start recording').click();page.get_by_text('● Recording',exact=True).wait_for();assert page.evaluate("fixture.calls.filter(c=>c[0]==='display').every(c=>c[1])");page.get_by_text('Shared audio',exact=False).last.wait_for();page.wait_for_timeout(2200)
  page.get_by_role('button',name='Pause active recording').click();page.wait_for_function("document.querySelector('#recordingIndicator span').dataset.state==='paused'");page.get_by_text('Ⅱ Paused',exact=True).wait_for();assert page.evaluate("fixture.streams.slice(-2).every(s=>s.getAudioTracks().every(t=>!t.enabled))");page.get_by_role('button',name='Resume active recording').click();page.wait_for_function("document.querySelector('#recordingIndicator span').dataset.state==='recording'");page.get_by_text('● Recording',exact=True).wait_for();page.wait_for_timeout(2000)
  page.evaluate("fixture.streams.at(-2).getVideoTracks()[0].dispatchEvent(new Event('ended'))");page.locator('#recordingIndicator').wait_for(state='hidden',timeout=20000)
  for _ in range(40):
   state=page.evaluate(snapshot)
   if state['sessions'][0]['state']=='interrupted' and len(state['chunks'])>=4:break
   page.wait_for_timeout(150)
  else:raise AssertionError(state)
  assert set(c['source'] for c in state['chunks'])=={'microphone','remote'},state
  assert all(c['index']%2==(c['source']=='remote') and c['mime'].startswith('audio/') for c in state['chunks'])
  assert page.evaluate("fixture.streams.every(s=>s.getTracks().every(t=>t.readyState==='ended'))")
  page.get_by_label('Playback audio source').select_option('microphone');page.get_by_label('Playback audio source').select_option('remote')
  buf=io.BytesIO()
  with wave.open(buf,'wb') as wav:
   wav.setnchannels(1);wav.setsampwidth(2);wav.setframerate(16000);wav.writeframes(struct.pack('<h',1000)*16000)
  with page.expect_file_chooser() as fc:page.get_by_role('button',name='Import permitted recording').click()
  fc.value.set_files({'name':'synthetic.wav','mimeType':'audio/wav','buffer':buf.getvalue()})
  # The queue immediately replaces the transient import toast with processing status.
  for _ in range(100):
   state=page.evaluate(snapshot)
   if len(state['sessions'])==2 and any(x['mode']=='imported' and x['state']=='stopped' for x in state['sessions']) and any(c['source']=='imported-recording' and c['durationMs']==1000 for c in state['chunks']):break
   page.wait_for_timeout(150)
  else:raise AssertionError(state)
  assert not errors,errors
  print('PASS actual editor synthetic selected audio+mic, denied/no shared track no session, trusted chooser, two audio-only source tracks, pause/resume, source end stops both, durable chunks, source-specific playback choice and actual local WAV import',flush=True);b.close()
finally:server.shutdown()

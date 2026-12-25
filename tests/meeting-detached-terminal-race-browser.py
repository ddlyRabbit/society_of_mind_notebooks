"""Actual editor detached Stop race; hold exact synthetic terminal record commit."""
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
  b=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage']);ctx=b.new_context(viewport={'width':1280,'height':920});ctx.route('**/*',lambda r:r.fulfill(content_type='text/javascript',body=pack) if r.request.url==base+'src/meeting-ai-pack.js' else r.fulfill(content_type='text/javascript',body=selector) if r.request.url==base+'src/meeting-speech-selector.js' else r.continue_() if r.request.url.startswith(base) else r.abort());page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('console',lambda m:print('CONSOLE',m.text,flush=True) if m.type=='error' else None);page.add_init_script(init);page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newTemplateNotebook')?.onclick)");page.locator('#newTemplateNotebook').click();page.get_by_role('button',name='Meeting',exact=True).click();page.get_by_label('Section name').fill('Race meeting');page.get_by_role('button',name='Use template').click();page.evaluate("fixture.kind='ok'");page.get_by_role('button',name='Start recording').click();page.get_by_text('● Recording',exact=True).wait_for();page.locator('#addSection').click();page.get_by_role('button',name='Handwritten',exact=True).click();page.get_by_label('Section name').fill('Other notes');page.get_by_role('button',name='Use template').click();page.wait_for_function("document.querySelector('#sectionPicker').selectedOptions[0].textContent.includes('Other notes')")
  page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),original=Library.prototype.putSectionRecord;window.terminalHeld=false;window.releaseTerminal=null;Library.prototype.putSectionRecord=async function(...args){if(args[2]==='meetingSessions'&&args[4]?.state==='stopped'&&!window.terminalHeld){window.terminalHeld=true;await new Promise(r=>window.releaseTerminal=r);}return original.apply(this,args);};}""")
  page.wait_for_timeout(1200);page.get_by_role('button',name='Stop active recording').click();page.locator('#recordingIndicator').wait_for(state='hidden');page.wait_for_function('Boolean(window.releaseTerminal)')
  page.locator('#sectionPicker').select_option(label='Race meeting · Meeting');page.locator('#pageFrame[data-page-ready=true]').wait_for();page.get_by_text('Meeting recording',exact=True).wait_for()
  # Leave one full recovery polling interval while exact stopped CAS is held.
  page.wait_for_timeout(2300);during=page.evaluate(snapshot);assert during['sessions'][0]['state']=='recording',during
  page.evaluate('window.releaseTerminal()')
  for _ in range(100):
   state=page.evaluate(snapshot)
   if state['sessions'][0]['state']=='stopped' and state['chunks']:break
   page.wait_for_timeout(100)
  else:raise AssertionError((state,page.locator('#sectionSupplement').inner_text(),page.locator('#toast').inner_text(),errors))
  page.get_by_role('button',name='Import permitted recording').wait_for(timeout=10000);assert not page.get_by_text('Ⅱ Paused',exact=True).count();assert not page.get_by_text('● Recording',exact=True).count();assert 'Record changed elsewhere' not in page.locator('.meeting-status').inner_text();assert not errors,errors
  # A truly missing recorder after reload must still become interrupted,
  # without falsely marking a completed meeting or erasing prior clips.
  await_n=page.evaluate(nudge);assert await_n['count']==1
  page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),l=await new Library().open(),d=(await l.list())[0],s=d.sections[0],prior=Object.values(s.records.meetingSessions)[0];await l.putSectionRecord(d.id,s.id,'meetingSessions','missing-recorder',{...prior,recordingId:'missing-recorder',state:'recording',startedAt:Date.now(),elapsedMs:1000},{binding:null,lockTokens:[]});}""")
  page.reload();page.locator('#pageFrame[data-page-ready=true]').wait_for();page.locator('#sectionPicker').select_option(label='Race meeting · Meeting');page.get_by_text('Meeting recording',exact=True).wait_for()
  for _ in range(100):
   state=page.evaluate(snapshot);missing=next((s for s in state['sessions'] if s['recordingId']=='missing-recorder'),{})
   if missing.get('state')=='interrupted':break
   page.wait_for_timeout(100)
  else:raise AssertionError((state,page.locator('#sectionSupplement').inner_text(),page.locator('#toast').inner_text(),errors))
  assert 'ended or reloaded' in missing['reason'] and page.evaluate(nudge)['count']==1
  assert any(s['state']=='stopped' for s in state['sessions']) and state['chunks'];assert not errors,errors
  print('PASS actual held terminal CAS, reopen while stop finalizes, durable stopped state wins and mounted panel recovers without reload; genuinely missing recorder after reload still interrupted',flush=True);b.close()
finally:server.shutdown()

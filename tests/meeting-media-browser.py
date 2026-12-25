from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright
import json,time,os,tempfile,subprocess
root=Path(__file__).resolve().parents[1]
fixture=tempfile.TemporaryDirectory(prefix='som-meeting-test-')
voice=Path(fixture.name)/'speech.wav'
subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i',"flite=text='A private synthetic test. Alice will send the report.':voice=slt",'-ar','16000','-ac','1',str(voice)],check=True)
class Server(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(root),**kw)
 def log_message(self,*_):pass
srv=ThreadingHTTPServer(('127.0.0.1',0),Server);Thread(target=srv.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{srv.server_port}'
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM') or p.chromium.executable_path,args=['--no-sandbox','--disable-dev-shm-usage','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+str(voice)])
  ctx=browser.new_context(permissions=['microphone'],viewport={'width':390,'height':844} if os.getenv('NOTEBOOKS_MOBILE')=='1' else {'width':1070,'height':760},is_mobile=os.getenv('NOTEBOOKS_MOBILE')=='1',has_touch=os.getenv('NOTEBOOKS_MOBILE')=='1')
  page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('console',lambda m: print('console',m.type,m.text[:180],flush=True) if m.type=='error' else None)
  page.goto(url+'/tests/meeting-media-harness.html');page.wait_for_function('window.ready===true')
  page.get_by_role('button',name='Start recording').click();page.wait_for_function("document.querySelector('.meeting-status').textContent.includes('consent')")
  assert page.evaluate("Object.keys(records.meetingSessions||{}).length")==0
  page.get_by_role('checkbox',name='Recording consent').check();page.get_by_role('button',name='Start recording').click()
  page.get_by_text('● Recording',exact=True).wait_for(timeout=12000)
  page.wait_for_timeout(3000);page.evaluate('test.ink()');page.wait_for_timeout(13200)
  page.get_by_role('button',name='Pause',exact=True).click();page.get_by_text('Ⅱ Paused',exact=True).wait_for(timeout=12000)
  page.wait_for_timeout(700);page.get_by_role('button',name='Resume',exact=True).click();page.get_by_text('● Recording',exact=True).wait_for(timeout=12000)
  # Switch active top-level tab while device remains awake; capture must continue
  # on browser where background MediaRecorder is supported (not guarantee on phones).
  other=ctx.new_page();other.goto('about:blank');other.bring_to_front();page.wait_for_timeout(3500);page.bring_to_front()
  page.get_by_role('button',name='Stop recording').click()
  page.wait_for_function("Object.values(records.meetingSessions||{}).some(v=>v.state==='stopped')")
  page.wait_for_function("Object.keys(records.meetingChunks||{}).length>=2")
  data=page.evaluate("""async()=>{const id=Object.keys(records.meetingSessions)[0],chunks=await test.storage.list(test.scope,id);return {id,sessions:records.meetingSessions,chunks,markers:records.meetingInk,archive:await test.archive()}}""")
  print('CAPTURE',json.dumps(data),flush=True)
  assert len(data['chunks'])>=3 and data['archive']['count']==data['archive']['restored'] and data['archive']['remaining']==0
  assert data['markers'] and all(x['size']>100 for x in data['chunks'])
  page.get_by_text('Transcript',exact=True).click()
  page.locator("textarea[placeholder='Add additional transcript text']").fill('Alice will send the report by Friday.')
  page.get_by_role('button',name='Add transcript segment').click()
  page.wait_for_function("Object.keys(records.meetingTranscript||{}).length===1")
  page.get_by_text('Summary, decisions and actions',exact=True).click();page.get_by_role('button',name='Create local extractive summary').click()
  page.wait_for_function("Object.values(records.meetingSummary||{}).some(s=>s.actions.length===1)")
  assert page.evaluate("Object.values(records.meetingSummary)[0].actions[0].owner")=='Alice'
  page.get_by_text('Delete audio only',exact=True).click()
  page.locator('.meeting-delete input[type=checkbox]').check();page.get_by_role('button',name='Delete recording audio').click()
  page.wait_for_function("Object.keys(records.meetingAudioDeletion||{}).length===1")
  page.get_by_text('Audio removed; transcript, summary and handwritten/typed notes are retained.',exact=True).wait_for()
  result=page.evaluate("""async()=>({audio:(await test.storage.list(test.scope,Object.keys(records.meetingSessions)[0])).length,transcript:Object.keys(records.meetingTranscript).length,summary:Object.keys(records.meetingSummary).length})""")
  print('DELETION',result,'ERRORS',errors,flush=True);assert result=={'audio':0,'transcript':1,'summary':1} and not errors
  page.evaluate('test.lock()');assert page.locator('#root').inner_text()==''
  browser.close()
finally:srv.shutdown();fixture.cleanup()

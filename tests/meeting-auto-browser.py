"""Actual optional automatic post-stop local recognition and summary, synthetic speech only."""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright
import json,time,os,tempfile,subprocess
root=Path(__file__).resolve().parents[1]
fixture=tempfile.TemporaryDirectory(prefix='som-meeting-auto-')
voice=Path(fixture.name)/'speech.wav'
subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i',"flite=text='Alice will send the report by Friday. We decided to launch on Monday.':voice=slt",'-ar','16000','-ac','1',str(voice)],check=True)
packs=json.loads(subprocess.check_output(['node','--input-type=module','-e',"import {SPEECH_PACKS} from './web/src/meeting-asr-models.js';console.log(JSON.stringify(SPEECH_PACKS))"],cwd=root,text=True))
pack=packs['english-tiny'];weights=Path(os.environ['SOM_ASR_FIXTURES'])/'english-tiny'
class Server(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(root),**kw)
 def log_message(self,*_):pass
srv=ThreadingHTTPServer(('127.0.0.1',0),Server);Thread(target=srv.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{srv.server_port}'
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path=os.getenv('CHROMIUM') or p.chromium.executable_path,args=['--no-sandbox','--disable-dev-shm-usage','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+str(voice)])
  ctx=b.new_context(permissions=['microphone']);remote=[];blocked=[]
  def intercept(r):
   prefix='https://huggingface.co/'+pack['repo']+'/resolve/'+pack['revision']+'/'
   if r.request.url.startswith(prefix):
    name=r.request.url[len(prefix):];assert name in pack['files'];remote.append(name);return r.fulfill(status=200,path=weights/name,headers={'Access-Control-Allow-Origin':'*','Content-Type':'application/octet-stream'})
   blocked.append(r.request.url);r.abort()
  ctx.route('https://huggingface.co/**',intercept);ctx.on('request',lambda r: print('REQUEST',r.method,r.url,flush=True) if r.url.startswith('https:') else None);ctx.on('requestfailed',lambda r:print('FAILED',r.url,r.failure,flush=True));page=ctx.new_page();page.on('pageerror',lambda e:print('PAGE ERROR',e,flush=True));page.on('console',lambda m:print('console',m.type,m.text[:200],flush=True) if m.type=='error' else None);page.goto(url+'/tests/meeting-media-harness.html');page.wait_for_function('window.ready===true')
  assert not remote;print('Initial consent page',flush=True)
  page.get_by_text('Automatic local processing',exact=True).click()
  page.get_by_label('Automatic speech model').select_option('english-tiny')
  page.get_by_label('Automatic transcription language').select_option('en')
  page.get_by_role('button',name='Download and enable automatic processing').click()
  for i in range(16):
   page.wait_for_timeout(1000);v=page.locator('.meeting-status').inner_text();print('INSTALL',i,v,len(remote),blocked,flush=True)
   if 'Automatic local transcription and summary enabled' in v:break
  else:raise RuntimeError(page.locator('#root').inner_text())
  count=len(remote);assert count==len(pack['files']);print('Installed',count,flush=True)
  page.get_by_role('checkbox',name='Recording consent').check();page.get_by_role('button',name='Start recording').click()
  page.get_by_text('● Recording',exact=True).wait_for();page.wait_for_timeout(7000)
  assert page.evaluate("Object.keys(records.meetingTranscript||{}).length===0 && Object.keys(records.meetingSummary||{}).length===0")
  assert len(remote)==count
  print('Recorded without inference',flush=True);t=time.monotonic();page.get_by_role('button',name='Stop recording').click()
  try:page.wait_for_function("Object.values(records.meetingSessions||{}).some(x=>x.processing?.state==='complete')",timeout=180000)
  except Exception:print(page.locator('#root').inner_text(),page.evaluate('records'),flush=True);raise
  result=page.evaluate("({sessions:records.meetingSessions,transcript:records.meetingTranscript,summary:records.meetingSummary,checkpoints:records.meetingTranscriptState})")
  assert result['transcript'] and result['summary'] and result['checkpoints'] and not blocked and len(remote)==count,result
  print(json.dumps({'automaticResult':result,'secondsAfterStop':time.monotonic()-t,'remotePublicGets':count,'externalAfterInstall':len(remote)-count},indent=2),flush=True)
  page.evaluate('test.lock()');assert page.locator('#root').inner_text()==''
  b.close()
finally:srv.shutdown();fixture.cleanup()

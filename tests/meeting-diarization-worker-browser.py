"""Opt-in actual browser FP32 model proof; fixed public AMI fixtures, no user audio.
Run with SOM_DIAR_FIXTURES pointing to prior model/PCM evidence directory.
No app or model publication. Local server only.
"""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright
import os,json,time,tempfile
root=Path(__file__).resolve().parents[1];fixtures=Path(os.environ['SOM_DIAR_FIXTURES']).resolve()
names=['bilingual-turns']
class Server(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(root),**kw)
 def translate_path(self,p):
  if p in ['/model/model.onnx','/model/model.onnx_data']:return str(fixtures/'onnx'/p.split('/')[-1])
  if p.startswith('/fixture/') and p.split('/')[-1] in names:return str(fixtures.parent/'nemotron-bilingual'/'bilingual-turns.pcm')
  return super().translate_path(p)
 def do_GET(self):
  if self.path in ['/model/model.onnx','/model/model.onnx_data'] and self.headers.get('Range'):
   import re
   f=Path(self.translate_path(self.path));size=f.stat().st_size
   m=re.fullmatch(r'bytes=(\d+)-(\d+)',self.headers['Range'])
   if not m:self.send_error(416);return
   lo,hi=map(int,m.groups())
   if lo<0 or hi<lo or hi>=size:self.send_error(416);return
   self.send_response(206);self.send_header('Content-Length',str(hi-lo+1));self.send_header('Content-Range',f'bytes {lo}-{hi}/{size}');self.end_headers()
   with f.open('rb') as r:r.seek(lo);self.wfile.write(r.read(hi-lo+1))
   return
  super().do_GET()
 def log_message(self,*_):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Server);Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p,tempfile.TemporaryDirectory(dir=os.environ.get('SOM_DIAR_PROFILE_DIR')) as profile:
  browser=p.chromium.launch_persistent_context(profile,executable_path=os.getenv('CHROMIUM') or '/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
  page=browser.pages[0];page.set_default_timeout(300000);bad=[];base=f'http://127.0.0.1:{server.server_port}'
  page.on('request',lambda r:bad.append(r.url) if not r.url.startswith(base) and not r.url.startswith('blob:') else None);page.on('console',lambda m:print(m.type,m.text[:300],flush=True));page.on('pageerror',lambda e:print('PAGE ERROR',str(e),flush=True));page.goto(base+'/')
  result=page.evaluate("""async()=>{return await new Promise((resolve,reject)=>{const w=new Worker('/tests/meeting-diarization-worker-fixture.js',{type:'module'});w.onmessage=e=>{w.terminate();resolve(e.data);};w.onerror=e=>{w.terminate();reject(Error(e.message));};w.postMessage({});});}""")
  assert not bad,bad
  print('RESULT_JSON '+json.dumps(result),flush=True);browser.close()
finally:server.shutdown()

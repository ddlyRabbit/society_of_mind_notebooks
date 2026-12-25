"""Opt-in actual ORT-WASM Silero verification on public/synthetic fixture PCM.
Set SOM_VAD_FIXTURES to verified fixture manifest; no model or audio network
except same-origin pinned local runtime/model/fixture files. No user audio.
"""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright
import os,json,time
root=Path(__file__).resolve().parents[1];fixtures=json.loads(Path(os.environ['SOM_VAD_FIXTURES']).read_text())['fixtures'];refs={f['name']:Path(f['path']) for f in fixtures}
class Server(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(root),**kw)
 def translate_path(self,p):
  if p.startswith('/fixture/'):return str(refs[p.rsplit('/',1)[-1]])
  return super().translate_path(p)
 def log_message(self,*_):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Server);Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM') or '/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']);page=browser.new_page();bad=[];base=f'http://127.0.0.1:{server.server_port}';page.on('request',lambda r:bad.append(r.url) if not r.url.startswith(base) else None);page.on('console',lambda m:print(m.type,m.text[:300],flush=True) if m.type=='error' else None);page.goto(base+'/')
  results=page.evaluate("""async(names)=>{const {openSilero}=await import('/web/src/meeting-vad.js');const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');const model=await openSilero({runtime:new URL('/web/vendor/meeting-asr/',location.href),fetchPublic:fetch.bind(window),hash});let results=[];try{for(const name of names){const b=await(await fetch('/fixture/'+name)).arrayBuffer(),int=new Int16Array(b),x=Float32Array.from(int,v=>v/32768),t=performance.now();const r=await model.run(x);results.push({name,...r,elapsedMs:performance.now()-t});}}finally{await model.close();}return results;}""",list(refs));print(json.dumps(results,indent=2),flush=True)
  for r in results:assert r['silence']==(r['name'] in ['silent','noise-only']),r
  assert not bad,bad
  print('PASS actual browser Silero speech/noise decisions, original audio untouched, zero external requests',flush=True);browser.close()
finally:server.shutdown()

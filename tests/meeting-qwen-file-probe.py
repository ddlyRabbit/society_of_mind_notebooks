"""Development-only exact local File inference proof; does not claim production OPFS install or pre-create readiness."""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright
import os,hashlib,json
root=Path(__file__).resolve().parents[1];model=Path(os.environ['SOM_QWEN_GGUF']);h=hashlib.sha256()
with model.open('rb') as f:
 for b in iter(lambda:f.read(8*1024*1024),b''):h.update(b)
assert h.hexdigest()=='57a1085840f497d764a7fc5d346922dbde961efb54cc792ea81d694fd846a1d8'
class Server(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(root),**kw)
 def log_message(self,*_):pass
srv=ThreadingHTTPServer(('127.0.0.1',0),Server);Thread(target=srv.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path=os.getenv('CHROMIUM') or p.chromium.executable_path,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']);c=b.new_context();external=[];c.route('https://**',lambda r:(external.append(r.request.url),r.abort()));page=c.new_page();page.on('console',lambda m:print(m.type,m.text[:200],flush=True) if m.type=='error' else None);page.goto(f'http://127.0.0.1:{srv.server_port}/tests/meeting-qwen-file-probe.html');page.wait_for_function('typeof runModel==="function"');page.locator('#model').set_input_files(str(model));result=page.evaluate('()=>runModel()');assert result['capability'] and result['result']['modelId']=='qwen3.5-2b' and result['result']['verified'];x=result['result']['selection'];assert x['decisions']==['s1'] and x['actions']==['s2'] and x['questions']==['s3'] and not external,(x,external);print(json.dumps({'result':result,'externalRequests':external}),flush=True);b.close()
finally:srv.shutdown()

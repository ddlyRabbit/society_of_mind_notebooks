"""Actual pinned provider resumable OPFS install with synthetic model selftest.
Public model bytes served from exact verified local fixture, not network.
Separate from the full ASR+Qwen app readiness gate.
"""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright
import os,hashlib,json,tempfile,shutil,re
root=Path(__file__).resolve().parents[1];model=Path(os.environ['SOM_QWEN_GGUF']);h=hashlib.sha256()
with model.open('rb') as f:
 for b in iter(lambda:f.read(8*1024*1024),b''):h.update(b)
assert model.stat().st_size==1396198496 and h.hexdigest()=='57a1085840f497d764a7fc5d346922dbde961efb54cc792ea81d694fd846a1d8'
served=[]
class Server(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(root),**kw)
 def log_message(self,*_):pass
 def do_GET(self):
  if self.path!='/exact-public-qwen-model.gguf':return super().do_GET()
  size=model.stat().st_size;range_header=self.headers.get('Range');a=0;b=size-1
  if range_header:
   m=re.fullmatch(r'bytes=(\d+)-(\d*)',range_header);assert m;a=int(m[1]);b=min(b,int(m[2])) if m[2] else b
  served.append({'start':a,'end':b});self.send_response(206 if range_header else 200);self.send_header('Content-Type','application/octet-stream');self.send_header('Content-Length',str(b-a+1));self.send_header('Accept-Ranges','bytes');self.send_header('Access-Control-Allow-Origin','*');self.send_header('Access-Control-Expose-Headers','Content-Range'); 
  if range_header:self.send_header('Content-Range',f'bytes {a}-{b}/{size}')
  self.end_headers()
  try:
   with model.open('rb') as f:
    f.seek(a);remain=b-a+1
    while remain:
     data=f.read(min(1024*1024,remain));self.wfile.write(data);remain-=len(data)
  except (BrokenPipeError,ConnectionResetError):pass
srv=ThreadingHTTPServer(('127.0.0.1',0),Server);Thread(target=srv.serve_forever,daemon=True).start();origin=f'http://127.0.0.1:{srv.server_port}'
profile=tempfile.TemporaryDirectory(prefix='som-qwen-verified-',dir=str(root.parent/'meeting-local-summary-research'))
try:
 with sync_playwright() as p:
  ctx=p.chromium.launch_persistent_context(profile.name,executable_path=os.getenv('CHROMIUM') or p.chromium.executable_path,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']);external=[]
  def intercept(r):
   exact='https://huggingface.co/bartowski/Qwen_Qwen3.5-2B-GGUF/resolve/7d26695454df6de5fbcce2e58681e62dae06ce43/Qwen_Qwen3.5-2B-Q4_K_M.gguf'
   if r.request.url==exact:
    assert r.request.method=='GET' and not r.request.post_data and 'authorization' not in r.request.headers;r.fulfill(status=302,headers={'Location':origin+'/exact-public-qwen-model.gguf','Access-Control-Allow-Origin':'*'})
   else:external.append(r.request.url);r.abort()
  ctx.route('https://huggingface.co/**',intercept);page=ctx.pages[0];page.on('console',lambda m:print(m.type,m.text[:180],flush=True) if m.type in ('error','log') else None);page.goto(origin+'/tests/meeting-qwen-opfs-probe.html');page.wait_for_function('typeof cancelFirst==="function"')
  print('QUOTA',page.evaluate('()=>navigator.storage.estimate()'),flush=True)
  cancelled=page.evaluate('()=>cancelFirst()');print('CANCELLED',cancelled,served,flush=True);assert cancelled['observed']>=64*1024*1024
  result=page.evaluate('()=>installResume()');print('INSTALLED',json.dumps(result),served,flush=True);assert result['status']['installed'] and result['status']['verified'] and result['status']['modelId']=='qwen3.5-2b'
  assert any(r['start']>0 for r in served),'No actual partial range resume'
  page.reload();page.wait_for_function('typeof readReady==="function"');s=page.evaluate('()=>readReady()');assert s['verified'] and not external;print('PASS verified persistent status after reload, exact bytes',s,flush=True);ctx.close()
finally:srv.shutdown();profile.cleanup()

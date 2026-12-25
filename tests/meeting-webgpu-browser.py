"""Actual dedicated-worker probe for exact optional WebGPU executable bytes.
No model weights, credentials, GPU override or release flag in product.
Software flags are diagnostic-only, never production/browser config.
"""
import functools,http.server,threading,os,json
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent/'web'
worker="""import {physicalWebGPU} from '/src/meeting-ggml-webgpu-gate.js';
import {GGML_WEBGPU_RUNTIME_FILES,GGML_WEBGPU_RELEASE_VERIFIED} from '/src/meeting-ggml-model.js';
import {probeBrowserGGML} from '/src/meeting-web-ggml.js';
try{
const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance',forceFallbackAdapter:false});
const eligible=await physicalWebGPU(),runtime='/vendor/meeting-ggml/',files={};
for(const [name,spec] of Object.entries(GGML_WEBGPU_RUNTIME_FILES)){const r=await fetch(runtime+name,{credentials:'omit',redirect:'error'}),b=new Uint8Array(await r.arrayBuffer()),sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');if(!r.ok||b.length!==spec.bytes||sha!==spec.sha256)throw Error('actual exact runtime hash mismatch');files[name]=b;}
const u=URL.createObjectURL(new Blob([files['som-selected-webgpu.mjs']],{type:'text/javascript'}));let make;try{make=(await import(u)).default;}finally{URL.revokeObjectURL(u);}
const mod=await make({wasmBinary:files['som-selected-webgpu.wasm'],noInitialRun:true,print:()=>{},printErr:()=>{},locateFile:name=>new URL(runtime+name,self.location.href).href}),native=await mod._som_gpu_probe(),graphs=mod._som_gpu_graph_count();
await mod._som_close();
postMessage({eligible,adapter:!!adapter,fallback:adapter?.info?.isFallbackAdapter??null,shaderF16:adapter?.features.has('shader-f16')??false,native,graphs,release:GGML_WEBGPU_RELEASE_VERIFIED,provider:(await probeBrowserGGML()).available});
}catch(e){postMessage({error:String(e.message||e)});}
"""
class Handler(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  if self.path=='/probe-worker.mjs':
   self.send_response(200);self.send_header('Content-Type','text/javascript');self.end_headers();self.wfile.write(worker.encode());return
  return super().do_GET()
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)));threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
try:
 with sync_playwright() as p:
  for name,flags in [('ordinary',[]),('software-diagnostic',['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-dawn-features=allow_unsafe_apis'])]:
   b=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox',*flags]);c=b.new_context();external=[]
   def guard(r):
    if r.request.url.startswith(base):return r.continue_()
    external.append(r.request.url);return r.abort()
   c.route('**/*',guard);page=c.new_page();page.route(base+'harness',lambda r:r.fulfill(content_type='text/html',body='<!doctype html><title>WebGPU native gate probe</title>'));page.goto(base+'harness')
   result=page.evaluate("""()=>new Promise((resolve,reject)=>{const w=new Worker('/probe-worker.mjs',{type:'module'}),t=setTimeout(()=>{w.terminate();reject(Error('actual worker probe timed out'));},40000);w.onmessage=e=>{clearTimeout(t);w.terminate();resolve(e.data);};w.onerror=e=>{clearTimeout(t);w.terminate();reject(Error(e.message));};})""")
   assert 'error' not in result,result
   assert result['release'] is False and result['provider'] is False and result['graphs']==0 and not external,result
   if not result['eligible']: assert result['native']==0,result
   if name=='software-diagnostic': assert not result['eligible'] and result['native']==0,result
   print(json.dumps({'name':name,**result,'externalRequests':external}),flush=True);b.close()
finally:server.shutdown()

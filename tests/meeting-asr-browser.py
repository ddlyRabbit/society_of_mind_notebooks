"""Real local Whisper WASM quality test using synthetic consent-free spoken fixtures.
No user recording or private data. Supply verified public weights in
SOM_ASR_FIXTURES/<pack>/..., or the test downloads the pinned files itself.
"""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright
import os,time,json,subprocess,tempfile,hashlib,re
root=Path(__file__).resolve().parents[1]
packs=json.loads(subprocess.check_output(['node','--input-type=module','-e',"import {SPEECH_PACKS} from './web/src/meeting-asr-models.js';console.log(JSON.stringify(SPEECH_PACKS))"],cwd=root,text=True))
enabled=os.getenv('SOM_ASR_PACKS','').split(',') if os.getenv('SOM_ASR_PACKS') else (['english-tiny','multilingual-base'] if os.getenv('SOM_ASR_QUALITY','1')=='1' else ['english-tiny'])
refs=[
 ('slt','We decided to launch the prototype on Monday. Alice will send the report by Friday.'),
 ('rms','The next meeting is on Tuesday. Bob will review the budget tomorrow.'),
 ('slt','Our hardware team approved the change. We need to document the safety test.'),
 ('rms','Please send the results to the engineer. The deadline is next week.'),
 ('slt','We have a new project plan. I will share the notes today.'),
 ('rms','The software tests are complete. Thank you for joining the meeting.')
]
def wer(ref,actual):
 x=re.findall(r'[a-z0-9]+',ref.lower());y=re.findall(r'[a-z0-9]+',actual.lower());d=list(range(len(y)+1))
 for i,a in enumerate(x,1):
  q=[i]
  for j,b in enumerate(y,1):q.append(min(d[j]+1,q[-1]+1,d[j-1]+(a!=b)))
  d=q
 return d[-1],len(x)
with tempfile.TemporaryDirectory(prefix='som-asr-fixture-') as temp:
 td=Path(temp);weights=Path(os.environ['SOM_ASR_FIXTURES']) if os.getenv('SOM_ASR_FIXTURES') else td/'models'
 for pack_id in enabled:
  pack=packs[pack_id]
  for name,(size,digest) in pack['files'].items():
   f=weights/pack_id/name
   if not f.is_file():
    if os.getenv('SOM_ASR_FIXTURES'):raise RuntimeError('Missing pinned test fixture '+str(f))
    f.parent.mkdir(parents=True,exist_ok=True);u=f"https://huggingface.co/{pack['repo']}/resolve/{pack['revision']}/{name}"
    subprocess.run(['curl','-fsSL','--retry','2','--max-time','300',u,'-o',str(f)],check=True)
   assert f.stat().st_size==size and hashlib.sha256(f.read_bytes()).hexdigest()==digest,f
 for index,(voice,text) in enumerate(refs):
  subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i',f"flite=text='{text}':voice={voice}",'-ar','16000','-ac','1',str(td/f'voice{index}.wav')],check=True)
 class Server(SimpleHTTPRequestHandler):
  def __init__(self,*a,**kw):super().__init__(*a,directory=str(root),**kw)
  def translate_path(self,path):
   if path.startswith('/verified-public-speech-fixture/'):
    rel=path.split('/verified-public-speech-fixture/',1)[1];pack_id,_,name=rel.partition('/')
    if pack_id in enabled and name in packs[pack_id]['files']:return str(weights/pack_id/name)
   return super().translate_path(path)
  def end_headers(self):
   if self.path.startswith('/verified-public-speech-fixture/'):self.send_header('Access-Control-Allow-Origin','*')
   super().end_headers()
  def log_message(self,*_):pass
 srv=ThreadingHTTPServer(('127.0.0.1',0),Server);Thread(target=srv.serve_forever,daemon=True).start()
 try:
  with sync_playwright() as p:
   browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM') or p.chromium.executable_path,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
   context=browser.new_context();requests=[];network_after_download=[]
   def remote(route):
    u=route.request.url;match=next(((id,pack) for id,pack in packs.items() if '/'+pack['repo']+'/resolve/'+pack['revision']+'/' in u),None)
    if not match:network_after_download.append(u);return route.abort()
    id,pack=match;file=u.split('/resolve/'+pack['revision']+'/',1)[-1];p=weights/id/file
    if file not in pack['files'] or not p.is_file():network_after_download.append(u);return route.abort()
    assert route.request.method=='GET' and not route.request.post_data and 'authorization' not in route.request.headers
    requests.append(u);print('MODEL',id,file,flush=True);route.fulfill(status=302,headers={'Access-Control-Allow-Origin':'*','Location':f'http://127.0.0.1:{srv.server_port}/verified-public-speech-fixture/{id}/{file}'}) if p.stat().st_size>32*1024*1024 else route.fulfill(status=200,path=p,headers={'Access-Control-Allow-Origin':'*','Content-Type':'application/octet-stream'})
   context.route('https://huggingface.co/**',remote)
   context.on('request',lambda r: network_after_download.append(r.url) if r.url.startswith('https://') and not r.url.startswith('https://huggingface.co/') else None)
   context.route(f'http://127.0.0.1:{srv.server_port}/synthetic-voice-*',lambda r:r.fulfill(status=200,path=td/('voice'+r.request.url.rsplit('-',1)[-1]+'.wav'),headers={'Content-Type':'audio/wav'}))
   page=context.new_page();page.on('requestfailed',lambda r: print('REQUEST FAILED',r.url,r.failure,flush=True));page.on('console',lambda m: print('CONSOLE',m.type,m.text[:150],flush=True) if m.type in ('error','log') else None);page.goto(f'http://127.0.0.1:{srv.server_port}/web/index.html')
   start=time.monotonic()
   result=page.evaluate("""async({packs,count})=>{const m=await import('/web/src/meeting-asr.js');let output={};for(const pack of packs){const x=new m.LocalSpeech();try{let last=-1;await x.install(pack,p=>{const n=Math.floor(100*p.loaded/p.total/10);if(n!==last){last=n;console.log('Install '+pack+' '+(n*10)+'%')}});console.log('Installed '+pack);let out=[];for(let n=0;n<count;n++){let bytes=new Uint8Array(await (await fetch('/synthetic-voice-'+n)).arrayBuffer());const start=performance.now();out.push(await x.transcribe(pack,bytes,'en'));console.log('Transcribed '+pack+' clip '+n+' '+Math.round(performance.now()-start)+'ms');}output[pack]=out;}finally{x.stop();}}return output;}""",{'packs':enabled,'count':len(refs)})
   for pack,results in result.items():
    errors=words=0;labels=[]
    for (voice,ref),r in zip(refs,results):
     text=' '.join(s['text'] for s in r['segments']);a,b=wer(ref,text);errors+=a;words+=b
     labels.append({'voice':voice,'suggested':list({s['speaker'] for s in r['segments']}),'errors':a,'words':b,'transcript':text})
    print(json.dumps({'pack':pack,'WER':errors/words,'errors':errors,'words':words,'suggestions':labels},ensure_ascii=False),flush=True)
    assert len(results)==len(refs) and all(r['segments'] for r in results),'Local inference did not produce transcript'
   assert len(requests)==sum(len(packs[p]['files']) for p in enabled) and not network_after_download,(requests,network_after_download)
   print('PASS actual local speech inference, verified model downloads only; no external audio requests; seconds',time.monotonic()-start,flush=True)
   browser.close()
 finally:srv.shutdown()

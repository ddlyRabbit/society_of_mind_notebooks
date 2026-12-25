"""Actual archived-web disabled AI test. Only historic fixture data is synthetic."""
import functools,http.server,threading,os,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve()/'web'
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
snapshot="""async()=>{const {Library}=await import('/src/library.js'),l=await new Library().open();return (await l.list()).map(d=>({id:d.id,sections:d.sections.map(s=>({id:s.id,type:s.type,title:s.title,records:s.records})),pages:d.pages.map(p=>p.id)}));}"""
seed="""async()=>{const {Library}=await import('/src/library.js'),{MeetingStorage}=await import('/src/meeting-storage.js'),m=await import('/src/meeting-model.js'),l=await new Library().open(),doc=(await l.list())[0],auth={binding:null,lockTokens:doc.lockTokens||[]},rid='fixture-recording';if(doc.sections.some(s=>['meeting','voice','lecture','interview'].includes(s.type)))throw Error('Actual gate allowed creation');const updated=await l.createSection(doc.id,{title:'Historical meeting fixture',type:'meeting',afterPageId:doc.pages.at(-1).id},auth),s=updated.sections.find(x=>x.title==='Historical meeting fixture'),scope=await m.scopeHash({docId:doc.id,sectionId:s.id,binding:null});const wave=new Uint8Array(44+16000),v=new DataView(wave.buffer),str=(o,t)=>wave.set(new TextEncoder().encode(t),o);str(0,'RIFF');v.setUint32(4,wave.length-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,16000,true);for(let i=0;i<8000;i++)v.setInt16(44+i*2,Math.round(200*Math.sin(i*.1)),true);const c=m.chunkRecord({recordingId:rid,index:0,startMs:0,durationMs:1000,mime:'audio/wav',size:wave.length,sha256:await m.sha256(wave)});await new MeetingStorage().put(scope,rid,c,wave);await l.putSectionRecord(doc.id,s.id,m.RECORDINGS,rid,{recordingId:rid,state:'stopped',startedAt:Date.now()-1000,elapsedMs:1000,syncAudio:false,engine:'historical-test-fixture',consent:true},auth);await l.putSectionRecord(doc.id,s.id,m.CHUNKS,m.chunkId(rid,0),c,auth);await l.putSectionRecord(doc.id,s.id,m.TRANSCRIPT,'fixture-transcript',m.transcriptSegment({recordingId:rid,chunkIndex:0,startMs:0,endMs:1000,speaker:'Unknown speaker',text:'Historic transcript retained.',engine:'manual'}),auth);await l.putSectionRecord(doc.id,s.id,m.SUMMARY,rid,{recordingId:rid,method:'local-extractive',overview:[{id:'fixture-transcript',quote:'Historic transcript retained.',startMs:0,audioSource:'microphone'}],decisions:[],actions:[],questions:[]},auth);return {id:s.id,scope,sha:c.sha256};}"""
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path=os.environ['CHROMIUM'],args=['--no-sandbox','--disable-dev-shm-usage'])
  for mobile in [False,True]:
   ctx=b.new_context(viewport={'width':393,'height':852} if mobile else {'width':1280,'height':920},is_mobile=mobile,has_touch=mobile,color_scheme='dark' if mobile else 'light');model=[];external=[];errors=[]
   def route(r):
    u=r.request.url
    if 'huggingface.co' in u or u.split('?')[0].lower().endswith(('.onnx','.gguf','.safetensors','.bin')):
     model.append(u);r.abort();return
    if not u.startswith(base):external.append(u);r.abort();return
    r.continue_()
   ctx.route('**/*',route);page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
   page.add_init_script("""localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}));window.micRequests=0;window.displayRequests=0;Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{window.micRequests++;throw Error('must not request mic');}});Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async()=>{window.displayRequests++;throw Error('must not request display');}});Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:async()=>({quota:1024,usage:1023})});""")
   page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newTemplateNotebook')?.onclick)")
   page.locator('#folderFilter').select_option(value='@unfiled');page.locator('#newNotebook').click();page.locator('#pageFrame[data-page-ready=true]').wait_for();before=page.evaluate(snapshot)
   page.locator('#addSection').click();page.get_by_role('button',name='Meeting',exact=True).click()
   download=page.get_by_role('button',name='Download Meeting AI',exact=True);use=page.get_by_role('button',name='Use template',exact=True);download.wait_for();assert download.is_disabled() and use.is_disabled()
   assert page.get_by_role('button',name='Start recording').count()==0;assert page.evaluate(snapshot)==before;page.get_by_role('button',name='Cancel',exact=True).click()
   # Real product modules, no synthetic AI readiness or mock installation.
   for quota in (1024,10000000000):
    result=page.evaluate("""async(quota)=>{Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:async()=>({quota,usage:0})});const a=await import('/src/meeting-ai-pack.js');const s=await a.getMeetingAIStatus();let rejected=false;try{await a.installMeetingAI()}catch{rejected=true;}return{status:s,rejected};}""",quota)
    assert not result['status']['available'] and not result['status']['ready'] and result['rejected'],result
   assert page.evaluate(snapshot)==before
   seeded=page.evaluate(seed);page.reload();page.locator('#pageFrame[data-page-ready=true]').wait_for();page.locator('#sectionPicker').select_option(seeded['id'])
   page.get_by_text('Recording',exact=True).wait_for()
   assert page.get_by_role('button',name='Start recording').count()==0 and page.get_by_role('button',name='Import permitted recording').count()==0
   page.get_by_role('button',name='Play from time',exact=True).click();page.locator("audio[aria-label='Recording playback']").evaluate("""a=>new Promise((ok,no)=>{if(a.readyState>=1&&a.duration>0)ok();else{a.addEventListener('loadedmetadata',ok,{once:true});setTimeout(()=>no(Error('historical playback unavailable')),10000);}})""")
   page.get_by_text('Transcript',exact=True).click();assert page.locator("textarea[aria-label^='Transcript text']").input_value()=='Historic transcript retained.'
   page.get_by_text('Summary, decisions and actions',exact=True).click();page.get_by_text('Key points',exact=True).click();page.get_by_text('Historic transcript retained.',exact=True).last.wait_for()
   for text in ['Start recording','Transcribe on this device','Transcribe available audio','Regenerate local summary','Create local summary']:assert page.get_by_role('button',name=text,exact=True).count()==0,text
   assert page.evaluate('window.micRequests===0 && window.displayRequests===0');assert not model and not external and not errors,(model,external,errors)
   print('PASS actual disabled Meeting AI '+('touch mobile' if mobile else 'desktop')+' cold/ample/low quota install denied; no new meeting/record/mic/display/model requests; existing local recording playback+transcript+summary recovered',flush=True);ctx.close()
  b.close()
finally:server.shutdown()

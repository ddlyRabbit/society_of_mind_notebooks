"""Actual web app without Meeting AI. Only the fixture recordings are synthetic.

The web app records and keeps meetings, and has no models: none can be installed, none is asked for, and no
microphone or screen is asked for before someone presses Record. A meeting made elsewhere, or by an earlier version,
can still be played and read."""
import functools,http.server,threading,os,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_flow import returning,new_notebook,open_library,page_ready,tab
root=Path(sys.argv[1]).resolve()/'web'
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
snapshot="""async()=>{const {Library}=await import('/src/library.js'),l=await new Library().open();return (await l.list()).map(d=>({id:d.id,sections:d.sections.map(s=>({id:s.id,type:s.type,title:s.title,records:Object.fromEntries(Object.entries(s.records||{}).filter(([,rows])=>Object.keys(rows).length))})),pages:d.pages.map(p=>p.id)}));}"""
seed="""async()=>{const {Library}=await import('/src/library.js'),{MeetingStorage}=await import('/src/meeting-storage.js'),m=await import('/src/meeting-model.js'),c2=await import('/src/meeting-compose.js'),l=await new Library().open(),doc=(await l.list()).find(d=>d.title==='Made elsewhere'),auth={binding:null,lockTokens:doc.lockTokens||[]},rid='fixture-recording';const updated=await l.createSection(doc.id,{title:'Historical meeting fixture',type:'meeting',afterPageId:doc.pages.at(-1).id},auth),s=updated.sections.find(x=>x.title==='Historical meeting fixture'),scope=await m.scopeHash({docId:doc.id,sectionId:s.id,binding:null});const wave=new Uint8Array(44+16000),v=new DataView(wave.buffer),str=(o,t)=>wave.set(new TextEncoder().encode(t),o);str(0,'RIFF');v.setUint32(4,wave.length-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,16000,true);for(let i=0;i<8000;i++)v.setInt16(44+i*2,Math.round(200*Math.sin(i*.1)),true);const c=m.chunkRecord({recordingId:rid,index:0,startMs:0,durationMs:1000,mime:'audio/wav',size:wave.length,sha256:await m.sha256(wave)});await new MeetingStorage().put(scope,rid,c,wave);await l.putSectionRecord(doc.id,s.id,m.RECORDINGS,rid,{recordingId:rid,state:'stopped',startedAt:Date.now()-1000,elapsedMs:1000,syncAudio:false,engine:'historical-test-fixture',consent:true},auth);await l.putSectionRecord(doc.id,s.id,m.CHUNKS,m.chunkId(rid,0),c,auth);await l.putSectionRecord(doc.id,s.id,m.TRANSCRIPT,'fixture-transcript',m.transcriptSegment({recordingId:rid,chunkIndex:0,startMs:0,endMs:1000,speaker:'Unknown speaker',text:'Historic transcript retained.',engine:'manual'}),auth);await l.putSectionRecord(doc.id,s.id,c2.TRANSCRIPT_BLOCKS,m.chunkId(rid,0),{recordingId:rid,index:0,startMs:0,endMs:1000,text:'Historic transcript retained.',language:'en'},auth);await l.putSectionRecord(doc.id,s.id,m.SUMMARY,rid,{recordingId:rid,schema:c2.SUMMARY_SCHEMA,language:'en',generatedAt:Date.now(),keyPoints:[{text:'Historic summary retained.'}],actions:[],questions:[]},auth);return {id:s.id,scope,sha:c.sha256};}"""
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path=os.environ['CHROMIUM'],args=['--no-sandbox','--disable-dev-shm-usage'])
  for mobile in [False,True]:
   ctx=returning(b.new_context(viewport={'width':393,'height':852} if mobile else {'width':1280,'height':920},is_mobile=mobile,has_touch=mobile,color_scheme='dark' if mobile else 'light'));model=[];external=[];errors=[]
   def route(r):
    u=r.request.url
    if 'huggingface.co' in u or u.split('?')[0].lower().endswith(('.onnx','.gguf','.safetensors','.bin')):
     model.append(u);r.abort();return
    if not u.startswith(base):external.append(u);r.abort();return
    r.continue_()
   ctx.route('**/*',route);page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
   page.add_init_script("""window.micRequests=0;window.displayRequests=0;Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{window.micRequests++;throw Error('must not request mic');}});Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async()=>{window.displayRequests++;throw Error('must not request display');}});Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:async()=>({quota:1024,usage:1023})});""")
   page.set_default_timeout(15000);NONE=['Transcribe','Create notes','Update summary','Try now'];quiet=lambda:page.evaluate('window.micRequests===0 && window.displayRequests===0')
   def no_ai():
    assert page.get_by_role('button',name='Download').count()==0 and page.locator('.meeting-progress').is_visible()==False
    for text in NONE:assert page.get_by_role('button',name=text).count()==0,text
   page.goto(base);new_notebook(page,'Made here');tab(page,'insert');page.locator('#addMeeting').click();bar=page.locator('.meeting-bar').first;record=bar.get_by_role('button',name='● Record',exact=True);record.wait_for()
   # The card says that notes are not made here, and offers no model. Adding it recorded nothing and asked for nothing.
   bar.locator('.meeting-notice').wait_for();assert bar.locator('.meeting-notice').inner_text().strip();no_ai();assert quiet()
   before=page.evaluate(snapshot);assert [s['type'] for s in before[0]['sections']].count('meeting')==1 and not any((s.get('records') or {}).get('meetingSessions') for s in before[0]['sections']),before
   # Real product modules, no synthetic AI readiness or mock installation.
   for quota in (1024,10000000000):
    result=page.evaluate("""async(quota)=>{Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:async()=>({quota,usage:0})});const a=await import('/src/meeting-ai-pack.js');const s=await a.getMeetingAIStatus();let rejected=false;try{await a.installMeetingAI()}catch{rejected=true;}return{status:s,rejected};}""",quota)
    assert not result['status']['available'] and not result['status']['ready'] and result['rejected'],result
   assert page.evaluate(snapshot)==before
   # Only a press asks for the microphone. It is refused here, and no empty recording stays behind.
   record.click();page.wait_for_function('window.micRequests===1');page.wait_for_function("document.querySelector('.meeting-status').textContent.trim().length>0");record.wait_for();assert page.evaluate('window.displayRequests')==0 and page.evaluate(snapshot)==before
   open_library(page);page.locator('#newNotebook').click();page.wait_for_function("document.querySelector('#docName')?.value==='Untitled notebook'");page_ready(page);page.locator('#docName').fill('Made elsewhere');page.locator('#docName').press('Enter');page.locator('#documents .document',has_text='Made elsewhere').wait_for(state='attached')
   page.evaluate(seed);page.reload();page_ready(page)
   card=page.locator('.meeting-workspace').first;card.locator('.meeting-recording').wait_for();no_ai()
   stored=page.evaluate(snapshot);card.locator('.meeting-listen').click();card.locator('.meeting-player audio').evaluate("""a=>new Promise((ok,no)=>{const fine=()=>a.readyState>=1&&a.duration>0;if(fine())ok();else{a.addEventListener('loadedmetadata',ok,{once:true});setTimeout(()=>fine()?ok():no(Error('historical playback unavailable')),10000);}})""")
   card.locator('summary',has_text='Transcript').click();card.locator('.meeting-transcript p',has_text='Historic transcript retained.').wait_for()
   card.get_by_role('textbox',name='Key points',exact=True).get_by_text('Historic summary retained.').wait_for();no_ai();assert page.evaluate(snapshot)==stored,'reading a meeting changes nothing in it'
   assert page.evaluate('window.micRequests===0 && window.displayRequests===0');assert not model and not external and not errors,(model,external,errors)
   print('PASS actual disabled Meeting AI '+('touch mobile' if mobile else 'desktop')+' ample/low quota install denied; a meeting is added without a recording, microphone, display or model request; only Record asks for the microphone; existing local recording playback+transcript+summary recovered',flush=True);ctx.close()
  b.close()
finally:server.shutdown()

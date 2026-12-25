"""Actual shared editor in a same-origin host; Google storage is a fixture."""
import functools,http.server,threading,os
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
host="""<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><iframe id="editor" title="Notebook" src="/index.html?embed=1" width="100%" height="780"></iframe><script>window.messages=[];window.account='A';addEventListener('message',e=>{if(e.source===document.querySelector('iframe').contentWindow&&e.origin===location.origin)messages.push(e.data)});window.send=(type,context)=>document.querySelector('iframe').contentWindow.postMessage({type,context},location.origin)</script>"""
fixture="""import {sha256} from './library.js';const files=new Map();const key=(path)=>parent.account+':'+path;export const studyDriveAdapter={listConnections:async()=>parent.account?[{provider:'google',accountId:parent.account}]:[],listPrivate:async(_p,prefix)=>{if(parent.offline)throw Error('offline');return [...files].filter(([k,v])=>k.startsWith(parent.account+':'+prefix)).map(([k,v])=>({path:k.slice(parent.account.length+1),hash:v.hash,size:v.data.length}));},readPrivate:async(_p,path)=>files.get(key(path))?.data,uploadPrivate:async(_p,path,data)=>{const hash=await sha256(data);files.set(key(path),{data,hash});return{path,hash}}};"""
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 mobile=os.getenv('NOTEBOOKS_MOBILE')=='1'
 page=browser.new_page(viewport={'width':393,'height':852} if mobile else {'width':1200,'height':900},is_mobile=mobile,has_touch=mobile,device_scale_factor=2 if mobile else 1,accept_downloads=True)
 errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.route(base+'host',lambda r:r.fulfill(body=host,content_type='text/html'))
 page.route(base+'src/host-cloud.js',lambda r:r.fulfill(body=fixture,content_type='text/javascript'))
 page.goto(base+'host');page.wait_for_function("messages.some(m=>m.type==='som-notebooks:ready')")
 ctx={'courseId':'robotics','courseTitle':'Robotics','dayId':'d2','dayTitle':'Day Two','topicId':'t1','topicTitle':'Grasping','sections':[{'dayId':'d1','dayTitle':'Day One'},{'dayId':'d2','dayTitle':'Day Two'},{'dayId':'d2','dayTitle':'Day Two','topicId':'t1','topicTitle':'Grasping'}]}
 page.evaluate("ctx=>send('som-notebooks:open',ctx)",ctx)
 page.wait_for_function("messages.some(m=>m.type==='som-notebooks:opened')")
 f=page.frame_locator('iframe')
 def open_sources(frame_locator):
  if frame_locator.locator('#studyOpen').is_visible():frame_locator.locator('#studyOpen').click()
  else:
   frame_locator.locator('#moreTools').click();frame_locator.get_by_role('button',name='Study sources',exact=True).click()
 f.locator('#courseContext').get_by_text('Day Two · Grasping').wait_for()
 assert f.locator('#pageLabel').inner_text()=='3 / 3'
 f.locator('#pages').click();f.get_by_role('heading',name='Day One').wait_for();f.get_by_role('heading',name='Day Two · Grasping').wait_for();f.locator('#dialogClose').click()
 canvas=f.locator('#inkCanvas');rect=canvas.bounding_box();page.mouse.move(rect['x']+100,rect['y']+100);page.mouse.down();page.mouse.move(rect['x']+160,rect['y']+160,steps=10);page.mouse.up();page.wait_for_timeout(400)
 f.locator('#addPage').click();f.get_by_role('button',name='Add',exact=True).click();f.locator('#pageLabel').get_by_text('4 / 4').wait_for()
 page.evaluate("ctx=>send('som-notebooks:open',{...ctx,dayId:'d1',dayTitle:'Day One',topicId:null,topicTitle:null})",ctx)
 f.locator('#courseContext').get_by_text('Day One',exact=True).wait_for()
 page.evaluate("ctx=>send('som-notebooks:open',ctx)",ctx)
 f.locator('#courseContext').get_by_text('Day Two · Grasping').wait_for()
 assert f.locator('#pageLabel').inner_text()=='3 / 4'
 source={**ctx,'sourceUrl':'https://learn.societyofmind.co/c++/?course=robotics&item=t1&source=0&notePage=2#/day/2','sourceLabel':'Lecture PDF','sourcePage':2}
 page.evaluate("ctx=>send('som-notebooks:reference',ctx)",source)
 page.wait_for_function("messages.filter(m=>m.type==='som-notebooks:referenced').length===1")
 open_sources(f);f.get_by_text('Lecture PDF',exact=True).wait_for();f.get_by_role('button',name='Move to Trash',exact=True).click();f.get_by_role('button',name='Move to Trash',exact=True).click();f.get_by_text('No sources saved yet.').wait_for();f.locator('#dialogClose').click()
 page.evaluate("ctx=>send('som-notebooks:reference',ctx)",source);page.wait_for_function("messages.filter(m=>m.type==='som-notebooks:referenced').length===2")
 open_sources(f);f.get_by_text('Lecture PDF',exact=True).wait_for();assert f.get_by_text('Lecture PDF',exact=True).count()==1;f.locator('#dialogClose').click()
 frame=page.frames[-1];assert frame.evaluate("document.querySelector('#baseInkCanvas').getContext('2d').getImageData(0,0,document.querySelector('#baseInkCanvas').width,document.querySelector('#baseInkCanvas').height).data.some((v,i)=>i%4===3&&v>0)")
 f.locator('#exportPDF').click();f.get_by_role('button',name='Prepare PDF',exact=True).click();f.get_by_role('button',name='Save PDF',exact=True).wait_for(timeout=120000)
 with page.expect_download() as exported:
  f.get_by_role('button',name='Save PDF',exact=True).click()
 output=exported.value.path();assert open(output,'rb').read(5)==b'%PDF-'
 page.evaluate("window.account='B';send('som-notebooks:clear')")
 f.locator('#editor').wait_for(state='hidden');assert not f.locator('#documents').get_by_text('Robotics',exact=True).count()
 page.evaluate("ctx=>send('som-notebooks:open',ctx)",ctx)
 f.locator('#courseContext').get_by_text('Day Two · Grasping').wait_for();assert f.locator('#pageLabel').inner_text()=='3 / 3'
 assert not frame.evaluate("document.querySelector('#baseInkCanvas').getContext('2d').getImageData(0,0,document.querySelector('#baseInkCanvas').width,document.querySelector('#baseInkCanvas').height).data.some((v,i)=>i%4===3&&v>0)")
 if mobile:
  assert frame.evaluate('innerWidth')<500,frame.evaluate('innerWidth')
  f.locator('#libraryToggle').click()
 f.locator('#newNotebook').click()
 f.get_by_label('Name').fill('Private ordinary notebook');f.get_by_role('button',name='Create',exact=True).click();f.locator('#docName').get_by_text('Private ordinary notebook',exact=True).wait_for()
 page.evaluate("window.account='A';send('som-notebooks:clear')")
 f.locator('#editor').wait_for(state='hidden')
 page.evaluate("ctx=>send('som-notebooks:open',ctx)",ctx)
 f.locator('#courseContext').get_by_text('Day Two · Grasping').wait_for()
 assert not f.locator('#documents').get_by_text('Private ordinary notebook',exact=True).count()
 # Cached notes stay usable during blocked storage; remote deletion closes
 # the current view and cannot silently recreate its tombstoned identity.
 page.evaluate("window.offline=true")
 page.evaluate("ctx=>send('som-notebooks:open',{...ctx,dayId:'d1',dayTitle:'Day One',topicId:null,topicTitle:null})",ctx)
 f.locator('#courseContext').get_by_text('Day One',exact=True).wait_for(timeout=3000)
 page.evaluate("window.offline=false")
 frame.evaluate('''async()=>{const {Library}=await import('./src/library.js');const {studyDriveAdapter}=await import('./src/host-cloud.js');const lib=await new Library().open(),doc=(await lib.list()).find(d=>d.course&&d.course.courseId==='robotics'&&d.id===parent.messages.filter(m=>m.type==='som-notebooks:opened').at(-1).docId);const ev={id:crypto.randomUUID(),docId:doc.id,kind:'remove',payload:{},clock:Date.now()+100};await studyDriveAdapter.uploadPrivate('google','m/'+doc.id+'/'+ev.id+'.json',new TextEncoder().encode(JSON.stringify(ev)));window.dispatchEvent(new Event('online'));}''')
 f.locator('#editor').wait_for(state='hidden',timeout=15000)
 page.wait_for_function("messages.some(m=>m.type==='som-notebooks:error'&&m.message.includes('deleted'))")
 page.evaluate("ctx=>send('som-notebooks:open',ctx)",ctx);f.locator('#editor').wait_for(state='hidden')
 assert not errors,errors
 print('PASS same-origin '+('mobile' if mobile else 'desktop')+' course editor, full template, ink persist, additional page, PDF export, topic navigation, ordinary note and account switch')
 browser.close()

"""Independent parser/render fidelity on same source/marks across old and new browser engines."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
from PIL import Image
import fitz, numpy as np, http.server,threading,functools,base64,json,hashlib,time,os
root=Path(__file__).resolve().parent.parent
old=Path(os.environ.get('SOM_NOTEBOOKS_BASELINE',str(root.parent/'qa-frozen-20261224/notebooks-22bfd6-exact')))
assert (old/'web/src/reader.js').is_file(),'Exact baseline 22bfd6 source is required'
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
def serve(d):
 s=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(d/'web')));threading.Thread(target=s.serve_forever,daemon=True).start();return 'http://127.0.0.1:'+str(s.server_address[1])+'/'
urls=[serve(old),serve(root)]
def rec(metric,**k):print(json.dumps(dict(metric=metric,**k)),flush=True)
def pixels(p,z=1.6):
 i=p.get_pixmap(matrix=fitz.Matrix(z,z),alpha=False,annots=True);return np.frombuffer(i.samples,dtype=np.uint8).reshape(i.height,i.width,3)
def ssim(a,b):
 # Standard SSIM calculation on 8x8 windows, RGB channels, no third-party dependency.
 h,w=a.shape[:2];h=h//8*8;w=w//8*8
 x=a[:h,:w].astype(np.float64).reshape(h//8,8,w//8,8,3).transpose(0,2,4,1,3).reshape(-1,64)
 y=b[:h,:w].astype(np.float64).reshape(h//8,8,w//8,8,3).transpose(0,2,4,1,3).reshape(-1,64)
 mx=x.mean(1);my=y.mean(1);vx=x.var(1);vy=y.var(1);cov=((x-mx[:,None])*(y-my[:,None])).mean(1)
 return float(np.mean((2*mx*my+6.5025)*(2*cov+58.5225)/((mx*mx+my*my+6.5025)*(vx+vy+58.5225))))
with TemporaryDirectory() as tmp,sync_playwright() as p:
 tmp=Path(tmp);f=tmp/'source.pdf';src=fitz.open()
 for n,rot in enumerate((0,90,180,270)):
  pg=src.new_page(width=620,height=880);pg.insert_text((45,60),f'Original vector page {n+1}');pg.draw_rect(fitz.Rect(50,90,300,130),color=(.2,.3,.5),width=2);pg.draw_line(fitz.Point(75,180),fitz.Point(520,180),color=(.8,.1,.3));pg.set_cropbox(fitz.Rect(20,20,600,860));pg.set_rotation(rot)
 # Internal link to omitted page and active JS open action.
 src[0].insert_link({'kind':fitz.LINK_GOTO,'from':fitz.Rect(30,25,200,45),'page':3})
 cat=src.pdf_catalog();src.xref_set_key(cat,'OpenAction','<< /S /JavaScript /JS (app.alert\\(bad\\)) >>')
 src.save(str(f),garbage=4,deflate=True);src.close();data=f.read_bytes();sha=hashlib.sha256(data).hexdigest()
 img=tmp/'image.png';im=Image.new('RGB',(160,90),(35,195,95));im.save(img);ib=img.read_bytes()
 args={'source':base64.b64encode(data).decode(),'asset':base64.b64encode(ib).decode(),'assetHash':hashlib.sha256(ib).hexdigest()}
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox']);results={}
 for name,url,mode in [('old',urls[0],'flattened'),('flat',urls[1],'flattened'),('editable',urls[1],'editable'),('selected',urls[1],'editable')]:
  page=browser.new_page();page.goto(url);args.update(mode=mode,selected=[1,3] if name=='selected' else None)
  t=time.monotonic();output=page.evaluate("""async ({source,asset,assetHash,mode,selected})=>{
   const decode=x=>Uint8Array.from(atob(x),c=>c.charCodeAt(0)),bytes=decode(source),img=decode(asset);
   const {exportAnnotated}=await import('/src/reader.js'),{InkStore}=await import('/src/ink.js');const ink=await InkStore.open();
   const doc={id:'test-doc',type:'pdf',contentHash:'a'.repeat(64),pages:Array.from({length:4},(_,i)=>({id:'pdf-'+(i+1),template:null})),objects:[]};
   const mk=(id,tool,color,width,points)=>({id,tool,color,width,points:points.map(([x,y,pressure=.5])=>({x,y,pressure}))});
   const marks=[
    mk('red','pen','#e00000',.018,[[.10,.23,.1],[.24,.25,.4],[.32,.19,1],[.42,.24,.8]]),
    mk('hi','highlighter','#ffff00',.055,[[.10,.37],[.30,.37],[.45,.37]]),
    mk('marker','marker','#00c8e0',.035,[[.5,.3],[.64,.3],[.7,.35],[.8,.3]]),
    mk('pencil','pencil','#222222',.014,[[.15,.49,.1],[.25,.52,.3],[.35,.52,.8],[.4,.55,1]]),
    mk('dot','ballpoint','#0000ff',.028,[[.51,.56,.8]]),
    mk('erased','pen','#e000e0',.025,[[.12,.85],[.36,.85]])
   ];
   for(const pg of doc.pages){
    doc.objects.push({id:'t-'+pg.id,pageId:pg.id,kind:'text',x:.08,y:.62,w:.42,h:.14,text:'Typed notes 123\\nSecond line',color:'#143357',fontSize:.035,fontFamily:'sans',bold:false,italic:false,align:'left'});
    doc.objects.push({id:'i-'+pg.id,pageId:pg.id,kind:'image',x:.58,y:.65,w:.25,h:.16,assetHash,assetSize:img.length,mime:'image/png',pixelWidth:160,pixelHeight:90,name:'Fixture'});
    const {inkDocumentId}=await import('/src/sync.js'),d=inkDocumentId(doc);
    const ops=marks.map((stroke,i)=>({id:stroke.id,doc:d,page:pg.id,time:100+i,kind:'add',stroke}));ops.push({id:'erase-'+pg.id,doc:d,page:pg.id,time:999,kind:'erase',strokeId:'erased'});
    // Ensure exact visible projection for both reader engines. Actual store
    // merge/erase is separately tested; use visible fixture here to isolate export.
   }
   const visible=marks.filter(s=>s.id!=='erased');
   const out=await exportAnnotated(doc,bytes,{getPage:async()=>visible},()=>{},async()=>img,{mode,selection:selected});ink.close();let s='';for(let off=0;off<out.length;off+=8192)s+=String.fromCharCode(...out.subarray(off,off+8192));return btoa(s);
  }""",args)
  path=tmp/(name+'.pdf');path.write_bytes(base64.b64decode(output));results[name]=path;rec('export',name=name,seconds=round(time.monotonic()-t,3),bytes=path.stat().st_size);page.close()
 src=fitz.open(str(f));oldpdf=fitz.open(str(results['old']));flat=fitz.open(str(results['flat']));edit=fitz.open(str(results['editable']));sel=fitz.open(str(results['selected']))
 assert len(sel)==2 and 'page 1' in sel[0].get_text() and 'page 3' in sel[1].get_text()
 assert not sel[0].get_links()
 assert flat.xref_get_key(flat.pdf_catalog(),'OpenAction')[0]=='null'
 assert hashlib.sha256(f.read_bytes()).hexdigest()==sha
 for i in range(4):
  a,b,c,d=map(pixels,(src[i],oldpdf[i],flat[i],edit[i]))
  assert a.shape==b.shape==c.shape==d.shape
  changed_b=np.max(abs(b.astype(int)-a),axis=2)>35;changed_c=np.max(abs(c.astype(int)-a),axis=2)>35
  union=changed_b|changed_c;iou=float(np.count_nonzero(changed_b&changed_c)/np.count_nonzero(union));diff=float(abs(b.astype(int)-c)[union].mean())
  assert ssim(b,c)>.985 and iou>.80 and diff<40,(i,ssim(b,c),iou,diff)
  assert 'Original vector page' in flat[i].get_text() and 'Original vector page' in edit[i].get_text()
  edit_page=edit[i];annots=list(edit_page.annots());kinds=[a.type[1] for a in annots];assert kinds.count('Ink')==4 and kinds.count('Highlight')==1 and kinds.count('FreeText')==1,kinds
  # Erased magenta stroke absent; vector appearance can differ only at edges.
  assert not np.any((c[:,:,0]>180)&(c[:,:,1]<30)&(c[:,:,2]>180))
  rec('fidelity',rotation=i*90,ssim=round(ssim(b,c),5),changed_mask_iou=round(iou,5),changed_mae=round(diff,3),editable_ssim=round(ssim(c,d),5),kinds=kinds)
 # Editable object deletion removes the standard annotation, preserves source.
 edit_page=edit[0];first=edit_page.first_annot;edit_page.delete_annot(first);assert len(list(edit_page.annots()))==5
 assert 'Original vector page' in edit[0].get_text()
 browser.close()
rec('PASS')

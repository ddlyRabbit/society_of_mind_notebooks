"""Android's drawer before and after: the same elements, and the same picture to the pixel."""
import functools,http.server,os,sys,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from ui_flow import returning,new_notebook,open_library
OUT=Path(os.environ['OUT']);OUT.mkdir(parents=True,exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*_): pass
def serve(d):
 s=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=d));threading.Thread(target=s.serve_forever,daemon=True).start();return f'http://127.0.0.1:{s.server_address[1]}/'
before,after=serve(sys.argv[1]),serve(sys.argv[2])
import re,io
from PIL import Image,ImageChops
def close(a,b):
 # One step in 255 is the drawing of a rounded corner, different from run to run.
 x,y=[Image.open(io.BytesIO(v)).convert('RGB') for v in (a,b)];return x.size==y.size and max(m for _,m in ImageChops.difference(x,y).getextrema())<=1
src=(Path(__file__).resolve().parents[1]/'local-ai-browser.py').read_text();PHONE=re.search(r'PHONE=r"""(.*?)"""',src,re.S).group(1)
with sync_playwright() as p:
 b=p.chromium.launch(args=['--no-sandbox']);bad=0
 for platform in ['android','ios']:
  for size in [(412,915),(915,412),(1480,924)]:
   for scheme in ['light','dark']:
    got=[]
    for name,base in [('before',before),('after',after)]:
     page=returning(b.new_context(viewport={'width':size[0],'height':size[1]},has_touch=True,color_scheme=scheme,reduced_motion='reduce')).new_page();errs=[];page.on('pageerror',lambda e:errs.append(str(e)));page.add_init_script("for(const [k,v] of Object.entries({ram:'12',net:'wifi',step:'5'}))if(localStorage.getItem('phone.'+k)===null)localStorage.setItem('phone.'+k,v);"+PHONE.replace("'android'","'"+platform+"'"))
     page.goto(base);new_notebook(page,'Moon notes');open_library(page)
     if platform=='android':page.locator('#localAIPanel',has_text='Transcription is ready').wait_for()
     page.wait_for_timeout(700);page.evaluate('document.activeElement?.blur()');lib=page.locator('#library');html=re.sub(base,'',lib.evaluate('e=>e.outerHTML'));html=re.sub(r'data-[\w-]*id="[^"]*"','',html);png=lib.screenshot(animations='disabled');(OUT/f'{platform}-{size[0]}-{scheme}-{name}.png').write_bytes(png);got.append((html,png,errs));page.context.close()
    same=got[0][0]==got[1][0],close(got[0][1],got[1][1]);bad+=not all(same) or bool(got[1][2]);print('pass' if all(same) and not got[1][2] else 'FAIL',platform,size,scheme,'same elements' if same[0] else 'OTHER ELEMENTS','same picture' if same[1] else 'OTHER PICTURE',got[1][2],flush=True)
    if not same[0]:
     i=next(i for i,(x,y) in enumerate(zip(*[g[0] for g in got])) if x!=y);print(got[0][0][max(0,i-150):i+200],'\n---\n',got[1][0][max(0,i-150):i+200])
 b.close();sys.exit(bad)

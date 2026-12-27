"""Turns the captured screens into WebP at a few widths, and trims the films' posters. Run: python3 media.py <folder of captures>"""
import sys,os,json,shutil,glob,subprocess
from PIL import Image
src=sys.argv[1];here=os.path.dirname(os.path.abspath(__file__));img=here+'/../site/img';flm=here+'/../site/film';shutil.rmtree(img,ignore_errors=True);shutil.rmtree(flm,ignore_errors=True);os.makedirs(img);os.makedirs(flm)
M={}
def still(path,name,widths,q=84,crop=None):
    i=Image.open(path).convert('RGB')
    if crop:i=i.crop(crop(i))
    ws=[w for w in widths if w<i.width]+([i.width] if i.width<=max(widths) else [])
    for w in ws:i.resize((w,round(i.height*w/i.width)),Image.LANCZOS).save(f'{img}/{name}-{w}.webp',quality=q,method=6)
    M[name]=dict(w=ws[-1],h=round(i.height*ws[-1]/i.width),widths=ws)
bar=lambda i:(0,0,i.width-30,i.height)
def pair(folder,name,widths,**k):
    for m in('light','dark'):still(f'{src}/{folder}/{name}-{m}.png',f'{name}-{m}',widths,**k)
D=[640,1100,1600,2200]
for n in('desk-notebook','desk-diagram','desk-parts','desk-pdf','desk-moon-42'):pair('screens',n,D)
top=lambda i:(0,0,i.width,1266) # the library, without the storage and settings links under it
pair('screens','desk-library',D,crop=top)
for n in('desk-insert','desk-page','desk-bread'):still(f'{src}/screens/{n}.png',n,D)
still(f'{src}/screens/desk-search.png','desk-search',D,crop=top)
for n in('phone-library','phone-notebook-top','phone-notebook-b'):pair('phone',n,[360,720,1082])
still(f'{src}/phone/phone-pdf.png','phone-pdf',[360,720,1082])
for n in('tablet-notebook-top','tablet-moon-38'):pair('phone',n,[480,960,1440])
still(f'{src}/phone/tablet-pdf.png','tablet-pdf',[480,960,1440])
pair('phone','long',[700,1386],crop=lambda i:(0,0,i.width-24,5120))
for n in('desk-ink-before','desk-ink-after','desk-reader-consent'):still(f'{src}/read/{n}.png',n,D)
for p in glob.glob(f'{src}/meeting/desk-*.png'):still(p,os.path.basename(p)[:-4],D)
for p in glob.glob(f'{src}/*/film-*.mp4'):
    if 'film-scroll' in p or 'film-tablet' in p or 'film-read' in p:continue # recorded, not used on the site
    n=os.path.basename(p)[:-4];shutil.copy(p,flm);subprocess.run(['ffmpeg','-loglevel','error','-y','-i',p,'-c:v','libvpx-vp9','-crf','36','-b:v','0','-row-mt','1','-cpu-used','4','-an',flm+'/'+n+'.webm'],check=True);i=Image.open({'film-phone':p[:-4]+'-first.png','film-meeting':src+'/meeting/desk-summary-light.png'}.get(n,p[:-4]+'-last.png')).convert('RGB');v=Image.open(p[:-4]+'-last.png').size;i=i.resize(v,Image.LANCZOS) if i.size!=v else i;i.save(f'{img}/{n}.webp',quality=82,method=6);M[n]=dict(w=i.width,h=i.height)
json.dump(M,open(here+'/media.json','w'),indent=0,sort_keys=True)
print(len(M),sum(os.path.getsize(f) for f in glob.glob(img+'/*'))//1024,'KB images',sum(os.path.getsize(f) for f in glob.glob(flm+'/*'))//1024,'KB films')

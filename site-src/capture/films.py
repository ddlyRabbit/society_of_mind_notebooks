"""Puts finished films on the site: python3 films.py <folder of captures> name[:poster second] ...  (poster: last frame unless a second is given)"""
import sys,os,json,shutil,subprocess,glob
from PIL import Image
here=os.path.dirname(os.path.abspath(__file__));site=here+'/../../site';M=json.load(open(here+'/../media.json'))
for a in sys.argv[2:]:
    n,_,at=a.partition(':');src=glob.glob(f'{sys.argv[1]}/*/{n}.mp4')[0];shutil.copy(src,site+'/film/')
    subprocess.run(['ffmpeg','-loglevel','error','-y','-i',src,'-c:v','libvpx-vp9','-crf','34','-b:v','0','-row-mt','1','-cpu-used','2','-an',f'{site}/film/{n}.webm'],check=True)
    p='/tmp/poster.png';subprocess.run(['ffmpeg','-loglevel','error','-y',*(['-ss',at] if at else ['-sseof','-0.2']),'-i',src,'-frames:v','1','-update','1',p],check=True)
    i=Image.open(p).convert('RGB');i.save(f'{site}/img/{n}.webp',quality=84,method=6);M[n]=dict(w=i.width,h=i.height);print(n,i.size,os.path.getsize(f'{site}/film/{n}.mp4')//1024,os.path.getsize(f'{site}/film/{n}.webm')//1024,'KB')
json.dump(M,open(here+'/../media.json','w'),indent=0,sort_keys=True)

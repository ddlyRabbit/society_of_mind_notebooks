"""Centre-line strokes for handwriting, traced from the app's bundled Caveat font."""
import json,sys,math,numpy as np
from PIL import Image,ImageDraw,ImageFont
from skimage.morphology import skeletonize
F='/home/claude/society_of_mind_notebooks/web/fonts/Caveat-Regular.ttf'
S=150;font=ImageFont.truetype(F,S);asc=int(S*1.05)
N=[(-1,0),(1,0),(0,-1),(0,1),(-1,-1),(-1,1),(1,-1),(1,1)]
cache={}
def glyph(ch):
    if ch in cache:return cache[ch]
    adv=font.getlength(ch);W=int(adv+S);im=Image.new('L',(W,int(S*1.8)),0)
    ImageDraw.Draw(im).text((S//2,20),ch,font=font,fill=255)
    a=np.array(im)>120
    if not a.any():cache[ch]=(adv,[]);return cache[ch]
    sk=skeletonize(a);pts=set(map(tuple,np.argwhere(sk)))
    def nb(p):
        out=[]
        for d in N:
            q=(p[0]+d[0],p[1]+d[1])
            if q in pts:
                if d[0] and d[1] and ((p[0]+d[0],p[1]) in pts or (p[0],p[1]+d[1]) in pts):continue
                out.append(q)
        return out
    G={p:nb(p) for p in pts};used=set();e=lambda a,b:(a,b) if a<b else (b,a)
    def walk(p,q):
        path=[p,q];used.add(e(p,q))
        while True:
            cur=path[-1];k=path[max(0,len(path)-9)];dx,dy=cur[0]-k[0],cur[1]-k[1];best=None;bs=-9
            for r in G[cur]:
                if e(cur,r) in used:continue
                # look ahead a few pixels for direction
                a,b=cur,r
                for _ in range(6):
                    n=[x for x in G[b] if x!=a]
                    if len(n)!=1:break
                    a,b=b,n[0]
                vx,vy=b[0]-cur[0],b[1]-cur[1];s=(dx*vx+dy*vy)/((math.hypot(dx,dy)*math.hypot(vx,vy)) or 1)
                if s>bs:bs,best=s,r
            if best is None or (bs<-.35 and len(G[cur])>2):break
            used.add(e(cur,best));path.append(best)
        return path
    strokes=[]
    ends=sorted([p for p in pts if len(G[p])==1],key=lambda p:(p[1]*.8+p[0]*.5))
    for p in ends+sorted(pts,key=lambda p:p[1]*.8+p[0]*.5):
        for q in G[p]:
            if e(p,q) not in used:strokes.append(walk(p,q))
    iso=[p for p in pts if not G[p]]
    out=[];dots=[]
    for s in strokes:
        if len(s)<7 and len(strokes)>1:
            if len(G[s[0]])>1 or len(G[s[-1]])>1:continue
            arr=np.array(s,float).mean(0);dots.append(tuple(arr));continue
        arr=np.array(s,float);k=5
        pad=np.vstack([np.repeat(arr[:1],k,0),arr,np.repeat(arr[-1:],k,0)])
        sm=np.array([pad[i:i+2*k+1].mean(0) for i in range(len(arr))]);sm[0]=arr[0];sm[-1]=arr[-1]
        idx=list(range(0,len(sm),4));idx=idx if idx[-1]==len(sm)-1 else idx+[len(sm)-1]
        out.append([((sm[i][1]-S//2)/S,(sm[i][0]-asc-20)/S+.12) for i in idx])
    for p in iso+dots:out.append([((p[1]-S//2)/S,(p[0]-asc-20)/S+.12)]*2)
    out.sort(key=lambda s:(min(x for x,_ in s)))
    cache[ch]=(adv/S,out);return cache[ch]
rng=np.random.default_rng(7)
def text(s,x,y,size,color='#1c1e2a',width=.0022,aspect=595.28/841.89,sp=1.0):
    """x,y page fractions (baseline); size = em in page widths."""
    out=[];cx=x
    for ch in s:
        if ch==' ':cx+=.27*size*sp;continue
        adv,st=glyph(ch);jy=rng.normal(0,.012);rot=rng.normal(0,.018);k=1+rng.normal(0,.02)
        for q in st:
            n=len(q);P=[]
            if n==2 and q[0]==q[1]:q=[q[0],(q[0][0]+.012,q[0][1]+.012)]
            for i,(gx,gy) in enumerate(q):
                X=gx*math.cos(rot)-gy*math.sin(rot);Y=gx*math.sin(rot)+gy*math.cos(rot)
                pr=.5+.16*math.sin(math.pi*i/max(1,n-1))
                P.append([round(cx+X*size*k,5),round(y+(Y*k+jy)*size*aspect,5),round(pr,2)])
            out.append(dict(tool='pen',color=color,width=width,points=P))
        cx+=adv*size*sp
    return out
def curve(fn,n,color='#1c1e2a',width=.0022,tool='pen',j=.0006):
    P=[];jx=jy=0
    for i in range(n+1):
        x,y=fn(i/n);jx=jx*.9+rng.normal(0,j)*.4;jy=jy*.9+rng.normal(0,j)*.4
        P.append([round(x+jx,5),round(y+jy,5),round(.55+.1*math.sin(i*.4),2)])
    return dict(tool=tool,color=color,width=width,points=P)
def line(a,b,**k):return curve(lambda t:(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t+.0015*math.sin(t*3)),24,**k)
def circle(c,r,aspect=595.28/841.89,a0=-1.2,a1=5.3,**k):return curve(lambda t:(c[0]+r*math.cos(a0+(a1-a0)*t),c[1]+r*aspect*math.sin(a0+(a1-a0)*t)),60,**k)
def preview(strokes,path,W=1000):
    H=int(W*841.89/595.28);im=Image.new('RGB',(W,H),'white');d=ImageDraw.Draw(im)
    for s in strokes:d.line([(p[0]*W,p[1]*H) for p in s['points']],fill=s['color'],width=max(2,int(s['width']*W)))
    im.save(path)
if __name__=='__main__':
    st=[]
    for i,l in enumerate(['Backyard telescope: first light tonight','Moon rises 8:40, look for Tycho and Clavius','abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ','0123456789 f/8 = 1200 mm, ask Meera? (yes!) & +']):st+=text(l,.05,.08+i*.06,.05)
    preview(st,'t.png');print(len(st))
def messy(s,x,y,size,color='#1c1e2a',width=.0026,aspect=595.28/841.89,seed=3,gap=.2):
    """The same letters from a hurried hand: uneven size, slant, spacing and baseline."""
    r=np.random.default_rng(seed);out=[];cx=x;slant=.10;drift=0
    for n,ch in enumerate(s):
        slant=slant*.6+r.normal(-.02,.13)*.7;drift=drift*.75+r.normal(0,.028)
        if ch==' ':cx+=(gap+r.uniform(-.02,.05))*size;continue
        adv,st=glyph(ch);kx=1.16+r.normal(0,.13);ky=.94+r.normal(0,.12);rot=r.normal(0,.07);ph=r.uniform(0,6,4);am=r.uniform(.006,.017)
        for q in st:
            m=len(q);P=[]
            if m==2 and q[0]==q[1]:q=[q[0],(q[0][0]+.02,q[0][1]+.03)]
            for i,(gx,gy) in enumerate(q):
                X=gx*kx;Y=gy*ky;X-=Y*slant;X+=am*math.sin(9*gy+ph[0])+am*.7*math.sin(17*gx+ph[1]);Y+=am*math.sin(10*gx+ph[2])+am*.7*math.sin(15*gy+ph[3])
                X,Y=X*math.cos(rot)-Y*math.sin(rot),X*math.sin(rot)+Y*math.cos(rot)
                P.append([round(cx+X*size,5),round(y+(Y+drift)*size*aspect,5),round(.5+.2*math.sin(math.pi*i/max(1,m-1)),2)])
            out.append(dict(tool='pen',color=color,width=width,points=P))
        cx+=adv*size*kx*(.97+r.normal(0,.035))
    return out

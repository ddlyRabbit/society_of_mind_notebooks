# Hears a piece; when it does not add up, cuts it at its longest pause and hears both halves, and so on.
import json,subprocess,sys,time
lab,model,vad,dir_,out,*names=sys.argv[1:];p=subprocess.Popen([lab,model,vad],stdin=subprocess.PIPE,stdout=subprocess.PIPE,encoding='utf-8',errors='replace');R=16000;F=.032
def ask(s):p.stdin.write(s+'\n');p.stdin.flush();return json.loads(p.stdout.readline())
def runs(v,d,gap=.2):
    on=[];s=None
    for i,x in enumerate(v+[0]*40):
        if x>=(.5 if s is None else .35):
            if s is None:s=i
            e=i
        elif s is not None and (i-e)*F>=gap:on.append([s*F,min(d,(e+1)*F)]);s=None
    return on
def missed(v,d,segs):
    """The longest stretch of speech that no words lie over."""
    best=0;now=0
    for i,x in enumerate(v):
        t=i*F
        if x>=.5:
            if any(s[0]-.15<=t<=s[1]+.15 for s in segs):now=0
            else:now+=F;best=max(best,now)
    return best
def hear(a,b,short,log,depth=0,other=True):
    d=(b-a)/R;v=ask(f'W {a} {b}')['vad'];ctx=1500 if not short or d>24 else max(320,int((d+1.6)*50/64+1)*64);r=ask(f'F auto {ctx}');segs=r['segments'];gap=missed(v,d,segs);probe=[]
    if ctx==1500 and depth==0:
        for t in range(0,int(d)):
            x=max(0,t-1);y=min(30,t+2);q=ask(f'P {int(x*50)} {int((y-x)*50)}')['top'][0];probe.append([t]+q)
    row={'a':a/R,'b':b/R,'ctx':ctx,'ms':r['ms'],'lang':r['lang'],'p':r['p'],'gap':gap,'depth':depth,'segs':segs,'probe':probe};log.append(row)
    far=max((q[2] for q in probe if q[1]!=r['lang'] and r['lang']=='en'),default=0);doubt=r['p']<.985 or gap>.6 or far>.7;row['far']=far
    ph=runs(v,d);cuts=[]
    for (s,e),(s2,e2) in zip(ph,ph[1:]):
        before=sum(y-x for x,y in ph if y<=e+.001);after=sum(y-x for x,y in ph if x>=s2-.001)
        if before>=.7 and after>=.7:cuts.append((s2-e,(e+s2)/2))
    if not doubt or not cuts or depth>5:return [dict(row)]
    c=max(cuts)[1];m=a+int(c*R);return hear(a,m,short,log,depth+1)+hear(m,b,short,log,depth+1)
for name in names:
    meta=json.load(open(f'{dir_}/{name}.json'));n=ask(f'L {dir_}/{name}.raw')['n'];res={'meta':meta}
    for key,short in (('short',True),('long',False)):
        log=[];leaves=[]
        for a in range(0,n,480000):
            b=min(n,a+480000)
            if b-a<8000:break
            leaves.append(hear(a,b,short,log))
        res[key]={'log':log,'leaves':leaves}
        if key=='short' and all(len(l)==1 for l in leaves):res['long']=res['short'];break
    json.dump(res,open(f'{out}/{name}.json','w'),ensure_ascii=False);print(name,round(meta['seconds']),len(res['short']['log']),len(res['long']['log']),flush=True)

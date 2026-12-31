import json,subprocess,sys
lab,model,vad,dir_,out,*names=sys.argv[1:];p=subprocess.Popen([lab,model,vad],stdin=subprocess.PIPE,stdout=subprocess.PIPE,encoding='utf-8',errors='replace')
def ask(s):p.stdin.write(s+'\n');p.stdin.flush();return json.loads(p.stdout.readline())
def phrases(vad,n,gap=.2,least=.25):
    F=.032;on=[];s=None
    for i,x in enumerate(vad+[0]*40):
        if x>=(.5 if s is None else .35):
            if s is None:s=i
            e=i
        elif s is not None and (i-e)*F>=gap:
            a,b=s*F,min(n,(e+1)*F);s=None
            if b-a>=least:on.append([a,b])
    return on
for name in names:
    meta=json.load(open(f'{dir_}/{name}.json'));n=ask(f'L {dir_}/{name}.raw')['n'];rows=[]
    for a in range(0,n,480000):
        b=min(n,a+480000)
        if b-a<16000:break
        d=(b-a)/16000;v=ask(f'W {a} {b}')['vad'];w={'from':a/16000,'to':b/16000,'phrases':[],'slide':[]};ph=phrases(v,d);w['vad']=v
        w['encode']=ask('E')['ms'];w['sot']=ask('P 0 1500')
        for t in range(0,int(d)):
            x=max(0,t+.5-1.5);y=min(30,t+.5+1.5);w['slide'].append([t,ask(f'P {int(x*50)} {int((y-x)*50)}')])
        w['en'],w['hi']=ask('Q en 0 30'),ask('Q hi 0 30')
        for s,e in ph:w['phrases'].append({'start':s,'end':e,**{l:ask(f'Q {l} {max(.02,s-.1):.2f} {e:.2f}') for l in ('en','hi')}})
        w['full']=ask('F auto');rows.append(w)
    json.dump({'meta':meta,'windows':rows},open(f'{out}/{name}.json','w'),ensure_ascii=False);print(name,round(meta['seconds']),flush=True)

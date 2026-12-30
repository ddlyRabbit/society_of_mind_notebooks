import json,subprocess,sys,time
lab,model,vad,dir_,out,*names=sys.argv[1:];p=subprocess.Popen([lab,model,vad],stdin=subprocess.PIPE,stdout=subprocess.PIPE,encoding='utf-8',errors='replace')
def ask(s):p.stdin.write(s+'\n');p.stdin.flush();return json.loads(p.stdout.readline())
def phrases(vad,n,gap=.3,least=.12):
    F=.032;on=[];s=None;q=0
    for i,x in enumerate(vad+[0]*40):
        if x>=.5:
            if s is None:s=i
            q=0;e=i+1
        elif s is not None and x<.35:
            q+=1
            if q*F>=gap:
                if (e-s)*F>=least:on.append([s*F,min(n,e*F)])
                s=None;q=0
    return on
for name in names:
    meta=json.load(open(f'{dir_}/{name}.json'));n=ask(f'L {dir_}/{name}.raw')['n'];rows=[]
    for a in range(0,n,480000):
        b=min(n,a+480000)
        if b-a<16000:break
        v=ask(f'W {a} {b}')['vad'];w={'from':a/16000,'to':b/16000,'full':ask('F auto 0'),'clips':[],'phrases':[]};ph=phrases(v,(b-a)/16000)
        w['encode']=ask('E')['ms'];w['slide']=[]
        for t in range(0,int((b-a)/16000)):w['slide'].append([t,[ask(f'P {max(0,int((t+.5-h/2)*50))} {int(h*50) if t+.5+h/2<=30 else int((30-max(0,t+.5-h/2))*50)}') for h in (2,4)]])
        for s,e in ph:
            f,k=int(s*50),max(5,int((e-s)*50)+5);k=min(k,1500-f);w['phrases'].append({'start':s,'end':e,'range':ask(f'P {f} {k}'),'by':{l:ask(f'D {l} 0 {f} {k}')['segments'] for l in ('en','hi')}})
        for i,(s,e) in enumerate(ph):
            x,y=a+int(max(0,s-.15)*16000),min(b,a+int((e+.15)*16000));ask(f'W {x} {y}');h=w['phrases'][i];h['alone']=ask('F auto 0');h['hi']=ask('F hi 0')['segments'];h['en']=[]
            if len(rows)==0:h['translate']=ask('F hi 1')['segments']
        for x in range(a,b,240000):
            y=min(b,x+240000)
            if y-x>=8000:ask(f'W {x} {y}');w['clips'].append({'from':x/16000,'full':ask('F auto 0')})
        rows.append(w)
    json.dump({'meta':meta,'windows':rows},open(f'{out}/{name}.json','w'),ensure_ascii=False);print(name,round(meta['seconds']),flush=True)

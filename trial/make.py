import json,os,sys,time,subprocess,wave,csv,random,re,tarfile,io,glob
import numpy as np
sys.path.insert(0,os.path.dirname(__file__));from sets import SETS,PAUSE
out,cache=sys.argv[1],sys.argv[2];os.makedirs(out,exist_ok=True);R=16000
def pcm(path):
    b=subprocess.run(['ffmpeg','-v','error','-i',path,'-ar','16000','-ac','1','-f','s16le','-'],stdout=subprocess.PIPE,check=True).stdout;return np.frombuffer(b,'<i2').astype('f4')/32768
def trim(x):
    x=x/max(1e-6,np.abs(x).max())*.6;w=320;e=[np.abs(x[i:i+w]).max() for i in range(0,len(x)-w,w)];k=[i for i,v in enumerate(e) if v>.01];return x[max(0,k[0]-2)*w:(k[-1]+3)*w]
def save(name,turns,pauses,kind):
    x=[np.zeros(int(.3*R),'f4')];at=.3;rows=[]
    for i,t in enumerate(turns):
        a=trim(t['pcm']);a=a/max(.05,np.abs(a).max())*.6;rows.append({k:v for k,v in t.items() if k!='pcm'}|{'start':at,'end':at+len(a)/R});x.append(a);at+=len(a)/R;p=pauses[i] if i<len(pauses) else .4;x.append(np.zeros(int(p*R),'f4'));at+=p
    y=np.concatenate(x);y=y+np.random.default_rng(1).normal(0,.0008,len(y)).astype('f4');(np.clip(y,-1,1)*32767).astype('<i2').tofile(f'{out}/{name}.raw');json.dump({'name':name,'kind':kind,'turns':rows,'seconds':at},open(f'{out}/{name}.json','w'),ensure_ascii=False)
VOICES={'en':['en_US-ryan-medium','en_US-lessac-medium'],'hi':['hi_IN-pratham-medium','hi_IN-priyamvada-medium']}
def say(lang,text,n):
    v=VOICES[lang][n%2];f=f'/tmp/say.wav';subprocess.run(['piper','-m',v,'--data-dir',cache+'/voices','-f',f],input=text.encode(),check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);return pcm(f)
def synthetic():
    for name,turns in SETS.items():
        for two in (0,1):
            save(f'say-{name}-{two}',[{'lang':l,'text':t,'facts':f,'pcm':say(l,t,two)} for l,t,f in turns],PAUSE.get(name,[.6]*9),'say')
def fleurs(n=10):
    data={}
    for code in ('en_us','hi_in'):
        rows={}
        for r in csv.reader(open(f'{cache}/fleurs/{code}.tsv',encoding='utf-8'),delimiter='\t',quoting=csv.QUOTE_NONE):rows.setdefault(r[0],(r[1],r[2]))
        data[code]=rows
    both=sorted(set(data['en_us'])&set(data['hi_in']),key=int);random.Random(7).shuffle(both);print('fleurs pairs',len(both))
    opened={c:tarfile.open(f'{cache}/fleurs/{c}.tar.gz') for c in data};names={c:{os.path.basename(m.name):m for m in t.getmembers()} for c,t in opened.items()}
    def turn(code,i):
        f,text=data[code][i];p='/tmp/f.wav';open(p,'wb').write(opened[code].extractfile(names[code][f]).read());return {'lang':code[:2],'text':text,'english':data['en_us'][i][1],'pcm':pcm(p)}
    k=0
    for j in range(n):
        order=['en_us','hi_in']*2 if j%2 else ['hi_in','en_us']*2;save(f'fleurs-mix-{j}',[turn(c,both[k+i]) for i,c in enumerate(order)],[.5]*4,'fleurs');k+=4
    for code in ('en_us','hi_in'):
        for j in range(4):save(f'fleurs-{code[:2]}-{j}',[turn(code,both[k+i]) for i in range(4)],[.5]*4,'fleurs');k+=4
def a1():
    # The recordings of the tester's report: two Hindi and two English sentences of FLEURS alone, and joined in both orders.
    data={};opened={};names={}
    for code in ('en_us','hi_in'):
        data[code]=[r for r in csv.reader(open(f'{cache}/fleurs/{code}.tsv',encoding='utf-8'),delimiter='\t',quoting=csv.QUOTE_NONE)];opened[code]=tarfile.open(f'{cache}/fleurs/{code}.tar.gz');names[code]={os.path.basename(m.name):m for m in opened[code].getmembers()}
    en={r[0]:r[2] for r in data['en_us']};found={}
    for key,code,words in (('antique','hi_in','antique'),('smoke','hi_in','white smoke'),('cabbage','en_us','cabbage'),('hospital','en_us','hospital')):
        rows=[r for r in data[code] if words in en.get(r[0],'').lower()];print(key,[(r[0],en[r[0]][:90]) for r in rows]);found[key]=[]
        for r in rows[:3]:
            open('/tmp/f.wav','wb').write(opened[code].extractfile(names[code][r[1]]).read());found[key].append({'lang':code[:2],'text':r[2],'english':en[r[0]],'pcm':pcm('/tmp/f.wav')})
    for key,l in found.items():
        for i,t in enumerate(l):save(f'a1-{key}-{i}',[t],[.4],'a1')
    for h in ('antique','smoke'):
        for e in ('cabbage','hospital'):
            for name,pair in ((f'a1-en-hi-{e}-{h}',(e,h)),(f'a1-hi-en-{h}-{e}',(h,e))):
                if found[h] and found[e]:save(name,[found[pair[0]][0],found[pair[1]][0]],[.5,.4],'a1')
def mucs(n=12):
    root=next(iter(glob.glob(f'{cache}/mucs/**/segments',recursive=True)),None)
    if not root:print('no mucs');return
    d=os.path.dirname(root);text={l.split(' ',1)[0]:l.split(' ',1)[1].strip() for l in open(d+'/text',encoding='utf-8') if ' ' in l};by={}
    for l in open(root):
        u,rec,a,b=l.split();by.setdefault(rec,[]).append((float(a),float(b),u))
    wavs={os.path.splitext(os.path.basename(f))[0]:f for f in glob.glob(f'{cache}/mucs/**/*.wav',recursive=True)};k=0
    for rec in sorted(by):
        s=sorted(by[rec]);run=[]
        for a,b,u in s[3:]:
            if u in text and (not run or b-run[0][0]<44):run.append((a,b,u))
            else:break
        t=' '.join(text[u] for *_,u in run)
        if len(run)<3 or len(re.findall('[a-zA-Z]{3,}',t))<5 or rec not in wavs:continue
        x=pcm(wavs[rec]);a,b=run[0][0],run[-1][1];y=x[int(a*R):int(b*R)];(np.clip(y/max(.05,np.abs(y).max())*.6,-1,1)*32767).astype('<i2').tofile(f'{out}/mucs-{k}.raw')
        json.dump({'name':f'mucs-{k}','kind':'mucs','turns':[{'lang':'mix','text':text[u],'start':p-a,'end':q-a} for p,q,u in run],'seconds':b-a},open(f'{out}/mucs-{k}.json','w'),ensure_ascii=False);k+=1
        if k>=n:break
def india(n=8):
    # English spoken by people from India, from Common Voice (CC0).
    import urllib.request,pyarrow.parquet as pq,pyarrow.compute as pc
    files=json.load(urllib.request.urlopen('https://huggingface.co/api/datasets/WillHeld/accented_common_voice/parquet/default/train',timeout=120));print(len(files),files[0]);rows=[]
    for u in files[:12]:
        urllib.request.urlretrieve(u,'/tmp/i.parquet');f=pq.ParquetFile('/tmp/i.parquet')
        if not rows:print(f.schema_arrow.names)
        for i in range(f.num_row_groups):
            g=f.read_row_group(i);rows+=[r for r in g.filter(pc.match_substring(g['accents'].cast('string'),'India and South Asia')).to_pylist()]
        print(u[-16:],len(rows),flush=True)
        if len(rows)>=80:break
    random.Random(3).shuffle(rows);k=0
    for j in range(n):
        turns=[]
        while len(turns)<6 and k<len(rows):
            r=rows[k];k+=1;au=r['audio']
            if k==1:print({q:(len(v) if hasattr(v,'__len__') else v) for q,v in au.items()})
            try:
                if au.get('bytes'):open('/tmp/i.mp3','wb').write(au['bytes'])
                else:np.array(au['array'],'f4').tofile('/tmp/i.f32');subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(au['sampling_rate']),'-ac','1','-i','/tmp/i.f32','/tmp/i.wav'],check=True);os.replace('/tmp/i.wav','/tmp/i.mp3')
                x=trim(pcm('/tmp/i.mp3'))
            except Exception as e:print('skip',e);continue
            turns.append({'lang':'en','text':r['sentence'],'pcm':x})
        if turns:save(f'india-{j}',turns,[.5]*6,'india')
def ami():
    # Real meetings, one microphone on the table: the AMI corpus (CC BY 4.0). The pieces go back to the times they have there.
    import urllib.request,pyarrow.parquet as pq
    files=json.load(urllib.request.urlopen('https://huggingface.co/api/datasets/edinburghcstr/ami/parquet/sdm/test',timeout=120));print(len(files),files[0]);want={'ES2004a':(300,560),'IS1009a':(200,460),'TS3003a':(300,560)};rows={m:[] for m in want}
    for u in files:
        urllib.request.urlretrieve(u,'/tmp/a.parquet');f=pq.ParquetFile('/tmp/a.parquet')
        for i in range(f.num_row_groups):
            ids=set(f.read_row_group(i,columns=['meeting_id']).column(0).to_pylist())
            if ids&set(want):
                for r in f.read_row_group(i,columns=['meeting_id','begin_time','end_time','text','audio']).to_pylist():
                    m=r['meeting_id']
                    if m in want and want[m][0]<=r['begin_time'] and r['end_time']<want[m][1]:rows[m].append(r)
        print(u[-20:],{m:len(r) for m,r in rows.items()},flush=True)
        if all(rows.values()):break
    for k,(m,(a,b)) in enumerate(want.items()):
        x=np.zeros(int((b-a)*R),'f4');turns=[]
        for r in sorted(rows[m],key=lambda r:r['begin_time']):
            open('/tmp/a.wav','wb').write(r['audio']['bytes']);y=pcm('/tmp/a.wav');i=int((r['begin_time']-a)*R);y=y[:len(x)-i];x[i:i+len(y)]=y;turns.append({'lang':'en','text':r['text'],'start':r['begin_time']-a,'end':r['end_time']-a})
        x=x/max(1e-6,np.percentile(np.abs(x),99.9))*.6;(np.clip(x,-1,1)*32767).astype('<i2').tofile(f'{out}/ami-{k}.raw');json.dump({'name':f'ami-{k}','kind':'ami','turns':turns,'seconds':b-a},open(f'{out}/ami-{k}.json','w'));print('ami',m,len(turns))
for f in [globals()[n] for n in os.environ['ONLY'].split()]:
    print(f.__name__,time.strftime('%T'),flush=True)
    try:f()
    except Exception as e:
        import traceback;traceback.print_exc()

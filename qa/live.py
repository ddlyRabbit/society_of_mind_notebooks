# Is the live web app the one in this repository?
import os,urllib.request,hashlib,urllib.error
base='https://notebooks.societyofmind.co/';bad=[];n=0
for r,_,fs in os.walk('site'):
    for f in fs:
        p=os.path.join(r,f);rel=os.path.relpath(p,'site')
        if not rel.startswith('app/') and not rel.endswith('.html'):continue
        url=base+(rel[:-10] if rel.endswith('index.html') else rel)
        try:
            q=urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=30);b=q.read();n+=1
            if b!=open(p,'rb').read():bad.append((rel,'differs',len(b),os.path.getsize(p)))
            if rel=='app/index.html':print(dict(q.headers))
        except urllib.error.HTTPError as e:bad.append((rel,e.code))
        except Exception as e:bad.append((rel,str(e)[:80]))
print('compared',n,'not the same:',len(bad));[print(*x) for x in bad[:80]]

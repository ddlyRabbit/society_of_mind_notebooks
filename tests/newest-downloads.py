"""The fixed download addresses, against a stand-in for GitHub. No network, nothing published."""
import hashlib,importlib.util,json,tempfile
from pathlib import Path
spec=importlib.util.spec_from_file_location('newest',Path(__file__).resolve().parent.parent/'scripts/newest-downloads.py');N=importlib.util.module_from_spec(spec);spec.loader.exec_module(N)
h=lambda b:hashlib.sha256(b).hexdigest()
class Stand:
    def __init__(self):self.rel={};self.n=0;self.top='notebooks-ubuntu-1.0.2';self.log=[]
    def add(self,tag,files,**flags):self.rel[tag]={'tag_name':tag,'draft':False,'prerelease':False,**flags,'files':dict(files)}
    def android(self,v,b=None,**k):b=b or v.encode();self.add('notebooks-android-'+v,{f'Notebooks-{v}.apk':b,'notebooks-update.json':json.dumps({'apkUrl':f'https://x/Notebooks-{v}.apk','sha256':h(b)}).encode()},**k)
    def ubuntu(self,v,**k):b=b'deb'+v.encode();f=f'Notebooks-{v}-ubuntu-amd64.deb';self.add('notebooks-ubuntu-'+v,{f:b,'SHA256SUMS':f'{h(b)}  {f}\n'.encode()},**k)
    def mac(self,v,**k):b=b'dmg'+v.encode();f=f'Notebooks-{v}-mac-apple-silicon.dmg';self.add('notebooks-mac-'+v,{f:b,'SHA256SUMS':f'{h(b)}  {f}\n'.encode()},**k)
    def windows(self,v,**k):b=b'exe'+v.encode();f=f'Notebooks-{v}-windows.exe';self.add('notebooks-windows-'+v,{f:b,'SHA256SUMS':f'{h(b)} *{f}\n'.encode()},**k)
    def tablet(self,v,**k):f={n:(n+v).encode() for n in N.KITS};self.add('remarkable-v'+v,{**f,'SHA256SUMS':''.join(f'{h(b)}  {n}\n' for n,b in f.items()).encode()},**k)
    def releases(self):return [{**r,'assets':[{'name':n} for n in r['files']]} for r in self.rel.values()]
    def fetch(self,tag,name,folder):p=Path(folder)/name;p.write_bytes(self.rel[tag]['files'][name]);return p
    def channel(self):
        if N.CHANNEL not in self.rel:self.add(N.CHANNEL,{},prerelease=True)
        f=self.rel[N.CHANNEL]['files'];return {'assets':[{'id':n,'name':n,'size':len(b),'digest':'sha256:'+h(b)} for n,b in f.items()]}
    def upload(self,path):self.log.append('up '+path.name);self.rel[N.CHANNEL]['files'][path.name]=path.read_bytes()
    def delete(self,i):self.log.append('del '+i);del self.rel[N.CHANNEL]['files'][i]
    def rename(self,i,name):f=self.rel[N.CHANNEL]['files'];assert name not in f;f[name]=f.pop(i)
    def public(self,name):return self.rel[N.CHANNEL]['files'][name]
    def latest(self):return self.top
    def make_latest(self,tag):self.log.append('latest '+tag);self.top=tag
    def now(self):return {a:v['version'] for a,v in json.loads(self.public('versions.json')).items()}
g=Stand();g.android('1.0.0');g.ubuntu('1.0.1');g.ubuntu('1.0.2');g.tablet('1.0.20');g.tablet('1.0.16');g.add('remarkable-channel',{},prerelease=True);N.main(g)
assert g.now()=={'android':'1.0.0','ubuntu':'1.0.2','remarkable':'1.0.20'}
assert g.public('Notebooks-ubuntu-amd64.deb')==b'deb1.0.2' and g.public('Notebooks.apk')==b'1.0.0' and set(g.rel[N.CHANNEL]['files'])=={'Notebooks.apk','Notebooks-ubuntu-amd64.deb','versions.json',*N.KITS}
# "Latest" is the release with the newest Android app: another one may not keep that place.
assert g.top=='notebooks-android-1.0.0'
# Nothing new: nothing is touched. A new version replaces only its own file, and 1.0.10 is newer than 1.0.9.
g.log.clear();N.main(g);assert g.log==[],g.log
g.android('1.0.9');g.android('1.0.10');g.android('1.1.0',draft=True);g.android('2.0.0',prerelease=True);N.main(g)
assert g.now()['android']=='1.0.10' and g.log==['up Notebooks.apk.new','del Notebooks.apk','up versions.json.new','del versions.json','latest notebooks-android-1.0.10'],g.log
def refused(g,words):
    before=dict(g.rel[N.CHANNEL]['files'])
    try:N.main(g)
    except ValueError as e:assert words in str(e),e
    else:raise AssertionError('accepted: '+words)
    assert g.rel[N.CHANNEL]['files']==before
g.android('1.0.11');g.rel['notebooks-android-1.0.11']['files']['Notebooks-1.0.11.apk']=b'changed';refused(g,'not the file');del g.rel['notebooks-android-1.0.11']
del g.rel['notebooks-android-1.0.10'];refused(g,'older')
# The Mac joins later, at an address of its own.
g.android('1.0.10');g.mac('1.0.7');N.main(g);assert g.now()['mac']=='1.0.7' and g.public('Notebooks-mac-apple-silicon.dmg')==b'dmg1.0.7' and g.top=='notebooks-android-1.0.10'
# So does Windows. Its address is not the one of the reMarkable's installer for Windows.
g.windows('1.0.11');N.main(g);assert g.now()['windows']=='1.0.11' and g.public('Notebooks-windows.exe')==b'exe1.0.11' and g.public('Notebooks-Windows-x64.zip').startswith(b'Notebooks-Windows') and g.top=='notebooks-android-1.0.10'
# An upload that was cut off last time is cleared away.
g.android('1.0.12');g.rel[N.CHANNEL]['files']['Notebooks.apk.new']=b'half';N.main(g);assert g.public('Notebooks.apk')==b'1.0.12' and 'Notebooks.apk.new' not in g.rel[N.CHANNEL]['files']
# One release for all apps. It has the tag Android looks for, and every other file says its own version.
def one(g,tag,android=None,ubuntu=None,mac=None):
    f={}
    if android:f[f'Notebooks-{android}.apk']=b'apk'+android.encode()
    if ubuntu:f[f'Notebooks-{ubuntu}-ubuntu-amd64.deb']=b'deb'+ubuntu.encode()
    if mac:f[f'Notebooks-{mac}-mac-apple-silicon.dmg']=b'dmg'+mac.encode()
    f['SHA256SUMS']=''.join(f'{h(b)}  {n}\n' for n,b in f.items()).encode()
    if tag.startswith('notebooks-android-'):f['notebooks-update.json']=json.dumps({'apkUrl':f'https://x/Notebooks-{android}.apk','sha256':h(f[f'Notebooks-{android}.apk'])}).encode()
    g.add(tag,f)
tags=lambda:{a:v['tag'] for a,v in json.loads(g.public('versions.json')).items()}
one(g,'notebooks-android-1.0.13','1.0.13','1.0.18','1.0.18');N.main(g)
assert g.now()=={'android':'1.0.13','ubuntu':'1.0.18','mac':'1.0.18','windows':'1.0.11','remarkable':'1.0.20'} and g.public('Notebooks-ubuntu-amd64.deb')==b'deb1.0.18' and g.top=='notebooks-android-1.0.13'
assert tags()=={'android':'notebooks-android-1.0.13','ubuntu':'notebooks-android-1.0.13','mac':'notebooks-android-1.0.13','windows':'notebooks-windows-1.0.11','remarkable':'remarkable-v1.0.20'}
# One without a new Android app: "latest" and Android stay where they are.
one(g,'notebooks-1.0.19','1.0.13','1.0.19','1.0.18');N.main(g);assert g.now()['ubuntu']=='1.0.19' and g.now()['android']=='1.0.13' and g.top=='notebooks-android-1.0.13' and tags()['ubuntu']=='notebooks-1.0.19' and tags()['android']=='notebooks-android-1.0.13'
print('PASS fixed download addresses: newest public version, checksums, no step back, only what changed')

"""One release for all apps, against a stand-in for GitHub. No network, nothing published."""
import hashlib,importlib.util,json,tempfile
from pathlib import Path
spec=importlib.util.spec_from_file_location('one',Path(__file__).resolve().parent.parent/'scripts/one-release.py');N=importlib.util.module_from_spec(spec);spec.loader.exec_module(N)
h=lambda b:hashlib.sha256(b).hexdigest();U=f'https://github.com/{N.REPO}/releases/download/'
class Stand:
    def __init__(self):self.rel=[];self.n=0;self.log=[];self.top=None;self.broken=None
    def add(self,tag,files,draft=False,prerelease=False,body='What is new.'):
        self.n+=1;r={'id':self.n,'tag_name':tag,'name':tag,'body':body,'draft':draft,'prerelease':prerelease,'published_at':f'2027-01-02T00:{self.n:02}:00Z','assets':[]};self.rel.append(r)
        for n,b in files.items():self.put(r,n,b)
        return r
    def put(self,r,n,b):self.n+=1;assert n not in [a['name'] for a in r['assets']],n;r['assets'].append({'id':self.n,'name':n,'state':'uploaded','digest':'sha256:'+h(b),'bytes':b})
    def at(self,tag):return next(r for r in self.rel if r['tag_name']==tag)
    def pages(self):return [json.dumps([{**r,'assets':[{k:v for k,v in a.items() if k!='bytes'} for a in r['assets']]} for r in self.rel])]
    def read(self,tag,name,folder):p=Path(folder)/name;p.write_bytes(next(a['bytes'] for a in self.at(tag)['assets'] if a['name']==name));return p
    def create(self,tag,commit,title,body):self.log.append('draft '+tag);r=self.add(tag,{},draft=True,body=body);r['name']=title;return r['id']
    def get(self,id):return next(r for r in self.rel if r['id']==id)
    def upload(self,tag,path):self.log.append('up '+path.name);self.put(self.at(tag),path.name,b'half' if path.name==self.broken else path.read_bytes())
    def drop(self,asset):
        for r in self.rel:r['assets']=[a for a in r['assets'] if a['id']!=asset]
    def edit(self,id,make_latest=None,**f):
        self.get(id).update(f)
        if make_latest=='true':self.top=self.get(id)['tag_name']
    def remove(self,id):self.log.append('remove');self.rel=[r for r in self.rel if r['id']!=id]
    def files(self,tag):return {a['name']:a['bytes'] for a in self.at(tag)['assets']}
def summed(f):return {**f,'SHA256SUMS':''.join(f'{h(b)}  {n}\n' for n,b in f.items()).encode()}
def manifest(v):return json.dumps({'versionName':v,'sha256':h(b'apk'+v.encode()),'apkUrl':f'{U}notebooks-android-{v}/Notebooks-{v}.apk'}).encode()
def android(v,code):return {f'Notebooks-{v}.apk':b'apk'+v.encode(),f'Notebooks-{v}-play-{code}.aab':b'aab'+v.encode()}
deb=lambda v:{f'Notebooks-{v}-ubuntu-amd64.deb':b'deb'+v.encode()}
dmg=lambda v:{f'Notebooks-{v}-mac-apple-silicon.dmg':b'dmg'+v.encode()}
win=lambda v:{f'Notebooks-{v}-windows.exe':b'exe'+v.encode(),f'Notebooks-{v}-store.msixbundle':b'msix'+v.encode()}
def tablet(g,v):g.add('remarkable-v'+v,summed({f'Notebooks-{k}.zip':(k+v).encode() for k in ('Mac-Apple-Silicon','Mac-Intel','Windows-x64','Ubuntu-x64')}|{'rm1':b'1','stable.json':b'{}'}))
def made(t,**parts):
    for name,f in parts.items():
        d=Path(t)/name;d.mkdir()
        for n,b in f.items():(d/n).write_bytes(b)
    return t
def refused(f,words):
    try:f()
    except ValueError as e:assert words in str(e),e
    else:raise AssertionError('accepted: '+words)
g=Stand();tablet(g,'1.0.71');tablet(g,'1.0.73');g.add('remarkable-channel',{'stable.json':b'{}'},prerelease=True);g.add('notebooks-downloads',{'Notebooks.apk':b'x'},prerelease=True)
g.add('notebooks-windows-1.0.11',summed({'Notebooks-1.0.11-windows.exe':b'old'}));g.add('notebooks-ubuntu-1.0.16',summed(deb('1.0.16')));g.add('notebooks-ubuntu-1.0.17',summed(deb('1.0.17')));g.add('notebooks-mac-1.0.17',summed(dmg('1.0.17')))
g.add('notebooks-android-1.0.12',{'Notebooks-1.0.12.apk':b'apk1.0.12','notebooks-update.json':manifest('1.0.12')});A='notebooks-android-1.0.13';g.add(A,{**android('1.0.13',15),'notebooks-update.json':manifest('1.0.13')})
KITS={f'Notebooks-1.0.73-remarkable-setup-{k}.zip' for k in ('mac-apple-silicon','mac-intel','windows-x64','ubuntu-x64')}
# The newest release gets what it lacks. What installed Android apps read there is not touched.
before=g.files(A);rest=[(r['tag_name'],[a['id'] for a in r['assets']]) for r in g.rel if r['tag_name']!=A]
with tempfile.TemporaryDirectory() as t:N.release(g,made(t,win=summed(win('1.0.17'))),'','c')
now=g.files(A);assert set(now)==set(before)|KITS|{'Notebooks-1.0.17-ubuntu-amd64.deb','Notebooks-1.0.17-mac-apple-silicon.dmg','Notebooks-1.0.17-windows-store.msixbundle','SHA256SUMS'},set(now)
assert all(now[n]==b for n,b in before.items()) and g.at(A)['name']=='Notebooks 1.0.17 (Android 1.0.13)' and g.at(A)['body'].startswith('What is new.\n\n<!-- files -->')
assert N.sums(now['SHA256SUMS'].decode())=={n:h(b) for n,b in now.items() if n!='SHA256SUMS'} and rest==[(r['tag_name'],[a['id'] for a in r['assets']]) for r in g.rel if r['tag_name']!=A]
# Again: nothing changes. A later tablet version takes the place of the earlier one.
g.log.clear();N.release(g,None,'','c');assert g.log==[] and g.files(A)==now,g.log
tablet(g,'1.0.74');N.release(g,None,'','c');assert not KITS&set(g.files(A)) and sum('1.0.74-remarkable' in n for n in g.files(A))==4 and g.at(A)['body'].count('<!-- files -->')==1
# The next one: every app that was built, and the newest file of the others.
def new(g,t,publish=True,**k):return N.release(g,made(t,**k),'Notes','c',publish)
droid=lambda v,c:{**summed(android(v,c)),'notebooks-update.json':manifest(v)}
with tempfile.TemporaryDirectory() as t:
    had=len(g.rel);g.log.clear();new(g,t,False,a=droid('1.0.14',16),u=summed(deb('1.0.18')),m=summed(dmg('1.0.18')),w=summed(win('1.0.18')));assert g.log[-1]=='remove' and len(g.rel)==had and g.top is None
    N.release(g,t,'Notes','c');B='notebooks-android-1.0.14';f=g.files(B);assert g.top==B and not g.at(B)['draft'] and g.at(B)['name']=='Notebooks 1.0.18 (Android 1.0.14)' and len(f)==11 and f['Notebooks-1.0.18-windows-store.msixbundle']==b'msix1.0.18' and f['notebooks-update.json']==manifest('1.0.14')
    refused(lambda:N.release(g,t,'','c'),'already out')
# Without a new Android app: another tag, "latest" stays, and no update file that would speak of another release.
with tempfile.TemporaryDirectory() as t:
    new(g,t,u=summed(deb('1.0.19')));f=g.files('notebooks-1.0.19');assert g.top==B and 'notebooks-update.json' not in f and f['Notebooks-1.0.14.apk']==b'apk1.0.14' and 'Notebooks-1.0.18-mac-apple-silicon.dmg' in f and 'Notebooks-1.0.18-windows-store.msixbundle' in f and len(f)==10,f.keys()
# A file that was changed or is missing, or arrives cut off, never gets out.
for bad,say in (({**summed(deb('1.0.20')),'Notebooks-1.0.20-ubuntu-amd64.deb':b'x'},'not the file'),({'Notebooks-1.0.20-ubuntu-amd64.deb':b'x'},'not the file'),({**droid('1.0.15',17),'notebooks-update.json':manifest('1.0.14')},'does not describe'),({k:v for k,v in droid('1.0.15',17).items() if not k.endswith('aab')},'missing')):
    with tempfile.TemporaryDirectory() as t:had=len(g.rel);refused(lambda:new(g,t,a=bad),say);assert len(g.rel)==had
with tempfile.TemporaryDirectory() as t:
    g.broken='Notebooks-1.0.20-ubuntu-amd64.deb';refused(lambda:new(g,t,a=summed(deb('1.0.20'))),'arrive whole');assert g.rel[-1]['draft'];g.broken=None;N.release(g,t,'','c');assert [r['draft'] for r in g.rel if r['tag_name']=='notebooks-1.0.20']==[False]
# Before building.
N.plan(g,'1.0.15','17',['ubuntu','mac','windows'],'1.0.21');N.plan(g,'','',[],'1.0.20');N.plan(g,'','',['windows'],'1.0.21')
for a in (('1.0.15','',[],'1.0.21'),('1.0.14','16',[],'1.0.21'),('','',['ubuntu'],'1.0.20'),('1.0.15','17',['mac','ubuntu'],'1.0.20'),('1.0.x','17',[],'1.0.21')):refused(lambda:N.plan(g,*a),'')
refused(lambda:N.fits(['x'*N.PAGE*2]),'too long');refused(lambda:N.fits(['']*6),'too long')
print('PASS one release: every app on it, what is out stays as it is, and nothing half done gets out')

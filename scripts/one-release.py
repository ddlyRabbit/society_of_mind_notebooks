#!/usr/bin/env python3
"""One release on GitHub for all apps.

    one-release.py plan      refuses a release that can't be made, before anything is built
    one-release.py release   puts what was built (--new) and the newest file of every other app on one release

With a new Android version the release has the tag notebooks-android-<version>. Installed Android apps
look for the highest tag of that form, read the APK and notebooks-update.json there and leave every other
file alone. Without one the tag is notebooks-<version>, and "latest" stays with Android's.
With nothing new built, or only the file for the Microsoft Store, "release" completes the newest release.
The workflow "Release" runs both. Files go on a draft first, and it is public only when all arrived whole."""
import argparse,hashlib,json,os,re,subprocess,tempfile
from pathlib import Path

REPO=os.environ.get('GITHUB_REPOSITORY','ddlyRabbit/society_of_mind_notebooks')
V=r'(\d+\.\d+\.\d+)'
ONE=r'notebooks-(?:android-)?'+V
# app: (name, tag of its own earlier releases, {file as built or released: name on the one release})
APPS={
 'ubuntu':('Ubuntu','notebooks-ubuntu-',{'Notebooks-{v}-ubuntu-amd64.deb':None}),
 'mac':('Mac','notebooks-mac-',{'Notebooks-{v}-mac-apple-silicon.dmg':None}),
 'android':('Android','notebooks-android-',{'Notebooks-{v}.apk':None,'Notebooks-{v}-play-{code}.aab':None}),
 'windows':('Windows','notebooks-windows-',{'Notebooks-{v}-store.msixbundle':'Notebooks-{v}-windows-store.msixbundle'}),
 'remarkable':('reMarkable','remarkable-v',{f'Notebooks-{k}.zip':'Notebooks-{v}-remarkable-setup-'+k.lower()+'.zip' for k in ('Mac-Apple-Silicon','Mac-Intel','Windows-x64','Ubuntu-x64')}),
}
DESKTOP=('ubuntu','mac','windows')
MANIFEST,SUMS,MARK='notebooks-update.json','SHA256SUMS','<!-- files -->'
# Installed Android apps read at most 5 pages of 100 releases, of 2 MB each.
PAGE,PAGES=int(1.8*1024*1024),5
number=lambda v:tuple(int(x) for x in v.split('.'))
def sha(path):
    with open(path,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def shape(name):return re.compile(re.escape(name).replace(r'\{v\}',V).replace(r'\{code\}',r'\d+'))
def target(name,as_,v):return as_.replace('{v}',v) if as_ else name
def sums(text):return {n.strip().lstrip('*'):h for h,n in (l.split(None,1) for l in text.splitlines() if l.strip())}

class GitHub:
    def run(self,*args):return subprocess.run(['gh',*args],check=True,capture_output=True,text=True).stdout
    def api(self,path,*args):
        out=self.run('api',path,*args);return json.loads(out) if out.strip() else None
    def pages(self):
        out=[]
        while True:
            out.append(self.run('api',f'repos/{REPO}/releases?per_page=100&page={len(out)+1}'))
            if len(json.loads(out[-1]))<100:return out
    def read(self,tag,name,folder):
        self.run('release','download',tag,'--repo',REPO,'--pattern',name,'--dir',str(folder));return Path(folder)/name
    def create(self,tag,commit,title,body):return self.api(f'repos/{REPO}/releases','-f','tag_name='+tag,'-f','target_commitish='+commit,'-f','name='+title,'-f','body='+body,'-F','draft=true','-f','make_latest=false')['id']
    def get(self,id):return self.api(f'repos/{REPO}/releases/{id}')
    def upload(self,tag,path):self.run('release','upload',tag,str(path),'--repo',REPO)
    def drop(self,asset):self.run('api','-X','DELETE',f'repos/{REPO}/releases/assets/{asset}')
    def edit(self,id,**fields):self.api(f'repos/{REPO}/releases/{id}','-X','PATCH',*[x for k,v in fields.items() for x in (('-F',f'{k}={str(v).lower()}') if isinstance(v,bool) else ('-f',f'{k}={v}'))])
    def remove(self,id):self.run('api','-X','DELETE',f'repos/{REPO}/releases/{id}')

def public(releases):return [r for r in releases if not r['draft'] and not r['prerelease']]

def newest(releases,app):
    """(version, release, {file there: name on the one release}) of the newest public files of an app."""
    _,prefix,names=APPS[app];found=[]
    for r in public(releases):
        have=[a['name'] for a in r['assets']];own=re.fullmatch(re.escape(prefix)+V,r['tag_name'])
        if app=='remarkable':
            if own and all(n in have for n in names):found.append((number(own[1]),1,own[1],r,{n:target(n,a,own[1]) for n,a in names.items()}))
            continue
        if not own and not re.fullmatch(ONE,r['tag_name']):continue
        here={}
        for name,as_ in names.items():
            for n in have:
                m=shape(as_ or name).fullmatch(n)
                if m:here.setdefault(m[1],{})[n]=n
        if here:v=max(here,key=number);found.append((number(v),len(here[v]),v,r,here[v]))
    return max(found,key=lambda f:f[:2])[2:] if found else None

def built(folder):
    """{app: (version, {name on the release: path})} of the files just built. Each has to be what its build wrote down."""
    out,files,known={},sorted(p for p in Path(folder).rglob('*') if p.is_file()) if folder else [],{}
    for p in files:
        if p.name==SUMS:known.update(sums(p.read_text()))
    for app,(_,_,names) in APPS.items():
        if app=='remarkable':continue
        got={}
        for name,as_ in names.items():
            for p in files:
                m=shape(name).fullmatch(p.name)
                if not m:continue
                if sha(p)!=known.get(p.name):raise ValueError(p.name+' is not the file its build describes')
                got.setdefault(m[1],{})[target(p.name,as_,m[1])]=p
        if len(got)>1:raise ValueError(app+': more than one version was built')
        for v,g in got.items():
            if len(g)!=len(names):raise ValueError(f'{app} {v}: a file is missing')
            if app=='android':
                p=next((p for p in files if p.name==MANIFEST),None);d=json.loads(p.read_text()) if p else {}
                if d.get('versionName')!=v or d.get('sha256')!=sha(g[f'Notebooks-{v}.apk']) or d.get('apkUrl')!=f'https://github.com/{REPO}/releases/download/notebooks-android-{v}/Notebooks-{v}.apk':raise ValueError('The Android update file does not describe this APK')
                g[MANIFEST]=p
            out[app]=(v,g)
    return out

def title(versions):
    top=max((versions[a] for a in DESKTOP if a in versions),key=number,default=versions.get('android'));android=versions.get('android')
    return f'Notebooks {top}'+(f' (Android {android})' if android and android!=top else '')

def words(versions,names):
    """What each file is for. Short: installed Android apps read this text too, with the list of releases."""
    def file(pattern):return ', '.join(f'`{n}`' for n in sorted(names) if re.search(pattern,n))
    rows=[('ubuntu',r'\.deb$','Open it to install. Updates come by themselves if you added our source.'),('mac',r'\.dmg$','For Macs with Apple silicon.'),('android',r'\.apk$','Installed apps find it by themselves.'),
      ('remarkable',r'remarkable-setup','For reMarkable 1 and 2. Take the one for your computer, and connect the tablet to it.')]
    out=['**To install**, easiest from https://notebooks.societyofmind.co/download','','| App | File | |','|---|---|---|']
    out+=[f'| {APPS[a][0]} {versions[a]} | {file(p)} | {t} |' for a,p,t in rows if a in versions and file(p)]
    out+=['| Windows | [Microsoft Store](https://apps.microsoft.com/detail/9MX6KWND8Z6D) | Installs and updates from there. |']
    store=[f'| {APPS[a][0]} {versions[a]} | {file(p)} | {t} |' for a,p,t in [('windows',r'\.msixbundle$','For Partner Center. Microsoft signs it, so it does not install from here.'),('android',r'\.aab$','For Google Play Console. The same version as the APK.')] if a in versions and file(p)]
    if store:out+=['','**Only for sending to the stores**, not to install','','| App | File | |','|---|---|---|',*store]
    return '\n'.join(out+['',f'`{SUMS}` has the checksum of every file.'+(f' Installed Android apps read `{MANIFEST}`.' if MANIFEST in names else '')])

def fits(pages):
    if len(pages)>PAGES or any(len(p.encode())>PAGE for p in pages):raise ValueError('The list of releases is nearly too long for installed Android apps to read. Delete old releases first')

def plan(gh,android,code,apps,desktop):
    """Before anything is built: is every version new, and is the tag free?"""
    pages=gh.pages();fits(pages);releases=[r for p in pages for r in json.loads(p)]
    if bool(android)!=bool(code):raise ValueError('A new Android version needs its version name and its code')
    for app in [*apps,*(['android'] if android else [])]:
        v=android if app=='android' else desktop;old=newest(releases,app)
        if not re.fullmatch(V,v):raise ValueError('Not a version: '+v)
        if old and number(v)<=number(old[0]):raise ValueError(f'{APPS[app][0]} {v} is not newer than {old[0]}, which is already out')
    if android or {'ubuntu','mac'}&{*apps}:
        tag='notebooks-android-'+android if android else 'notebooks-'+desktop
        if any(r['tag_name']==tag and not r['draft'] for r in releases):raise ValueError(tag+' is already out')
        print('The release will be',tag)
    else:print('No new release: the newest one gets what it lacks, and a new file for the Microsoft Store')

def release(gh,new,notes,commit,publish=True):
    releases=[r for p in gh.pages() for r in json.loads(p)];got=built(new);made=got if {'android','ubuntu','mac'}&{*got} else {} # the Store file alone goes on the newest release
    with tempfile.TemporaryDirectory() as t:
        if made:
            tag='notebooks-android-'+got['android'][0] if 'android' in made else 'notebooks-'+next(got[a][0] for a in DESKTOP if a in made);here=None
            if any(r['tag_name']==tag and not r['draft'] for r in releases):raise ValueError(tag+' is already out')
        else:
            here=max((r for r in public(releases) if re.fullmatch(ONE,r['tag_name'])),key=lambda r:r['published_at']);tag=here['tag_name']
            if not publish:raise ValueError('Completing a release that is out changes it. Switch "publish" on')
        versions,files={},{}
        for app in APPS:
            old=newest(releases,app);v=got.get(app,(None,))[0]
            if v and old and not made and number(v)<number(old[0]):raise ValueError(f'{app} {v} is older than what is out')
            if v:versions[app]=v;files.update(got[app][1]);continue
            if not old:continue
            v,r,names=old;versions[app]=v;place=Path(t)/app;place.mkdir();there={a['name']:a for a in r['assets']}
            if here and r['tag_name']==tag:files.update({n:None for n in names});continue
            for n,as_ in names.items():
                path=gh.read(r['tag_name'],n,place)
                if there[n].get('digest')!='sha256:'+sha(path):raise ValueError(n+' did not arrive whole')
                files[as_]=path
        have={a['name']:a for a in here['assets']} if here else {}
        if MANIFEST in have:files[MANIFEST]=None
        digest={n:sha(p) if p else have[n]['digest'].removeprefix('sha256:') for n,p in files.items()}
        record=Path(t)/SUMS;record.write_text(''.join(f'{digest[n]}  {n}\n' for n in sorted(files)));files[SUMS]=record;digest[SUMS]=sha(record)
        before=(here['body'] or '').split(MARK)[0].strip() if here else notes.strip()
        body='\n\n'.join(x for x in (before,MARK+'\n'+words(versions,files)) if x);name=title(versions)
        if here:id=here['id']
        else:
            for r in releases:
                if r['draft'] and r['tag_name']==tag:gh.remove(r['id'])
            id=gh.create(tag,commit,name,body)
        try:
            for n,path in sorted(files.items()):
                if path is None or have.get(n,{}).get('digest')=='sha256:'+digest[n]:continue
                # Installed Android apps read these two. On a release that is out they are never replaced.
                if here and (n==MANIFEST or n.endswith('.apk')):raise ValueError(n+' is already out')
                copy=Path(t)/'up'/n;copy.parent.mkdir(exist_ok=True);os.link(path,copy) if os.stat(path).st_dev==os.stat(t).st_dev else copy.write_bytes(Path(path).read_bytes())
                if n in have:gh.drop(have[n]['id'])
                gh.upload(tag,copy);copy.unlink();print('added',n)
            # A later tablet or Store version takes the place of the earlier one.
            for n,a in have.items():
                if n not in files and re.search(r'-remarkable-setup-|-windows-store\.msixbundle$',n):gh.drop(a['id']);print('took away',n)
            there={a['name']:a for a in gh.get(id)['assets']}
            for n,h in digest.items():
                if there.get(n,{}).get('digest')!='sha256:'+h or there[n]['state']!='uploaded':raise ValueError(n+' did not arrive whole')
            if here:gh.edit(id,name=name,body=body)
            elif publish:gh.edit(id,draft=False,make_latest='true' if 'android' in made else 'false')
        finally:
            if not here and not publish:gh.remove(id)
    print(('out: ' if publish else 'rehearsed, nothing is public: ')+name,tag,json.dumps(versions));fits(gh.pages());return tag

def main():
    p=argparse.ArgumentParser(description=__doc__,formatter_class=argparse.RawDescriptionHelpFormatter);p.add_argument('what',choices=['plan','release'])
    p.add_argument('--android',default='');p.add_argument('--code',default='');p.add_argument('--apps',default='');p.add_argument('--new');p.add_argument('--notes',default='');p.add_argument('--commit',default='');p.add_argument('--rehearse',action='store_true')
    a=p.parse_args();desktop=json.loads((Path(__file__).resolve().parent.parent/'desktop/package.json').read_text())['version']
    if a.what=='release':release(GitHub(),a.new,a.notes,a.commit,not a.rehearse)
    else:
        try:plan(GitHub(),a.android,a.code,a.apps.split(),desktop)
        except ValueError as e:
            if not a.rehearse:raise
            print('::warning::A real release would stop here:',e)

if __name__=='__main__':main()

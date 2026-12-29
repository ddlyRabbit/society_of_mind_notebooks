#!/usr/bin/env python3
"""Fixed addresses that always give the newest public release of each app.

    newest-downloads.py            copies the newest files onto the release "notebooks-downloads"
    newest-downloads.py --check    only compares the fixed addresses with the newest releases

The website links to these once: .../releases/download/notebooks-downloads/<name>. Every app keeps
its own releases with their versions; this only copies from them, after comparing their checksums.
versions.json says which version each file is. The site's /api/versions reads it. Can run again at
any time. It never goes back to an older version."""
import hashlib,json,os,re,subprocess,sys,tempfile,time,urllib.request
from pathlib import Path

REPO=os.environ.get('GITHUB_REPOSITORY','ddlyRabbit/society_of_mind_notebooks')
CHANNEL='notebooks-downloads'
VERSION=r'(\d+\.\d+\.\d+)'
KITS=['Notebooks-Mac-Apple-Silicon.zip','Notebooks-Mac-Intel.zip','Notebooks-Windows-x64.zip','Notebooks-Ubuntu-x64.zip']
# app: (tag, where its checksums are, {name in the release: fixed name})
APPS={
 'android':('notebooks-android-','notebooks-update.json',{'Notebooks-{v}.apk':'Notebooks.apk'}),
 'ubuntu':('notebooks-ubuntu-','SHA256SUMS',{'Notebooks-{v}-ubuntu-amd64.deb':'Notebooks-ubuntu-amd64.deb'}),
 'mac':('notebooks-mac-','SHA256SUMS',{'Notebooks-{v}-mac-apple-silicon.dmg':'Notebooks-mac-apple-silicon.dmg'}),
 'windows':('notebooks-windows-','SHA256SUMS',{'Notebooks-{v}-windows.exe':'Notebooks-windows.exe'}),
 'remarkable':('remarkable-v','SHA256SUMS',{k:k for k in KITS}),
}
number=lambda v:tuple(int(x) for x in v.split('.'))
sha=lambda path:hashlib.sha256(Path(path).read_bytes()).hexdigest()

class GitHub:
    def run(self,*args):return subprocess.run(['gh',*args],check=True,capture_output=True,text=True).stdout
    def api(self,path,*args):
        out=self.run('api',path,*args);return json.loads(out) if out.strip() else None
    def releases(self):
        out,page=[],1
        while True:
            part=self.api(f'repos/{REPO}/releases?per_page=100&page={page}');out+=part
            if len(part)<100:return out
            page+=1
    def fetch(self,tag,name,folder):
        path=Path(folder)/name;path.write_bytes(self.read(tag,name));return path
    def read(self,tag,name):
        """As anybody gets it, without signing in."""
        with urllib.request.urlopen(f'https://github.com/{REPO}/releases/download/{tag}/{name}',timeout=120) as r:return r.read()
    def channel(self):
        try:return self.api(f'repos/{REPO}/releases/tags/{CHANNEL}')
        except subprocess.CalledProcessError as e:
            if 'HTTP 404' not in (e.stderr or ''):raise
        self.run('release','create',CHANNEL,'--repo',REPO,'--prerelease','--latest=false','--title','Notebooks: the newest downloads','--notes','The website links here. These are copies of the newest release of each app; versions.json says which.')
        return self.api(f'repos/{REPO}/releases/tags/{CHANNEL}')
    def upload(self,path):self.run('release','upload',CHANNEL,str(path),'--repo',REPO,'--clobber')
    def delete(self,asset):self.run('api','-X','DELETE',f'repos/{REPO}/releases/assets/{asset}')
    def rename(self,asset,name):self.run('api','-X','PATCH',f'repos/{REPO}/releases/assets/{asset}','-f','name='+name)
    def public(self,name):return self.read(CHANNEL,name)
    def latest(self):return self.api(f'repos/{REPO}/releases/latest')['tag_name']
    def make_latest(self,tag):self.run('release','edit',tag,'--repo',REPO,'--latest')

def newest(releases,prefix):
    """The highest version among the public releases of one app. Drafts and trial releases don't count."""
    found=[(number(m[1]),m[1]) for r in releases if not r['draft'] and not r['prerelease'] for m in [re.fullmatch(re.escape(prefix)+VERSION,r['tag_name'])] if m]
    return max(found)[1] if found else None

def sums(path):
    if path.name.endswith('.json'):
        d=json.loads(path.read_text());return {d['apkUrl'].rsplit('/',1)[1]:d['sha256']}
    return {name.lstrip('*'):h for h,name in (line.split(None,1) for line in path.read_text().splitlines() if line.strip())}

def collect(gh,folder):
    """Fetches what the newest releases hold and refuses anything that differs from its checksum."""
    releases,versions,files=gh.releases(),{},{}
    for app,(prefix,record,names) in APPS.items():
        v=newest(releases,prefix)
        if not v:continue
        place=Path(folder)/app;place.mkdir();expected=sums(gh.fetch(prefix+v,record,place));versions[app]={'version':v,'files':{}}
        for name,fixed in names.items():
            path=gh.fetch(prefix+v,name.format(v=v),place)
            if sha(path)!=expected.get(path.name):raise ValueError(f'{path.name} is not the file its release describes')
            versions[app]['files'][fixed]={'size':path.stat().st_size,'sha256':sha(path)};files[fixed]=path
    return versions,files

def put(gh,name,path,assets):
    """Uploads beside the old file and then swaps the names, so the address is empty for a moment at most."""
    old=assets.get(name)
    if old and old.get('digest')=='sha256:'+sha(path):return False
    left=assets.get(name+'.new')
    if left:gh.delete(left['id'])
    with tempfile.TemporaryDirectory() as t:
        copy=Path(t)/(name+'.new');copy.write_bytes(Path(path).read_bytes());gh.upload(copy)
    new={a['name']:a for a in gh.channel()['assets']}.get(name+'.new')
    if not new or new['size']!=Path(path).stat().st_size:raise ValueError(name+' did not arrive whole')
    if old:gh.delete(old['id'])
    gh.rename(new['id'],name);return True

def check(gh,versions,tries=6):
    """The address people use returns the very file of the newest release."""
    for name,info in ((n,i) for v in versions.values() for n,i in v['files'].items()):
        for i in range(tries):
            try:
                if hashlib.sha256(gh.public(name)).hexdigest()==info['sha256']:break
            except OSError:pass
            if i==tries-1:raise ValueError(f'The fixed address of {name} does not return the newest release')
            time.sleep(5)
        print('PASS',name,info['sha256'])

def main(gh,only_check=False):
    with tempfile.TemporaryDirectory() as t:
        versions,files=collect(gh,t)
        if not only_check:
            assets={a['name']:a for a in gh.channel()['assets']}
            if 'versions.json' in assets:
                current=json.loads(gh.fetch(CHANNEL,'versions.json',t).read_text())
                for app,info in current.items():
                    if app not in versions or number(versions[app]['version'])<number(info['version']):raise ValueError(f'{app}: the newest release is older than what people get now. Nothing was changed')
            for name,path in files.items():print('new' if put(gh,name,path,assets) else 'same',name)
            record=Path(t)/'versions.json';record.write_text(json.dumps(versions,indent=1)+'\n');put(gh,'versions.json',record,assets)
        check(gh,versions)
        # Installed Android apps look for updates at the repository's "latest" release, so that has to be Android's.
        if 'android' in versions:
            tag=APPS['android'][0]+versions['android']['version']
            if gh.latest()!=tag:
                if only_check:raise ValueError('"latest" is not the newest Android release, so installed Android apps find no updates')
                gh.make_latest(tag);print('latest is',tag,'again')
        for app,info in versions.items():print(app,info['version'])

if __name__=='__main__':main(GitHub(),sys.argv[1:]==['--check'])

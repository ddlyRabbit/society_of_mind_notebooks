"""Build and sign a tiny manifest-only test fixture; never creates release keys.

Run on Android build-tool hosts; validates the manifest generator using genuine
APK signing and aapt metadata, then removes every test APK and private key.
"""
import hashlib,json,os,re,subprocess,tempfile
from pathlib import Path
root=Path(__file__).resolve().parent.parent
sdk=Path(os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT') or '/tmp/workspace-sdk')
tools=sdk/'build-tools/36.0.0'
java=Path(os.environ.get('JAVA_HOME','/usr/lib/jvm/java-21-openjdk-amd64'))/'bin'
keytool=str(java/'keytool') if (java/'keytool').is_file() else 'keytool'
env={**os.environ}
if (java/'java').is_file():env['PATH']=str(java)+os.pathsep+env.get('PATH','')
def run(*args,**kwargs):return subprocess.run([str(a) for a in args],check=True,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,**kwargs)
def fails(*args):
    result=subprocess.run([str(a) for a in args],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    assert result.returncode!=0,result.stdout
with tempfile.TemporaryDirectory(prefix='notebooks-update-fixture-') as scratch:
    d=Path(scratch);xml=d/'AndroidManifest.xml';unsigned=d/'fixture-unsigned.apk';apk=d/'fixture-signed.apk';ks=d/'fixture.jks'
    xml.write_text('<?xml version="1.0" encoding="utf-8"?><manifest xmlns:android="http://schemas.android.com/apk/res/android" package="co.societyofmind.notebooks" android:versionCode="2" android:versionName="1.0.1"><uses-sdk android:minSdkVersion="24"/><uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES"/><application android:label="Updater test fixture"/></manifest>')
    run(tools/'aapt','package','-f','-M',xml,'-I',sdk/'platforms/android-36/android.jar','-F',unsigned)
    run(keytool,'-genkeypair','-alias','fixture','-keystore',ks,'-storepass','fixturepass','-keypass','fixturepass','-dname','CN=Notebooks Ephemeral Test Fixture','-keyalg','RSA','-keysize','2048','-validity','1','-noprompt')
    run(tools/'apksigner','sign','--ks',ks,'--ks-key-alias','fixture','--ks-pass','pass:fixturepass','--key-pass','pass:fixturepass','--out',apk,unsigned)
    cert=run(tools/'apksigner','verify','--print-certs',apk).stdout
    sha=re.search(r'^Signer #1 certificate SHA-256 digest: ([0-9a-fA-F]{64})$',cert,re.M)[1]
    get=lambda path,fp,url='https://fixture.example/Notebooks-1.0.1.apk':['python',root/'scripts/make-update-manifest.py',path,
        '--manifest-url','https://fixture.example/latest.json','--apk-url',url,'--signer-sha256',fp,
        '--apksigner',tools/'apksigner','--aapt',tools/'aapt']
    manifest=json.loads(run(*get(apk,sha)).stdout)
    assert manifest['versionCode']==2 and manifest['versionName']=='1.0.1'
    assert manifest['sha256']==hashlib.sha256(apk.read_bytes()).hexdigest() and manifest['size']==apk.stat().st_size
    fails(*get(apk,'0'*64));fails(*get(unsigned,sha));fails(*get(apk,sha,'https://different.example/update.apk'))
    # Signature invalidation after a byte-level mutation.
    damaged=d/'fixture-damaged.apk';data=bytearray(apk.read_bytes());data[100]^=1;damaged.write_bytes(data)
    fails(*get(damaged,sha))
print('PASS: real signed fixture manifest; unsigned, tampered, wrong signer and cross-origin rejected; fixture key destroyed')

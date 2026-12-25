"""Offline synthetic admission/metadata fixtures. No credentials or publishing."""
import json,os,subprocess,tempfile,zipfile
from pathlib import Path
root=Path(__file__).resolve().parent.parent
script=root/'scripts/verify-android-release-admission.py'
run=lambda args,**kw:subprocess.run(args,cwd=root,capture_output=True,text=True,**kw)
head=subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()
tree=subprocess.check_output(['git','rev-parse','HEAD^{tree}'],cwd=root,text=True).strip()
url=run(['python',script,'--model-url']).stdout.strip()
assert url.startswith('https://huggingface.co/') and len(url.split('/resolve/')[1].split('/')[0])==40
env={**os.environ,'GITHUB_SHA':head,'VERSION_NAME':'1.0.2','VERSION_CODE':'3','NATIVE_MEETING':'true','RELEASE_CERT':'a'*64}
review={'schema':1,'repo':'ddlyRabbit/society_of_mind_notebooks','channel':'android-direct','commit':head,'tree':tree,'versionName':'1.0.2','versionCode':3,'signerSha256':'a'*64,'activeQaSeconds':14400,'evidenceSha256':'b'*64,'nativeChecksPassed':True,'nativeMeeting':True,'runtime':{'speech':'cpu','qwen':'cpu','qwenBuildVerified':True,'whisperUrl':url,'receiptSha256':{'android-arm64-physical':'c'*64,'android-x86_64':'d'*64}}}
def verify(data,expect,**extra):
    r=run(['python',script],env={**env,'ANDROID_QA_ADMISSION_JSON':json.dumps(data),**extra})
    assert (r.returncode==0)==expect,(r.stdout,r.stderr,data)
verify(review,True)
for key,value in [('commit','0'*40),('tree','0'*40),('versionCode',4),('versionName','1.0.3'),('signerSha256','0'*64),('activeQaSeconds',14399),('nativeChecksPassed',False),('evidenceSha256','none'),('nativeMeeting',False),('channel','macos'),('repo','other')]:verify({**review,key:value},False)
for runtime in [{**review['runtime'],'whisperUrl':url.replace('/resolve/','/blob/')},{**review['runtime'],'qwen':'off'},{**review['runtime'],'receiptSha256':{'android-x86_64':'d'*64}}]:verify({**review,'runtime':runtime},False)
deferred={**review,'activeQaSeconds':0,'essentialChecksPassed':True,'enduranceDeferral':{'status':'owner-deferred-until-after-release','plannedSeconds':14400,'planSha256':'e'*64}}
verify(deferred,True)
verify({**deferred,'essentialChecksPassed':False},False)
verify({**deferred,'enduranceDeferral':None},False)
verify({**deferred,'enduranceDeferral':{**deferred['enduranceDeferral'],'plannedSeconds':0}},False)
verify({**deferred,'activeQaSeconds':14400},False)
verify({**review,'runtime':{**review['runtime'],'qwenBuildVerified':False}},False)
verify(review,False,GITHUB_SHA='0'*40)
verify(review,False,ANDROID_QA_ADMISSION_JSON='')
verify(review,False,ANDROID_QA_ADMISSION_JSON='{"schema":0,"schema":1}')
off={**review,'nativeMeeting':False};off.pop('runtime')
verify(off,True,NATIVE_MEETING='false')
verify(off,False)
verify(review,False,NATIVE_MEETING='false')
previous=root/'scripts/previous-android-release.py'
select=lambda v,t:run(['python',previous,v],input=t)
assert select('1.1.0','notebooks-macos-9.0.0\nnotebooks-android-1.0.3\nnotebooks-android-1.0.10\n').stdout.strip()=='notebooks-android-1.0.10'
assert select('1.0.0','notebooks-macos-9.0.0\n').stdout==''
assert select('1.0.10','notebooks-android-1.0.10\n').returncode!=0
assert select('1.0.0','notebooks-android-bad\n').returncode!=0
with tempfile.TemporaryDirectory() as d:
    apk=Path(d)/'fixture.apk'
    check=lambda enabled: run(['python',root/'scripts/check-native-release-apk.py',apk,enabled])
    with zipfile.ZipFile(apk,'w') as z:z.writestr('assets/no-model','test')
    assert check('false').returncode==0 and check('true').returncode!=0
    with zipfile.ZipFile(apk,'w') as z:
        for abi in ['arm64-v8a','x86_64']:
            for name in ['speech','qwen']:z.writestr(f'lib/{abi}/libsom_native_{name}.so','synthetic bytes; not a native library')
    assert check('true').returncode==0 and check('false').returncode!=0
    with zipfile.ZipFile(apk,'w') as z:z.writestr('lib/x86_64/libsom_native_speech.so','incomplete')
    assert check('true').returncode!=0
print('PASS protected admission exact source/version/receipt scope, Android tag isolation/downgrade, runtime package shape and missing rejection; no real credentials or native inference.')

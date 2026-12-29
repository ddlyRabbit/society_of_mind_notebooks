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
review={'schema':1,'repo':'ddlyRabbit/society_of_mind_notebooks','channel':'android-direct','commit':head,'tree':tree,'versionName':'1.0.2','versionCode':3,'signerSha256':'a'*64,'activeQaSeconds':14400,'evidenceSha256':'b'*64,'nativeChecksPassed':True,'nativeMeeting':True,'runtime':{'speech':'cpu','text':'gemma-4-e4b','whisperUrl':url,'receiptSha256':{'android-arm64-physical':'c'*64,'android-x86_64':'d'*64}}}
def verify(data,expect,**extra):
    r=run(['python',script],env={**env,'ANDROID_QA_ADMISSION_JSON':json.dumps(data),**extra})
    assert (r.returncode==0)==expect,(r.stdout,r.stderr,data)
verify(review,True)
for key,value in [('commit','0'*40),('tree','0'*40),('versionCode',4),('versionName','1.0.3'),('signerSha256','0'*64),('activeQaSeconds',14399),('nativeChecksPassed',False),('evidenceSha256','none'),('nativeMeeting',False),('channel','macos'),('repo','other')]:verify({**review,key:value},False)
for runtime in [{**review['runtime'],'whisperUrl':url.replace('/resolve/','/blob/')},{**review['runtime'],'text':'qwen3.5-2b'},{**review['runtime'],'receiptSha256':{'android-x86_64':'d'*64}}]:verify({**review,'runtime':runtime},False)
verify(review,False,GITHUB_SHA='0'*40)
# One short run on a real 12 GB phone is enough for 1.0.0, and for nothing after it.
phone={'device':'A phone','androidVersion':'16','memoryGB':12,'testApkSha256':'e'*64,'passed':['install','handwriting','meeting','offline','drive','local-ai']}
first={**review,'versionName':'1.0.0','activeQaSeconds':900,'phoneRun':phone};v1={'VERSION_NAME':'1.0.0'}
verify(first,True,**v1)
verify({**first,'versionName':'1.0.2'},False)
verify({k:v for k,v in first.items() if k!='phoneRun'},False,**v1)
verify({**first,'activeQaSeconds':60},False,**v1)
for key,value in [('memoryGB',8),('memoryGB','12'),('device',''),('testApkSha256','none'),('passed',phone['passed'][1:]),('passed',phone['passed']+['install']),('passed',None)]:verify({**first,'phoneRun':{**phone,key:value}},False,**v1)
verify({**first,'runtime':{**review['runtime'],'receiptSha256':{'android-x86_64':'d'*64}}},False,**v1)
# The owner waived the device run for 1.0.0 with version code 2, and on 28 December 2026 for all
# releases after it. Everything else is still required, and it says that no device was used.
def waived(expect,**extra):
    r=run(['python',script],env={**env,'ANDROID_QA_ADMISSION_JSON':'','VERSION_NAME':'1.0.0','VERSION_CODE':'2',**extra})
    assert (r.returncode==0)==expect,(r.stdout,r.stderr);assert not expect or 'No physical device tested this version' in r.stdout and 'PASS' not in r.stdout
waived(True)
# A named commit has to be the one that is checked out, whatever main has moved on to.
waived(True,RELEASE_COMMIT=head,GITHUB_SHA='0'*40);waived(False,RELEASE_COMMIT='0'*40)
waived(True,VERSION_NAME='1.0.1',VERSION_CODE='3');waived(True,VERSION_NAME='1.4.0',VERSION_CODE='30')
for extra in [{'VERSION_NAME':'1.0.1'},{'VERSION_NAME':'next','VERSION_CODE':'3'},{'VERSION_CODE':'3'},{'GITHUB_SHA':'0'*40},{'RELEASE_CERT':''},{'NATIVE_MEETING':'false'}]:waived(False,**extra)
for extra in [{'GITHUB_SHA':'0'*40},{'RELEASE_CERT':''},{'NATIVE_MEETING':'false'}]:waived(False,**{'VERSION_NAME':'1.0.1','VERSION_CODE':'3',**extra})
# Evidence that is given is checked in full, waiver or not.
verify({**review,'activeQaSeconds':60},False)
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
            for name in ['libsom_native_speech.so','libsom_native_speech_fast.so','liblitertlm_jni.so']:z.writestr(f'lib/{abi}/{name}','synthetic bytes; not a native library')
    assert check('true').returncode!=0 # the engine for graphics chips is missing
    with zipfile.ZipFile(apk,'a') as z:z.writestr('lib/arm64-v8a/libsom_native_speech_gpu.so','synthetic bytes; not a native library')
    assert check('true').returncode!=0 # and the one for Qualcomm's
    with zipfile.ZipFile(apk,'a') as z:z.writestr('lib/arm64-v8a/libsom_native_speech_opencl.so','synthetic bytes; not a native library')
    assert check('true').returncode==0 and check('false').returncode!=0
    with zipfile.ZipFile(apk,'w') as z:z.writestr('lib/x86_64/libsom_native_speech.so','incomplete')
    assert check('true').returncode!=0
print('PASS protected admission exact source/version/receipt scope, Android tag isolation/downgrade, runtime package shape and missing rejection; no real credentials or native inference.')

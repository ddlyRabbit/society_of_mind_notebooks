#!/usr/bin/env python3
"""Verify the protected-environment review admission; never create it.

All inputs are public review metadata. The release environment must require
independent reviewer approval and restrict deployments to main. This is not
a cryptographic QA signature or substitute for reviewing real test evidence.
"""
import json,os,re,subprocess,sys
from pathlib import Path

HEX40=re.compile(r'[0-9a-f]{40}')
HEX64=re.compile(r'[0-9a-f]{64}')
# The owner chose one short run on a real phone for the first version only (26 December 2026).
# A later version with reviewed evidence needs the full four hours.
SHORT_RUN_VERSION='1.0.0'
# On 27 December 2026 the owner waived the device run for 1.0.0 and tests it after release.
# The waiver is a file in the repository, so everybody can see it. It covers this one version
# and code, skips the device evidence and nothing else, and never stands for a device result.
WAIVER=Path(__file__).resolve().parent/'android-1.0.0-device-waiver.json'
# On 28 December 2026 the owner waived it for all releases. Evidence that is given is still checked in full.
STANDING=Path(__file__).resolve().parent/'android-device-waiver.json'
PHONE_STEPS={'install','handwriting','meeting','offline','drive','local-ai'}
def approved_model_url():
    gradle=Path(__file__).resolve().parent.parent/'android/app/build.gradle'
    matches=re.findall(r"^def approvedTheWhisperNativeUrl = '(https://huggingface\.co/akabhinav32/thewhisper-large-v3-turbo-ggml-q5_0/resolve/[0-9a-f]{40}/thewhisper-turbo-q5_0\.ggml)'$",gradle.read_text(),re.M)
    if len(matches)!=1: raise ValueError('Missing exact immutable native model pin')
    return matches[0]

def require(condition,message):
    if not condition: raise ValueError(message)

def unique_object(pairs):
    result={}
    for key,value in pairs:
        require(key not in result,'Duplicate admission field')
        result[key]=value
    return result

def short_phone_run(reviewed,seconds):
    """What the owner did on their own phone with the build that is being released."""
    run=reviewed.get('phoneRun')
    return (reviewed.get('versionName')==SHORT_RUN_VERSION and reviewed.get('nativeMeeting') is True and type(run) is dict
        and set(run)=={'device','androidVersion','memoryGB','testApkSha256','passed'}
        and all(type(run[k]) is str and run[k].strip() for k in ('device','androidVersion'))
        and type(run['memoryGB']) is int and run['memoryGB']>=12 and type(run['testApkSha256']) is str and bool(HEX64.fullmatch(run['testApkSha256']))
        and type(run['passed']) is list and len(run['passed'])==len(PHONE_STEPS) and set(run['passed'])==PHONE_STEPS and seconds>=300)

def release_commit(env):
    """The commit being released: the newest of main, or an earlier one of main that was named and tested."""
    return env.get('RELEASE_COMMIT') or env['GITHUB_SHA']

def device_run_waived(env):
    """True only where the owner waived it, for a build from the exact checkout with the reviewed parts."""
    first=env['VERSION_NAME']==SHORT_RUN_VERSION
    if not first and env.get('ANDROID_QA_ADMISSION_JSON','').strip(): return False
    file=WAIVER if first else STANDING
    if not file.is_file(): return False
    waiver=json.loads(file.read_text(),object_pairs_hook=unique_object)
    scope=waiver.get('versionName')==SHORT_RUN_VERSION if first else waiver.get('versions')=='all'
    require(waiver.get('schema')==1 and scope and waiver.get('waivedBy')=='repository owner' and waiver.get('deviceRun')=='none','The device waiver is not the one the owner gave')
    if first and waiver.get('versionCode')!=int(env['VERSION_CODE']): return False
    require(first or bool(re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+',env['VERSION_NAME'])) and int(env['VERSION_CODE'])>2,'The version is not a later one')
    head=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
    require(HEX40.fullmatch(head) and release_commit(env)==head,'The waiver does not match the exact checkout')
    require(bool(HEX64.fullmatch(env['RELEASE_CERT'].lower())),'Release signer is not set')
    require(env['NATIVE_MEETING']=='true','The waiver is for the version with meetings')
    approved_model_url()
    print('DEVICE RUN WAIVED BY THE OWNER for '+env['VERSION_NAME']+' on '+waiver['date']+'. No physical device tested this version before release.')
    return True

def verify():
    env=os.environ
    if device_run_waived(env): return
    proof=env['ANDROID_QA_ADMISSION_JSON']
    require(0<len(proof)<=16384,'Admission input size')
    reviewed=json.loads(proof,object_pairs_hook=unique_object)
    head=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
    tree=subprocess.check_output(['git','rev-parse','HEAD^{tree}'],text=True).strip()
    require(reviewed.get('schema')==1 and reviewed.get('repo')=='ddlyRabbit/society_of_mind_notebooks' and reviewed.get('channel')=='android-direct','Wrong release admission scope')
    require(HEX40.fullmatch(head) and HEX40.fullmatch(tree) and release_commit(env)==head and reviewed.get('commit')==head and reviewed.get('tree')==tree,'Admission does not match exact checkout')
    require(reviewed.get('versionName')==env['VERSION_NAME'] and type(reviewed.get('versionCode')) is int and reviewed['versionCode']==int(env['VERSION_CODE']),'Admission version mismatch')
    require(HEX64.fullmatch(env['RELEASE_CERT'].lower()) and reviewed.get('signerSha256')==env['RELEASE_CERT'].lower(),'Admission signer mismatch')
    seconds=reviewed.get('activeQaSeconds')
    require(type(seconds) is int and HEX64.fullmatch(reviewed.get('evidenceSha256','')),'Full reviewed QA evidence missing')
    require(seconds>=14400 or short_phone_run(reviewed,seconds),'Full reviewed QA evidence missing')
    require(reviewed.get('nativeChecksPassed') is True,'Native checks not reviewed')
    native=env['NATIVE_MEETING']=='true'
    require(env['NATIVE_MEETING'] in ('true','false') and reviewed.get('nativeMeeting') is native,'Native feature review mismatch')
    if native:
        runtime=reviewed.get('runtime',{})
        require(runtime.get('speech')=='cpu' and runtime.get('text')=='gemma-4-e4b' and runtime.get('whisperUrl')==approved_model_url(),'Native build flags were not reviewed')
        receipts=runtime.get('receiptSha256',{})
        require(set(receipts)=={'android-arm64-physical','android-x86_64'} and all(HEX64.fullmatch(v) for v in receipts.values()),'Native model receipt evidence missing')
    else:
        require(not reviewed.get('runtime'),'Native runtime must be off for this reviewed build')
    print('PASS exact protected-environment release admission; reviewed QA evidence digest '+reviewed['evidenceSha256'])

if __name__=='__main__':
    if sys.argv[1:]==['--model-url']: print(approved_model_url())
    elif not sys.argv[1:]: verify()
    else: raise ValueError('Unknown arguments')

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

def verify():
    env=os.environ
    proof=env['ANDROID_QA_ADMISSION_JSON']
    require(0<len(proof)<=16384,'Admission input size')
    reviewed=json.loads(proof,object_pairs_hook=unique_object)
    head=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
    tree=subprocess.check_output(['git','rev-parse','HEAD^{tree}'],text=True).strip()
    require(reviewed.get('schema')==1 and reviewed.get('repo')=='ddlyRabbit/society_of_mind_notebooks' and reviewed.get('channel')=='android-direct','Wrong release admission scope')
    require(HEX40.fullmatch(head) and HEX40.fullmatch(tree) and env['GITHUB_SHA']==head and reviewed.get('commit')==head and reviewed.get('tree')==tree,'Admission does not match exact checkout')
    require(reviewed.get('versionName')==env['VERSION_NAME'] and type(reviewed.get('versionCode')) is int and reviewed['versionCode']==int(env['VERSION_CODE']),'Admission version mismatch')
    require(HEX64.fullmatch(env['RELEASE_CERT'].lower()) and reviewed.get('signerSha256')==env['RELEASE_CERT'].lower(),'Admission signer mismatch')
    seconds=reviewed.get('activeQaSeconds')
    require(type(seconds) is int and seconds>=0 and HEX64.fullmatch(reviewed.get('evidenceSha256','')),'Actual reviewed QA evidence missing')
    deferred=reviewed.get('enduranceDeferral')
    if seconds<14400:
        # Owner explicitly requested release first and real 4h endurance after
        # release. This is a version/tree-bound exception, never a fake receipt.
        require(isinstance(deferred,dict) and set(deferred)=={'status','plannedSeconds','planSha256'} and deferred['status']=='owner-deferred-until-after-release' and type(deferred['plannedSeconds']) is int and deferred['plannedSeconds']==14400 and HEX64.fullmatch(deferred['planSha256']) and reviewed.get('essentialChecksPassed') is True,'Reviewed one-release endurance deferral and essential evidence missing')
    else:
        require(deferred is None,'Do not attach a deferral to completed endurance')
    require(reviewed.get('nativeChecksPassed') is True,'Native checks not reviewed')
    native=env['NATIVE_MEETING']=='true'
    require(env['NATIVE_MEETING'] in ('true','false') and reviewed.get('nativeMeeting') is native,'Native feature review mismatch')
    if native:
        runtime=reviewed.get('runtime',{})
        require(runtime.get('speech')=='cpu' and runtime.get('qwen')=='cpu' and runtime.get('qwenBuildVerified') is True and runtime.get('whisperUrl')==approved_model_url(),'Native build flags were not reviewed')
        receipts=runtime.get('receiptSha256',{})
        require(set(receipts)=={'android-arm64-physical','android-x86_64'} and all(HEX64.fullmatch(v) for v in receipts.values()),'Native model receipt evidence missing')
    else:
        require(not reviewed.get('runtime'),'Native runtime must be off for this reviewed build')
    print('PASS exact protected-environment release admission; reviewed QA evidence digest '+reviewed['evidenceSha256'])

if __name__=='__main__':
    if sys.argv[1:]==['--model-url']: print(approved_model_url())
    elif not sys.argv[1:]: verify()
    else: raise ValueError('Unknown arguments')

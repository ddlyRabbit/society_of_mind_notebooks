#!/usr/bin/env python3
"""The Google Play bundle has everything the GitHub app has, except the GitHub updater."""
import sys,zipfile
speech = len(sys.argv)==2 or sys.argv[2]=="true"
with zipfile.ZipFile(sys.argv[1]) as bundle:
    names=set(bundle.namelist());manifest=bundle.read('base/manifest/AndroidManifest.xml')
    for abi in ('arm64-v8a','x86_64'):
        for lib in ('libsom_native_speech','libsom_native_speech_fast','liblitertlm_jni'):
            if not speech and 'speech' in lib: continue
            if f'base/lib/{abi}/{lib}.so' not in names: raise SystemExit(f'Missing {abi}/{lib}')
    if speech and 'base/lib/arm64-v8a/libsom_native_speech_gpu.so' not in names: raise SystemExit('Missing the graphics engine')
    # Play does not allow an app to install other apps or to update itself.
    for word in (b'REQUEST_INSTALL_PACKAGES',b'UpdateFileProvider'):
        if word in manifest: raise SystemExit('The GitHub updater is in the Play bundle: '+word.decode())
    code=b''.join(bundle.read(n) for n in names if n.startswith('base/dex/'))
    if speech and b'huggingface.co/akabhinav32/thewhisper-large-v3-turbo' not in code: raise SystemExit('Transcription has no model address')
print('PASS Play bundle has the requested native runtime and excludes the GitHub updater')

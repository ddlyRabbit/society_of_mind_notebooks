#!/usr/bin/env python3
"""The Google Play bundle has everything the GitHub app has, except the GitHub updater."""
import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as bundle:
    names=set(bundle.namelist());manifest=bundle.read('base/manifest/AndroidManifest.xml')
    for abi in ('arm64-v8a','x86_64'):
        for lib in ('libsom_native_speech','libsom_native_speech_fast','liblitertlm_jni'):
            if f'base/lib/{abi}/{lib}.so' not in names: raise SystemExit(f'Missing {abi}/{lib}')
    for lib in ('gpu','opencl'):
        if f'base/lib/arm64-v8a/libsom_native_speech_{lib}.so' not in names: raise SystemExit('Missing the graphics engine '+lib)
    if any(n.endswith('/libOpenCL.so') for n in names): raise SystemExit('The library of the phone itself is in the bundle')
    # Play does not allow an app to install other apps or to update itself.
    for word in (b'REQUEST_INSTALL_PACKAGES',b'UpdateFileProvider'):
        if word in manifest: raise SystemExit('The GitHub updater is in the Play bundle: '+word.decode())
    code=b''.join(bundle.read(n) for n in names if n.startswith('base/dex/'))
    if b'huggingface.co/akabhinav32/thewhisper-large-v3-turbo' not in code: raise SystemExit('Transcription has no model address')
print('PASS the Play bundle records, transcribes and has Gemma, without the GitHub updater')

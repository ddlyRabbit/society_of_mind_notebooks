#!/usr/bin/env python3
"""Validate exact expected native meeting library presence/absence in signed APK."""
import sys,zipfile
if len(sys.argv)!=3 or sys.argv[2] not in ('true','false'): raise ValueError('Expected APK and reviewed native feature flag')
expected={
    f'lib/{abi}/{name}.so'
    for abi in ('arm64-v8a','x86_64') for name in ('libsom_native_speech','libsom_native_speech_fast')
}|{'lib/arm64-v8a/libsom_native_speech_gpu.so','lib/arm64-v8a/libsom_native_speech_opencl.so'} # the graphics chips of real phones
with zipfile.ZipFile(sys.argv[1]) as archive:
    entries=archive.namelist()
    actual={n for n in entries if n.endswith(('/libsom_native_speech.so','/libsom_native_speech_fast.so','/libsom_native_speech_gpu.so','/libsom_native_speech_opencl.so','/libsom_native_qwen.so'))}
    if actual!=(expected if sys.argv[2]=='true' else set()): raise ValueError('Native meeting runtime packaging mismatch')
    # Gemma's engine is a published library and is in every build.
    if sys.argv[2]=='true' and not all(f'lib/{abi}/liblitertlm_jni.so' in entries for abi in ('arm64-v8a','x86_64')): raise ValueError('Gemma engine missing')
    if any(entries.count(n)!=1 or archive.getinfo(n).file_size<=0 for n in actual): raise ValueError('Native library entry duplicate or empty')
print('PASS native meeting APK packaging matches reviewed flag (not proof of actual device inference)')

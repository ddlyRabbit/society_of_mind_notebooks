#!/usr/bin/env python3
"""Validate exact expected native meeting library presence/absence in signed APK."""
import sys,zipfile
if len(sys.argv)!=3 or sys.argv[2] not in ('true','false'): raise ValueError('Expected APK and reviewed native feature flag')
expected={
    f'lib/{abi}/libsom_native_{name}.so'
    for abi in ('arm64-v8a','x86_64') for name in ('speech','qwen')
}
with zipfile.ZipFile(sys.argv[1]) as archive:
    entries=archive.namelist()
    actual={n for n in entries if n.endswith(('/libsom_native_speech.so','/libsom_native_qwen.so'))}
    if actual!=(expected if sys.argv[2]=='true' else set()): raise ValueError('Native meeting runtime packaging mismatch')
    if any(entries.count(n)!=1 or archive.getinfo(n).file_size<=0 for n in actual): raise ValueError('Native library entry duplicate or empty')
print('PASS native meeting APK packaging matches reviewed flag (not proof of actual device inference)')

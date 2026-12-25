#!/usr/bin/env python3
"""Opt-in only: attach pinned ORT package to a SEPARATE candidate checkout.
No production flag, no signing, no model download, no CI dispatch.
Run prepare-native-diarization-apple.sh first. All mutations reviewable by git diff.
"""
from pathlib import Path
import argparse,shutil
p=argparse.ArgumentParser();p.add_argument('--platform',choices=['ios','macos'],required=True);args=p.parse_args()
root=Path(__file__).resolve().parents[1];deps=root/'ios/App/NativeDiarization-SPM';stage=deps/'.staging'
assert (deps/'.source-receipt').is_file() and (deps/'onnxruntime.xcframework/Info.plist').is_file()
def replace(s,old,new):
 assert s.count(old)==1,old
 return s.replace(old,new)
if args.platform=='ios':
 project=root/'ios/App/App.xcodeproj/project.pbxproj';s=project.read_text();assert 'NativeDiarization in Frameworks' not in s
 old='        FBBBBBBB0000000000000003 /* NativeQwen in Frameworks */ = {isa = PBXBuildFile; productRef = FBBBBBBB0000000000000005 /* NativeQwen */; };'
 s=replace(s,old,old+'\n        FDDDDDDD0000000000000003 /* NativeDiarization in Frameworks */ = {isa = PBXBuildFile; productRef = FDDDDDDD0000000000000005 /* NativeDiarization */; };\n        FDDDDDDD0000000000000007 /* quiet fixture */ = {isa = PBXBuildFile; fileRef = FDDDDDDD0000000000000008; };\n        FDDDDDDD0000000000000009 /* speech fixture */ = {isa = PBXBuildFile; fileRef = FDDDDDDD000000000000000A; };')
 old='/* Begin PBXFileReference section */'
 s=replace(s,old,old+'\n        FDDDDDDD0000000000000008 /* quiet fixture */ = {isa = PBXFileReference; lastKnownFileType = file; path = "diar-quiet-selftest.f32"; sourceTree = "<group>"; };\n        FDDDDDDD000000000000000A /* speech fixture */ = {isa = PBXFileReference; lastKnownFileType = file; path = "diar-speech-selftest.f32"; sourceTree = "<group>"; };')
 old='                FBBBBBBB0000000000000003 /* NativeQwen in Frameworks */,'
 s=replace(s,old,old+'\n                FDDDDDDD0000000000000003 /* NativeDiarization in Frameworks */,')
 old='                FBBBBBBB0000000000000005 /* NativeQwen */,'
 s=replace(s,old,old+'\n                FDDDDDDD0000000000000005 /* NativeDiarization */,')
 old='                FBBBBBBB0000000000000004 /* XCLocalSwiftPackageReference "NativeQwen-SPM" */,'
 s=replace(s,old,old+'\n                FDDDDDDD0000000000000004 /* XCLocalSwiftPackageReference "NativeDiarization-SPM" */,')
 old='                AAAAAAAA0000000000000007 /* PrivacyInfo.xcprivacy */,'
 # Group entry indentation varies in generated pbx; locate literal line.
 lines=s.splitlines();matches=[i for i,x in enumerate(lines) if 'AAAAAAA' in x and '0000000000000007 /* PrivacyInfo.xcprivacy */,' in x]
 assert len(matches)==1,matches;idx=matches[0];lines[idx:idx+1]=[lines[idx],'                FDDDDDDD0000000000000008,','                FDDDDDDD000000000000000A,'];s='\n'.join(lines)+'\n'
 old='                AAAAAAAA0000000000000006 /* PrivacyInfo.xcprivacy in Resources */,'
 s=replace(s,old,old+'\n                FDDDDDDD0000000000000007,\n                FDDDDDDD0000000000000009,')
 old='/* Begin XCLocalSwiftPackageReference section */'
 s=replace(s,old,old+'\n        FDDDDDDD0000000000000004 /* XCLocalSwiftPackageReference "NativeDiarization-SPM" */ = {isa = XCLocalSwiftPackageReference; relativePath = "NativeDiarization-SPM"; };')
 old='/* Begin XCSwiftPackageProductDependency section */'
 s=replace(s,old,old+'\n        FDDDDDDD0000000000000005 /* NativeDiarization */ = {isa = XCSwiftPackageProductDependency; package = FDDDDDDD0000000000000004; productName = NativeDiarization; };')
 for name in ['diar-quiet-selftest.f32','diar-speech-selftest.f32']:shutil.copyfile(stage/name,root/'ios/App/App'/name)
 project.write_text(s)
else:
 package=root/'macos/Package.swift';s=package.read_text();assert 'NativeDiarization-SPM' not in s
 s=replace(s,'.package(path:"../ios/App/NativeQwen-SPM")','.package(path:"../ios/App/NativeQwen-SPM"),.package(path:"../ios/App/NativeDiarization-SPM")')
 s=replace(s,'.product(name:"NativeQwen",package:"NativeQwen-SPM")','.product(name:"NativeQwen",package:"NativeQwen-SPM"),.product(name:"NativeDiarization",package:"NativeDiarization-SPM")')
 package.write_text(s)
 build=root/'scripts/build-notebooks-macos.sh';s=build.read_text();assert 'libonnxruntime.1.23.2.dylib' not in s
 anchor='ditto "$qwen" "$app/Contents/Frameworks/SomQwen.framework"'
 s=replace(s,anchor,anchor+'''\nort="$PWD/ios/App/NativeDiarization-SPM/.staging"
test -f "$ort/libonnxruntime.1.23.2.dylib"
cp "$ort/libonnxruntime.1.23.2.dylib" "$app/Contents/Frameworks/"
for fixture in diar-quiet-selftest.f32 diar-speech-selftest.f32; do cp "$ort/$fixture" "$app/Contents/Resources/"; done''')
 s=replace(s,' codesign --force --sign - "$app/Contents/Frameworks/SomQwen.framework"',' codesign --force --sign - "$app/Contents/Frameworks/SomQwen.framework"\n codesign --force --sign - "$app/Contents/Frameworks/libonnxruntime.1.23.2.dylib"')
 s=replace(s,'codesign --force --timestamp --options runtime --sign "$SOM_MAC_APP_CERT" "$app/Contents/Frameworks/SomQwen.framework"','codesign --force --timestamp --options runtime --sign "$SOM_MAC_APP_CERT" "$app/Contents/Frameworks/SomQwen.framework"\ncodesign --force --timestamp --options runtime --sign "$SOM_MAC_APP_CERT" "$app/Contents/Frameworks/libonnxruntime.1.23.2.dylib"')
 build.write_text(s)
print('Candidate-only native ORT linkage staged. Review diff and compile; no admission flags changed.')

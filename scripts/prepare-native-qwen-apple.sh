#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/..";root="$PWD";package="$root/ios/App/NativeQwen-SPM";source="$root/native/qwen-apple"
[[ "$(uname -s)" == Darwin ]] || { echo "Apple native Qwen compilation requires macOS/Xcode" >&2; exit 1; }
sha=a6861d549427f814dc591c439e08206f67ffaba0248344d421589abf18199e67
revision=7fe450e19305b828c199d602c23a8337aaa1f03b
identity="$(xcodebuild -version | tr '\n' ' ') $revision $sha $(cat "$source/SomQwen.h" "$source/SomQwen.cpp" "$source/CMakeLists.txt" "$source/exports.txt" "$root/scripts/prepare-native-qwen-apple.sh" | shasum -a256 | awk '{print $1}')"
verify_framework(){
 local artifact="$1"
 [[ -f "$artifact/Info.plist" ]] || { echo "Missing native Qwen XCFramework" >&2; return 1; }
 /usr/bin/plutil -p "$artifact/Info.plist"
 python3 - "$artifact" "$source/SomQwen.h" <<'PYVERIFY'
import pathlib,plistlib,sys
root=pathlib.Path(sys.argv[1])
entries=plistlib.loads((root/'Info.plist').read_bytes())['AvailableLibraries']
assert len(entries)==3,entries
expected={('ios',None):{'arm64'},('ios','simulator'):{'arm64','x86_64'},('macos',None):{'arm64'}}
for entry in entries:
 key=entry['SupportedPlatform'],entry.get('SupportedPlatformVariant')
 assert key in expected and set(entry['SupportedArchitectures'])==expected.pop(key),entry
 framework=root/entry['LibraryIdentifier']/entry['LibraryPath']
 assert framework.is_dir() and framework.name=='SomQwen.framework',framework
 plist=framework/'Resources'/'Info.plist' if key[0]=='macos' else framework/'Info.plist'
 assert plist.is_file(),plist
 meta=plistlib.loads(plist.read_bytes())
 assert meta['CFBundleExecutable']=='SomQwen' and meta['CFBundlePackageType']=='FMWK',meta
 binary=framework/'SomQwen'
 assert binary.is_file() and binary.stat().st_size>1024*1024,binary
 module=framework/'Modules'/'module.modulemap'
 assert module.is_file() and 'framework module SomQwen' in module.read_text(),module
 header=framework/'Headers'/'SomQwen.h'
 assert header.is_file() and header.read_bytes()==pathlib.Path(sys.argv[2]).read_bytes(),header
 print(key,entry['SupportedArchitectures'],binary,binary.stat().st_size)
assert not expected,expected
PYVERIFY
}
if [[ -f "$package/SomQwen.xcframework/Info.plist" && -f "$package/.source-receipt" ]] && [[ "$(cat "$package/.source-receipt")" == "$identity" ]]; then
 verify_framework "$package/SomQwen.xcframework"
 echo "Exact native Qwen framework cached"; exit 0
fi
work="$(mktemp -d "${TMPDIR:-/tmp}/som-qwen.XXXXXX")";trap 'rm -rf "$work"' EXIT
curl -fLsS --retry 2 --max-time 180 "https://codeload.github.com/ggml-org/llama.cpp/tar.gz/$revision" -o "$work/source.tgz"
printf '%s  %s\n' "$sha" "$work/source.tgz" | shasum -a 256 -c -
tar -xzf "$work/source.tgz" -C "$work";llama="$work/llama.cpp-$revision"
# Use the legacy Accelerate ABI on iOS 15. The newer CBLAS entry points
# introduced in iOS 16.4 otherwise fail our strict compiler gate.
python3 - "$llama" <<'PYBLAS'
from pathlib import Path
import sys
root=Path(sys.argv[1])
for name,prefix in [('ggml/src/ggml-blas/CMakeLists.txt','add_compile_definitions('),('ggml/src/ggml-cpu/CMakeLists.txt','target_compile_definitions(${GGML_CPU_NAME} PRIVATE ')]:
 f=root/name;t=f.read_text()
 for macro in ['ACCELERATE_NEW_LAPACK','ACCELERATE_LAPACK_ILP64']:
  line=prefix+macro+')';assert t.count(line)==1,(name,macro);t='\n'.join(x for x in t.split('\n') if line not in x)
 f.write_text(t)
PYBLAS
frameworks=()
for flavor in device simulator mac; do
 case "$flavor" in
 device) sdk=iphoneos; os=15.0; arch=arm64; platform=ios;;
 simulator) sdk=iphonesimulator; os=15.0; arch='arm64;x86_64'; platform=ios;;
 mac) sdk=macosx; os=13.3; arch=arm64; platform=macos;;
 esac
 # Native SDK support and real compiler/linker deployment target, without
 # altering built binary version commands. Availability errors are fatal.
 # Apple's system Bash is 3.2: an empty array expansion with nounset
 # aborts before the Mac CMake invocation. Keep this array always nonempty.
 cmake_args=(-S "$source" -B "$work/$flavor" -G Xcode -DLLAMA_SOURCE="$llama" -DGGML_METAL=ON -DGGML_METAL_TARGET_OS="$platform" -DGGML_NATIVE=OFF -DCMAKE_OSX_SYSROOT="$sdk" -DCMAKE_OSX_ARCHITECTURES="$arch" -DCMAKE_OSX_DEPLOYMENT_TARGET="$os" -DCMAKE_XCODE_ATTRIBUTE_CODE_SIGNING_ALLOWED=NO -DCMAKE_XCODE_ATTRIBUTE_SUPPORTED_PLATFORMS="$sdk" -DCMAKE_C_FLAGS=-Werror=unguarded-availability -DCMAKE_CXX_FLAGS=-Werror=unguarded-availability -DCMAKE_OBJC_FLAGS=-Werror=unguarded-availability)
 if [[ "$platform" == ios ]]; then cmake_args+=(-DCMAKE_SYSTEM_NAME=iOS); fi
 cmake "${cmake_args[@]}"
 cmake --build "$work/$flavor" --config Release --target SomQwen -j "$(sysctl -n hw.logicalcpu)" -- -quiet
 framework="$(find "$work/$flavor" -name SomQwen.framework -type d | head -1)"
 [[ -n "$framework" ]]
 if [[ "$flavor" == mac ]]; then
  binary="$framework/Versions/A/SomQwen";modules="$framework/Versions/A/Modules";headers="$framework/Versions/A/Headers"
  mkdir -p "$modules" "$headers"
  [[ -e "$framework/Modules" ]] || ln -s Versions/Current/Modules "$framework/Modules"
  [[ -e "$framework/Headers" ]] || ln -s Versions/Current/Headers "$framework/Headers"
 else binary="$framework/SomQwen";modules="$framework/Modules";headers="$framework/Headers";mkdir -p "$modules" "$headers";fi
 # Xcode's generated framework omitted the declared PUBLIC_HEADER for the
 # actual simulator slice. Install the same reviewed narrow C ABI explicitly.
 cp "$source/SomQwen.h" "$headers/SomQwen.h"
 cmp "$source/SomQwen.h" "$framework/Headers/SomQwen.h"
 cat > "$modules/module.modulemap" <<'MODULE'
framework module SomQwen {
 header "SomQwen.h"
 export *
}
MODULE
 [[ -f "$binary" ]]
 xcrun vtool -show-build "$binary" | tee "$work/$flavor-load.txt"
 grep -Eq "minos $os(\.0)?$" "$work/$flavor-load.txt"
 nm -gU "$binary" | tee "$work/$flavor-exports.txt"
 # No globally exported llama/ggml symbols to collide with Whisper.
 if grep -E '_(ggml_|llama_)' "$work/$flavor-exports.txt"; then echo "Exposed duplicate runtime symbols" >&2; exit 1; fi
 grep -q '_som_qwen_select' "$work/$flavor-exports.txt"
 grep -q '_som_qwen_release' "$work/$flavor-exports.txt"
 frameworks+=(-framework "$framework")
done
xcodebuild -create-xcframework "${frameworks[@]}" -output "$work/SomQwen.xcframework"
python3 - "$work/SomQwen.xcframework/Info.plist" <<'PY'
import plistlib,sys
x=plistlib.load(open(sys.argv[1],'rb'))['AvailableLibraries']
assert len(x)==3,x
assert {v['SupportedPlatform'] for v in x}=={'ios','macos'},x
assert any(v.get('SupportedPlatformVariant')=='simulator' for v in x),x
PY
rm -rf "$package/.staging";mkdir -p "$package/.staging"
ditto "$work/SomQwen.xcframework" "$package/.staging/SomQwen.xcframework"
rm -rf "$package/SomQwen.xcframework";mv "$package/.staging/SomQwen.xcframework" "$package/SomQwen.xcframework";rmdir "$package/.staging"
verify_framework "$package/SomQwen.xcframework"
printf '%s\n' "$identity" > "$package/.source-receipt"
echo "Built narrow-symbol local Qwen framework for iOS15/macOS13.3"

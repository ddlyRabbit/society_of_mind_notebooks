#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)" == Darwin ]] || { echo 'Mac required for native Apple speaker artifacts' >&2; exit 1; }
dir="$PWD/ios/App/NativeDiarization-SPM"; stage="$dir/.staging"
mkdir -p "$stage" "$dir/Sources/SomDiarization/include"
fetch(){ local url="$1" path="$2" digest="$3" bytes="$4";if [[ -f "$path" && "$(stat -f %z "$path")" == "$bytes" && "$(shasum -a 256 "$path"|awk '{print $1}')" == "$digest" ]];then return;fi;curl --fail --location --proto '=https' --proto-redir '=https' --max-time 240 --max-filesize "$bytes" --output "$path.partial" "$url";[[ "$(stat -f %z "$path.partial")" == "$bytes" && "$(shasum -a 256 "$path.partial"|awk '{print $1}')" == "$digest" ]];mv "$path.partial" "$path";}
fetch 'https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/1.20.1/microsoft.ml.onnxruntime.1.20.1.nupkg' "$stage/ort-ios.nupkg" 9c32108e9a1c78b090a95c2a219f244dd5f067d4caf68fb0f967103f3f20839c 108611147
python3 - "$dir" <<'PY'
import pathlib,zipfile,hashlib,sys
d=pathlib.Path(sys.argv[1]);s=d/'.staging';z=zipfile.ZipFile(s/'ort-ios.nupkg')
inner=z.read('runtimes/ios/native/onnxruntime.xcframework.zip')
assert hashlib.sha256(inner).hexdigest()=='396d5842536d8ff2f3838ac31ccafa7650f86fdbff180e47fe505165a0233890'
(s/'ort-ios.zip').write_bytes(inner)
(d/'Sources/SomDiarization/onnxruntime_c_api.h').write_bytes(z.read('build/native/include/onnxruntime_c_api.h'))
PY
rm -rf "$dir/onnxruntime.xcframework"
ditto -x -k "$stage/ort-ios.zip" "$dir"
for slice in ios-arm64 ios-arm64_x86_64-simulator; do
 fw="$dir/onnxruntime.xcframework/$slice/onnxruntime.framework";test -f "$fw/onnxruntime";test -f "$fw/Info.plist";test -f "$fw/Headers/onnxruntime_c_api.h"
 # Official NuGet static archive, Mach-O actual floor <=15.0 confirmed
 # independently on the verified archive. No binary modification.
done
cp native/diarization/som_diarization.c "$dir/Sources/SomDiarization/"
cp native/diarization/som_diarization.h "$dir/Sources/SomDiarization/include/"
fetch 'https://github.com/microsoft/onnxruntime/releases/download/v1.23.2/onnxruntime-osx-arm64-1.23.2.tgz' "$stage/ort-mac.tgz" b4d513ab2b26f088c66891dbbc1408166708773d7cc4163de7bdca0e9bbb7856 9999931
tar -xOf "$stage/ort-mac.tgz" './onnxruntime-osx-arm64-1.23.2/lib/libonnxruntime.1.23.2.dylib' > "$stage/libonnxruntime.1.23.2.dylib"
[[ "$(shasum -a 256 "$stage/libonnxruntime.1.23.2.dylib"|awk '{print $1}')" == d306d2bc768540766c7ed8a1e0ff05d2870c77a934ebeee4a7bafa1b732ef299 ]]
[[ "$(lipo -archs "$stage/libonnxruntime.1.23.2.dylib")" == arm64 ]]
xcrun vtool -show-build "$stage/libonnxruntime.1.23.2.dylib" | grep -E 'minos 13\.4'
# Deterministic feature fixture from the exact shared JS preprocessing and
# already licensed synthetic PCM. No user data, model weights or network.
node scripts/prepare-native-diarization-fixtures.mjs "$stage"
printf '%s\n' 'ORT iOS1.20.1 / Mac1.23.2 official SHA verified; native compile/inference not yet admitted' > "$dir/.source-receipt"

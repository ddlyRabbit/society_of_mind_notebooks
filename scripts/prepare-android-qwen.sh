#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root/android"
rev=7fe450e19305b828c199d602c23a8337aaa1f03b
digest=a6861d549427f814dc591c439e08206f67ffaba0248344d421589abf18199e67
mkdir -p speech-deps
archive=speech-deps/llama-${rev}.tar.gz
if [[ ! -f "$archive" ]]; then
 curl --fail --location --proto '=https' --proto-redir '=https' --max-time 240 -o "$archive.tmp" "https://codeload.github.com/ggml-org/llama.cpp/tar.gz/$rev"
 mv "$archive.tmp" "$archive"
fi
printf '%s  %s\n' "$digest" "$archive" | sha256sum -c -
rm -rf "speech-deps/llama.cpp-$rev"
tar -xzf "$archive" -C speech-deps
test -f "speech-deps/llama.cpp-$rev/LICENSE"
# Require exact same reviewed NDK as optional Android Whisper; no auto download.
ndkVersion=28.2.13676358
ndk="${ANDROID_NDK_HOME:-${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}/ndk/$ndkVersion}"
test -f "$ndk/source.properties"
grep -Eq "^Pkg.Revision[[:space:]]*=[[:space:]]*$ndkVersion[[:space:]]*$" "$ndk/source.properties"
test -f "$root/native/qwen-apple/SomQwen.cpp"
for abi in arm64-v8a x86_64; do
 build="$PWD/speech-deps/qwen-build-$abi"
 out="$PWD/speech-deps/qwen-android-jni/$abi"
 rm -rf "$build" "$out"
 mkdir -p "$out"
 cmake -S "$root/native/qwen-android" -B "$build" -DCMAKE_TOOLCHAIN_FILE="$ndk/build/cmake/android.toolchain.cmake" \
  -DANDROID_ABI="$abi" -DANDROID_PLATFORM=android-26 -DANDROID_STL=c++_static -DCMAKE_BUILD_TYPE=Release \
  -DLLAMA_SOURCE="$PWD/speech-deps/llama.cpp-$rev" -DCMAKE_LIBRARY_OUTPUT_DIRECTORY="$out"
 cmake --build "$build" --target som_native_qwen --parallel "${SOM_QWEN_JOBS:-4}"
 test -s "$out/libsom_native_qwen.so"
 # All ggml/llama symbols must remain local to avoid whisper.cpp interposition.
 nmtool="$(find "$ndk/toolchains/llvm/prebuilt" -path '*/bin/llvm-nm' -print -quit)"
 readelf="$(find "$ndk/toolchains/llvm/prebuilt" -path '*/bin/llvm-readelf' -print -quit)"
 test -x "$nmtool"; test -x "$readelf"
 "$nmtool" -D --defined-only "$out/libsom_native_qwen.so" | awk '{print $NF}' | grep -v '^Java_co_societyofmind_notebooks_QwenNativeEngine_native' > "$build/unexpected-symbols.txt" || true
 test ! -s "$build/unexpected-symbols.txt"
 test "$("$nmtool" -D --defined-only "$out/libsom_native_qwen.so" | grep -c 'Java_co_societyofmind_notebooks_QwenNativeEngine_native')" -eq 5
 "$readelf" -lW "$out/libsom_native_qwen.so" | awk '$1=="LOAD"{if($NF!="0x4000" && $NF!="0x10000")exit 1;count++}END{if(!count)exit 1}'
done

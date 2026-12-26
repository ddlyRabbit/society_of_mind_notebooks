#!/usr/bin/env bash
# Builds the four browser versions of the speech engine into bench/out.
set -uo pipefail
root="$PWD"; w="$RUNNER_TEMP/b"; mkdir -p "$w" bench/out
rev=96ec4d9823e9d0211944172da35f9f29134af990
curl -sSfL -o "$w/whisper.tar.gz" "https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/$rev"
curl -sSfL -o "$w/dawn.zip" https://github.com/google/dawn/releases/download/v20261105.214757/emdawnwebgpu_pkg-v20261105.214757.zip
printf '%s  %s\n' 4d46e659151f31535b3947e322a58b0c604d3cbe93dfb284294e989a19d25ad7 "$w/whisper.tar.gz" a6295de2d97473924952f8d09888c08165d753d2ec118622c5303e4fc6d7de7b "$w/dawn.zip" | sha256sum -c - || exit 1
source "$EMSDK/emsdk_env.sh" >/dev/null; emcc --version | head -1
src(){ mkdir -p "$w/$1"; tar -xzf "$w/whisper.tar.gz" -C "$w/$1"; echo "$w/$1/whisper.cpp-$rev"; }
nothread(){ sed -i 's/ -pthread")/")/' "$1/CMakeLists.txt"; }
b(){ emcmake cmake -S "native/browser-speech/$2" -B "$w/$1/build" -DCMAKE_BUILD_TYPE=Release "${@:3}" >"$w/$1.log" 2>&1 && cmake --build "$w/$1/build" -j4 >>"$w/$1.log" 2>&1 && cp "$w/$1/build"/som-*.{mjs,wasm} bench/out/ && echo "built $1" || { echo "FAILED $1"; tail -40 "$w/$1.log"; }; }
s=$(src single); nothread "$s"; b single . -DWHISPER_EXACT_SOURCE="$s"
s=$(src threads); b threads threads -DWHISPER_EXACT_SOURCE="$s"
for k in gpu asyncify; do s=$(src $k); unzip -q "$w/dawn.zip" -d "$w/$k"; mkdir -p "$w/$k/engine"; cp android/app/src/main/cpp/speech/speech-engine.{cpp,h} "$w/$k/engine/"
 python3 scripts/patch-browser-webgpu-runtime.py "$s" "$w/$k/emdawnwebgpu_pkg" "$w/$k/engine"
 d=webgpu; [ $k = asyncify ] && d=webgpu-asyncify
 b $k $d -DWHISPER_EXACT_SOURCE="$s" -DSOM_WEBGPU_ENGINE_SOURCE="$w/$k/engine" -DEMDAWNWEBGPU_DIR="$w/$k/emdawnwebgpu_pkg"; done
ls -l bench/out; cd bench/out && sha256sum *

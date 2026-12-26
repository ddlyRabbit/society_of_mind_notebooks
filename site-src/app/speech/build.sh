#!/usr/bin/env bash
# Builds the web app's speech engine: the same whisper.cpp source, model format
# and decoder as the installed apps, on WebGPU, without needing JSPI, so that
# one file serves Chrome, Edge, Safari and Firefox. $1 is the app's source folder.
set -euo pipefail
app="$1"; here="$(cd "$(dirname "$0")" && pwd)"; w="$(mktemp -d)"; rev=96ec4d9823e9d0211944172da35f9f29134af990
curl -sSfL -o "$w/whisper.tar.gz" "https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/$rev"
curl -sSfL -o "$w/dawn.zip" https://github.com/google/dawn/releases/download/v20261105.214757/emdawnwebgpu_pkg-v20261105.214757.zip
printf '%s  %s\n' 4d46e659151f31535b3947e322a58b0c604d3cbe93dfb284294e989a19d25ad7 "$w/whisper.tar.gz" a6295de2d97473924952f8d09888c08165d753d2ec118622c5303e4fc6d7de7b "$w/dawn.zip" | sha256sum -c -
source "$EMSDK/emsdk_env.sh" >/dev/null; emcc --version | grep -q 4.0.9
tar -xzf "$w/whisper.tar.gz" -C "$w"; unzip -q "$w/dawn.zip" -d "$w"; src="$w/whisper.cpp-$rev"; mkdir "$w/engine"
cp "$app"/android/app/src/main/cpp/speech/speech-engine.{cpp,h} "$w/engine/"
python3 "$app/scripts/patch-browser-webgpu-runtime.py" "$src" "$w/emdawnwebgpu_pkg" "$w/engine"
emcmake cmake -S "$here/native" -B "$w/build" -DCMAKE_BUILD_TYPE=Release -DWHISPER_EXACT_SOURCE="$src" -DSOM_WEBGPU_ENGINE_SOURCE="$w/engine" -DEMDAWNWEBGPU_DIR="$w/emdawnwebgpu_pkg" >/dev/null
cmake --build "$w/build" -j4 | tail -3
mkdir -p "$2"; cp "$w"/build/som-web-speech.{mjs,wasm} "$2/"; cp "$app/native/browser-speech/selftest-en.pcm" "$2/"; (cd "$2" && ls -l && sha256sum *)

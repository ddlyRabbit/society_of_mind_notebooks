#!/usr/bin/env bash
# Explicit optional WebGPU build; never native CI/postinstall, no model weights.
# Requires pinned native source and reviewed Dawn port package; default gate OFF.
set -euo pipefail
cd "$(dirname "$0")/.."; root="$PWD"
rev=96ec4d9823e9d0211944172da35f9f29134af990
whisperHash=4d46e659151f31535b3947e322a58b0c604d3cbe93dfb284294e989a19d25ad7
dawnHash=a6295de2d97473924952f8d09888c08165d753d2ec118622c5303e4fc6d7de7b
dawnUrl=https://github.com/google/dawn/releases/download/v20261105.214757/emdawnwebgpu_pkg-v20261105.214757.zip
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
check_sha(){ printf '%s  %s\n' "$2" "$1" | sha256sum -c -; }
fetch(){ curl --fail --location --proto '=https' --proto-redir '=https' --max-time 180 -o "$2" "$1"; }
if [ -n "${SOM_GGML_WEBGPU_PREBUILT_DIR:-}" ]; then
 built="$SOM_GGML_WEBGPU_PREBUILT_DIR"
else
 if [ -n "${EMSDK:-}" ] && [ -f "$EMSDK/emsdk_env.sh" ]; then source "$EMSDK/emsdk_env.sh" >/dev/null; fi
 command -v emcmake >/dev/null; command -v cmake >/dev/null; command -v emcc >/dev/null
 emcc --version | grep -q '4.0.9' || { echo 'Require exact Emscripten 4.0.9'; exit 1; }
 if [ -n "${SOM_WHISPER_SOURCE_ARCHIVE:-}" ]; then cp "$SOM_WHISPER_SOURCE_ARCHIVE" "$work/whisper.tar.gz"; else fetch "https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/$rev" "$work/whisper.tar.gz"; fi
 if [ -n "${SOM_DAWN_ARCHIVE:-}" ]; then cp "$SOM_DAWN_ARCHIVE" "$work/dawn.zip"; else fetch "$dawnUrl" "$work/dawn.zip"; fi
 check_sha "$work/whisper.tar.gz" "$whisperHash"; check_sha "$work/dawn.zip" "$dawnHash"
 tar -xzf "$work/whisper.tar.gz" -C "$work"; unzip -q "$work/dawn.zip" -d "$work"
 src="$work/whisper.cpp-$rev"; dawn="$work/emdawnwebgpu_pkg"
 # Exact minimal portability/instrumentation changes. Require every source
 # anchor exactly once; no inference/weight/tokenizer/VAD edits.
 engine="$work/engine"; mkdir -p "$engine"
 cp "$root/android/app/src/main/cpp/speech/speech-engine.cpp" "$root/android/app/src/main/cpp/speech/speech-engine.h" "$engine/"
 python3 scripts/patch-browser-webgpu-runtime.py "$src" "$dawn" "$engine"
 built="$work/build"
 emcmake cmake -S "$root/native/browser-speech/webgpu" -B "$built" -DWHISPER_EXACT_SOURCE="$src" -DSOM_WEBGPU_ENGINE_SOURCE="$engine" -DEMDAWNWEBGPU_DIR="$dawn" -DCMAKE_BUILD_TYPE=Release
 cmake --build "$built" -j "${SOM_GGML_BUILD_JOBS:-4}"
fi
# Optional developer build may print exact generated hashes without staging;
# production staging always requires already-reviewed exact executable hash.
node --input-type=module - "$built" <<'JS'
import fs from 'node:fs';import {join} from 'node:path';import {createHash} from 'node:crypto';
import {GGML_WEBGPU_RUNTIME_FILES} from './web/src/meeting-ggml-model.js';
import {GGML_SELFTEST} from './web/src/meeting-ggml-selftest.js';
const root=process.argv[2],names=['som-selected-webgpu.mjs','som-selected-webgpu.wasm'],sha=b=>createHash('sha256').update(b).digest('hex'),generated={};
for(const name of names){const b=fs.readFileSync(join(root,name));generated[name]={bytes:b.length,sha256:sha(b)};}
console.log(JSON.stringify(generated,null,2));
if(process.env.SOM_GGML_WEBGPU_CAPTURE_DIR){const dst=process.env.SOM_GGML_WEBGPU_CAPTURE_DIR;fs.mkdirSync(dst,{recursive:true});for(const name of names)fs.copyFileSync(join(root,name),join(dst,name));console.log('Unstaged diagnostic runtime; not a production admission');process.exit(0);}
for(const name of names){const spec=GGML_WEBGPU_RUNTIME_FILES[name],actual=generated[name];if(!spec||spec.bytes!==actual.bytes||spec.sha256!==actual.sha256)throw Error('Unverified WebGPU executable bytes: '+name);}
const pcm=fs.readFileSync('native/browser-speech/selftest-en.pcm');if(pcm.length!==GGML_SELFTEST.bytes||sha(pcm)!==GGML_SELFTEST.sha256)throw Error('Synthetic selftest changed');
const dst='web/vendor/meeting-ggml';fs.mkdirSync(dst,{recursive:true});for(const name of names)fs.copyFileSync(join(root,name),join(dst,name));fs.writeFileSync(join(dst,'selftest-en.pcm'),pcm);console.log('Exact optional WebGPU executable bytes staged; no model weights or admission enabled');
JS

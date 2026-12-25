#!/usr/bin/env bash
# Explicit optional browser runtime build; NOT part of native QA or postinstall.
# No model weights fetched or staged. Verified small executable artifacts only.
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
rev=96ec4d9823e9d0211944172da35f9f29134af990
archive_hash=4d46e659151f31535b3947e322a58b0c604d3cbe93dfb284294e989a19d25ad7
license_hash=94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
# This explicitly configured toolchain must be the already-verified SDK4.0.9.
if [ -n "${SOM_GGML_PREBUILT_DIR:-}" ]; then
  built="$SOM_GGML_PREBUILT_DIR"
else
  if [ -n "${EMSDK:-}" ] && [ -f "$EMSDK/emsdk_env.sh" ]; then
    # shellcheck disable=SC1090
    source "$EMSDK/emsdk_env.sh" >/dev/null
  fi
  command -v emcmake >/dev/null; command -v cmake >/dev/null; command -v emcc >/dev/null
  compiler_version="$(emcc --version)"
  printf '%s\n' "$compiler_version" | grep -q '4.0.9' || { echo 'Require exact Emscripten 4.0.9 toolchain'; exit 1; }
  archive="$work/whisper.tar.gz"
  if [ -n "${SOM_WHISPER_SOURCE_ARCHIVE:-}" ]; then cp "$SOM_WHISPER_SOURCE_ARCHIVE" "$archive"; else
    curl --fail --location --proto '=https' --proto-redir '=https' --max-time 180 -o "$archive" "https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/$rev"
  fi
  node -e 'const fs=require("fs"),c=require("crypto");if(c.createHash("sha256").update(fs.readFileSync(process.argv[1])).digest("hex")!==process.argv[2])throw Error("Source archive integrity")' "$archive" "$archive_hash"
  tar -xzf "$archive" -C "$work"; src="$work/whisper.cpp-$rev"
  node -e 'const fs=require("fs"),c=require("crypto");if(c.createHash("sha256").update(fs.readFileSync(process.argv[1])).digest("hex")!==process.argv[2])throw Error("Source license integrity")' "$src/LICENSE" "$license_hash"
  # Exact small portability patch: remove upstream forced -pthread flags in
  # wasm32 build; no edits to inference, VAD, tokenizer, quantization or model.
  python3 - "$src/CMakeLists.txt" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1]);s=p.read_text();a='set(CMAKE_C_FLAGS   "${CMAKE_C_FLAGS}   -pthread")';b='set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -pthread")'
if s.count(a)!=1 or s.count(b)!=1:raise SystemExit('Unexpected upstream pthread flags')
p.write_text(s.replace(a,'set(CMAKE_C_FLAGS   "${CMAKE_C_FLAGS}  ")').replace(b,'set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS}")'))
PY
  built="$work/build"
  emcmake cmake -S "$root/native/browser-speech" -B "$built" -DWHISPER_EXACT_SOURCE="$src" -DCMAKE_BUILD_TYPE=Release
  cmake --build "$built" -j "${SOM_GGML_BUILD_JOBS:-4}"
fi
# Refuse arbitrary runtime binaries or regenerated artifacts with changed
# bytes. A changed toolchain/build needs a new verified manifest, not bypass.
node --input-type=module - "$built" <<'JS'
import fs from 'node:fs';import {join} from 'node:path';import {createHash} from 'node:crypto';import {GGML_RUNTIME_FILES} from './web/src/meeting-ggml-model.js';import {GGML_SELFTEST} from './web/src/meeting-ggml-selftest.js';
const built=process.argv[2],dst='web/vendor/meeting-ggml';const sha=b=>createHash('sha256').update(b).digest('hex');const data={};
for(const [name,spec] of Object.entries(GGML_RUNTIME_FILES)){const b=fs.readFileSync(join(built,name));if(b.length!==spec.bytes||sha(b)!==spec.sha256)throw Error('Generated browser runtime bytes differ from verified candidate: '+name);data[name]=b;}
const pcm=fs.readFileSync('native/browser-speech/selftest-en.pcm');if(pcm.length!==GGML_SELFTEST.bytes||sha(pcm)!==GGML_SELFTEST.sha256)throw Error('Synthetic selftest changed');data['selftest-en.pcm']=pcm;
if(sha(fs.readFileSync('web/meeting-runtime-notices/WHISPER-CPP-LICENSE.txt'))!=='94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d')throw Error('Exact whisper.cpp MIT notice missing');
fs.mkdirSync(dst,{recursive:true});for(const [name,bytes] of Object.entries(data))fs.writeFileSync(join(dst,name),bytes);console.log('Verified optional browser GGML runtime and synthetic fixture staged, no model weights');
JS
